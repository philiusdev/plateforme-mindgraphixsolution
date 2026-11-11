import { NextResponse } from "next/server";
import { z } from "zod";

import {
  COLONNES_ABONNEMENT,
  COLONNES_AGENCE,
  COLONNES_OFFRE,
  COLONNES_PRESTATION,
} from "@/lib/agency-shared-contract";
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
const ENTITES_SYNC = ["agence", "prestations", "offres", "abonnement", "demandes", "annonces"] as const;
type EntiteSync = (typeof ENTITES_SYNC)[number];

const schemaSync = z.object({
  depuis: z.string().datetime().optional(),
  etag: z.string().max(256).optional(),
  entites: z.array(z.enum(ENTITES_SYNC)).max(ENTITES_SYNC.length).optional(),
});

function lireParametresSync(request: Request): z.infer<typeof schemaSync> {
  const url = new URL(request.url);
  const entitesBrutes = url.searchParams.getAll("entites");
  const depuis =
    url.searchParams.get("depuis") ??
    undefined;
  const etag = url.searchParams.get("etag") ?? undefined;
  const entites =
    entitesBrutes.length > 0
      ? entitesBrutes
          .flatMap((valeur) => valeur.split(","))
          .map((valeur) => valeur.trim())
          .filter(Boolean)
      : undefined;

  return {
    depuis,
    etag,
    entites: entites as EntiteSync[] | undefined,
  };
}

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;
  // GET : lecture via query string. Compatibilité : un corps JSON est accepté si fourni.
  const corps = await request.clone().json().catch(() => null);
  const source = corps && typeof corps === "object" ? corps : lireParametresSync(request);
  const parsed = schemaSync.safeParse(source);
  const depuis = parsed.success && parsed.data.depuis ? new Date(parsed.data.depuis) : null;
  const entitesDemandee = parsed.success && parsed.data?.entites ? parsed.data.entites : undefined;
  const entites = (entitesDemandee && entitesDemandee.length > 0
    ? [...new Set(entitesDemandee)]
    : ["agence", "prestations", "offres", "abonnement", "demandes"]) as EntiteSync[];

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

  return NextResponse.json(
    {
      ok: true,
      siteId,
      depuis: depuis ? depuis.toISOString() : null,
      etag,
      maintenant,
      donnees: {
        agence: agence.donnees,
        prestations: prestations.donnees,
        offres: offres.donnees,
        abonnement: abonnement.donnees,
        demandes: demandes.donnees,
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, private",
        ETag: `"${etag}"`,
      },
    },
  );
}

/* ------------------------------------------------------------------------ *
 * Lectures incrémentales                                                   *
 * ------------------------------------------------------------------------ */

async function lireAgenceDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  const { data, error } = await supabase
    .from("agence_settings")
    .select(COLONNES_AGENCE)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) return { etag: null, donnees: null };
  return { etag: data?.updated_at ?? null, donnees: data ?? null };
}

async function lirePrestationsDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  let req = supabase
    .from("agency_services")
    .select(`${COLONNES_PRESTATION},updated_at`)
    .or(`tenant_id.is.null,tenant_id.eq.${tenantId}`)
    .order("updated_at", { ascending: false, nullsFirst: false });
  if (depuis) req = req.gte("updated_at", depuis.toISOString());
  const { data, error } = await req;
  if (error) return { etag: null, donnees: null };
  const etag = maxUpdatedAt(data);
  return { etag, donnees: data ?? [] };
}

async function lireOffresDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  let req = supabase
    .from("agency_offers")
    .select(`${COLONNES_OFFRE},updated_at`)
    .eq("tenant_id", tenantId)
    .order("updated_at", { ascending: false, nullsFirst: false });
  if (depuis) req = req.gte("updated_at", depuis.toISOString());
  const { data, error } = await req;
  if (error) return { etag: null, donnees: null };
  const etag = maxUpdatedAt(data);
  return { etag, donnees: data ?? [] };
}

async function lireAbonnementDepuis(supabase: any, tenantId: string, depuis: Date | null) {
  const { data, error } = await supabase
    .from("agency_subscriptions")
    .select(COLONNES_ABONNEMENT)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) return { etag: null, donnees: null };
  return { etag: data?.updated_at ?? null, donnees: data ?? null };
}

async function lireDemandesDepuis(supabase: any, siteId: string, depuis: Date | null) {
  let req = supabase
    .from("agency_requests")
    .select("id,tenant_id,service_id,site_id,requester_user_id,requester_name,requester_email,requester_phone,subject,description,status,quoted_price_cents,currency,is_paid,due_at,paid_at,site_creation_purchase,formation_initiale_incluse,created_at,updated_at,archived_at")
    .eq("site_id", siteId)
    .order("updated_at", { ascending: false, nullsFirst: false })
    .limit(50);
  if (depuis) req = req.gte("updated_at", depuis.toISOString());
  const { data, error } = await req;
  if (error) return { etag: null, donnees: null };
  const etag = maxUpdatedAt(data);
  return { etag, donnees: data ?? [] };
}

function maxUpdatedAt(lignes: Array<{ updated_at?: string | null }> | null | undefined): string | null {
  if (!lignes || lignes.length === 0) return null;
  let max: string | null = null;
  for (const ligne of lignes) {
    const valeur = typeof ligne.updated_at === "string" ? ligne.updated_at : null;
    if (valeur && (!max || valeur > max)) max = valeur;
  }
  return max;
}

/** Calcule un ETag simple à partir des timestamps de mise à jour. */
function calculerEtag(timestamps: (string | null)[]): string {
  const valides = timestamps.filter((t): t is string => Boolean(t));
  if (valides.length === 0) return "0";
  return Buffer.from(valides.sort().join("|")).toString("base64url").slice(0, 16);
}