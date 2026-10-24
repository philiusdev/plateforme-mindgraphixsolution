import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Synchronisation incrémentale d'un site client avec la plateforme.
 *
 * Cette route permet à un site client de récupérer uniquement les données
 * qui ont changé depuis une date donnée, pour éviter de recharger l'enveloppe
 * complète `/api/v1/agency` à chaque rendu.
 *
 * Elle est appelée par le connecteur côté client (via `callAgency`) et
 * retourne un payload minimal avec :
 *  - `etag` : identifiant de version du snapshot global
 *  - `depuis` : timestamp de la dernière synchronisation connue du site
 *  - `modifications` : tableaux des entités créées, modifiées, supprimées
 *
 * Authentification : `authenticateSite` (clé + secret du site).
 */
const schemaSync = z.object({
  depuis: z.string().datetime().optional(),
  etag: z.string().optional(),
  entites: z.array(z.enum(["agence", "prestations", "offres", "abonnement", "demandes", "annonces"])).optional(),
});

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;
  const parsed = schemaSync.safeParse(await request.json().catch(() => null));
  const depuis = parsed.success && parsed.data.depuis ? new Date(parsed.data.depuis) : null;
  const entites = parsed.success && parsed.data?.entites ? parsed.data.entites : ["agence", "prestations", "offres", "abonnement", "demandes"];

  const maintenant = new Date().toISOString();

  // ETag global basé sur la dernière modification de toutes les tables concernées.
  const [agence, prestations, offres, abonnement, demandes] = await Promise.all([
    entites.includes("agence") ? lireAgenceDepuis(supabase, auth.tenantId, depuis) : { etag: null, donnees: null },
    entites.includes("prestations") ? lirePrestationsDepuis(supabase, auth.tenantId, depuis) : { etag: null, donnees: null },
    entites.includes("offres") ? lireOffresDepuis(supabase, auth.tenantId, depuis) : { etag: null, donnees: null },
    entites.includes("abonnement") ? lireAbonnementDepuis(supabase, auth.tenantId, depuis) : { etag: null, donnees: null },
    entites.includes("demandes") ? lireDemandesDepuis(supabase, auth.siteId, depuis) : { etag: null, donnees: null },
  ]);

  const etag = calculerEtag([agence.etag, prestations.etag, offres.etag, abonnement.etag, demandes.etag]);

  return NextResponse.json({
    ok: true,
    siteId,
    depuis: depuis ?? null,
    etag,
    maintenant,
    donnees: {
      agence: agence.donnees,
      prestations: prestations.donnees,
      offres: offres.donnees,
      abonnement: abonnement.donnees,
      demandes: demandes.donnees,
    },
  }, {
    headers: {
      "Cache-Control": "no-store",
      ETag: `"${etag}"`,
    },
  });
}

/* ------------------------------------------------------------------------ *
 * Lectures incrémentales                                                   *
 * ------------------------------------------------------------------------ */

async function lireAgenceDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  const { data, error } = await supabase
    .from("agence_settings")
    .select("*")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) return { etag: null, donnees: null };
  return { etag: data?.updated_at ?? null, donnees: data ?? null };
}

async function lirePrestationsDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  let req = supabase
    .from("agency_services")
    .select("*")
    .or(`tenant_id.is.null,tenant_id.eq.${tenantId}`);
  if (depuis) req = req.gte("updated_at", depuis.toISOString());
  const { data, error } = await req;
  if (error) return { etag: null, donnees: null };
  const etag = data?.length ? data[data.length - 1].updated_at : null;
  return { etag, donnees: data ?? [] };
}

async function lireOffresDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  let req = supabase
    .from("agency_offers")
    .select("*")
    .eq("tenant_id", tenantId);
  if (depuis) req = req.gte("updated_at", depuis.toISOString());
  const { data, error } = await req;
  if (error) return { etag: null, donnees: null };
  const etag = data?.length ? data[data.length - 1].updated_at : null;
  return { etag, donnees: data ?? [] };
}

async function lireAbonnementDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  const { data, error } = await supabase
    .from("agency_subscriptions")
    .select("*")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) return { etag: null, donnees: null };
  return { etag: data?.updated_at ?? null, donnees: data ?? null };
}

async function lireDemandesDepuis(supabase: any, siteId: string, depuis: Date | null) {
  let req = supabase
    .from("agency_requests")
    .select("*")
    .eq("site_id", siteId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (depuis) req = req.gte("updated_at", depuis.toISOString());
  const { data, error } = await req;
  if (error) return { etag: null, donnees: null };
  const etag = data?.length ? data[data.length - 1].updated_at : null;
  return { etag, donnees: data ?? [] };
}

/** Calcule un ETag simple à partir des timestamps de mise à jour. */
function calculerEtag(timestamps: (string | null)[]): string {
  const valides = timestamps.filter((t): t is string => Boolean(t));
  if (valides.length === 0) return "0";
  return Buffer.from(valides.sort().join("|")).toString("base64url").slice(0, 16);
}