import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminClient } from "@/lib/supabase-admin";

const telephone = z
  .string()
  .trim()
  .refine(
    (valeur) =>
      valeur === "" ||
      (/^\+?[\d .-]{6,24}$/.test(valeur) && valeur.replace(/\D/g, "").length >= 6),
    "Numéro de téléphone invalide : utilisez l’indicatif, par exemple +226 01 51 11 46.",
  );

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: telephone.optional(),
  message: z.string().trim().min(10).max(4000),
  website: z.string().max(200).optional(),
  // Boutique qui affiche le formulaire. Facultatif : voir `resoudreSiteDeclare`.
  site_id: z.string().trim().uuid().optional(),
});

/**
 * Espace auquel rattacher une demande qui ne l'a pas authentifié.
 *
 * Ce que permet cette route, et rien de plus
 * ------------------------------------------
 * La demande vient d'un site vitrine, donc d'un visiteur : cette route est
 * publique et le reste. Aucun mecanisme du depot ne permet d'identifier
 * l'appelant sur une route non authentifiee, et il est honnete de le dire
 * plutot que de pretendre le contraire :
 *
 *   * `authenticateSite` (lib/site-auth.ts) exige `x-site-key` ET un secret
 *     porte. Un formulaire de contact n'a ni l'un ni l'autre : c'est un
 *     visiteur, pas une boutique integree. L'appeler ici ne fonctionnerait pas,
 *     et ferait surtout pire que ne rien faire — il consommerait le quota de
 *     requetes de la boutique et la marquerait presente, alors qu'aucune
 *     requete metier ne vient d'elle.
 *   * aucun autre en-tete, cookie ou parametre du depot ne porte d'identifiant
 *     de site sur une route publique ; `CIBLE_INTERDITE`
 *     (lib/site-availability.ts) sert a interdire aux sondes d'atteindre le
 *     reseau prive, pas a reconnaitre un appelant.
 *
 * La seule voie qui reste est donc la declaration : le formulaire envoie le
 * `site_id` de la boutique qui l'heberge, la route verifie que cet espace
 * existe et possede une adresse, et en derive l'espace tenant. Consequence a
 * garder en tete : `site_id` est une declaration, pas une preuve. Un appelant
 * peut declarer un autre espace, et la demande sera alors rattachee a lui.
 * C'est un UUID d'une boutique, pas une donnee sensible, et une file unique non
 * attribuee est pire que ce risque-la ; mais la route ne pretend pas
 * authentifier qui que ce soit, et elle ne doit pas non plus continuer a
 * pretendre le contraire dans son nommage.
 *
 * Une requete sans `site_id` reste acceptee et enregistree sans rattachement :
 * c'est le comportement d'avant, il ne doit pas disparaitre.
 */
async function resoudreSiteDeclare(
  supabase: ReturnType<typeof getAdminClient>,
  siteId: string | undefined,
): Promise<{ ok: true; siteId: string | null; tenantId: string | null } | { ok: false; erreur: string }> {
  if (!siteId) return { ok: true, siteId: null, tenantId: null };

  const { data: site, error } = await supabase
    .from("sites")
    .select("id,tenant_id,url")
    .eq("id", siteId)
    .maybeSingle();

  if (error) {
    console.error("[public-lead] Lecture du site impossible.", error);
    return { ok: false, erreur: "Site illisible." };
  }
  if (!site) return { ok: false, erreur: "Site inconnu." };
  // Une adresse est la seule preuve qu'un espace est reellement publie : sans
  // elle, l'UUID designe une ligne de donnees, pas une boutique. Refuser est
  // aussi ce qui empeche d'attribuer une demande a un espace cree par erreur.
  if (!site.url) return { ok: false, erreur: "Site sans adresse publique." };

  if (!site.tenant_id) {
    // Espace connu, tenant inconnu : la demande est enregistree, et le
    // rattachement au tenant se fera a la main. Mieux vaut une demande
    // rattachee a moitie qu'une demande perdue.
    console.error(`[public-lead] Le site ${site.id} n'est rattache a aucun espace.`);
  }

  return { ok: true, siteId: site.id, tenantId: site.tenant_id ?? null };
}

function getRequestIpHash(request: Request): string {
  const address = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "unknown";
  return createHash("sha256").update(address.split(",")[0].trim()).digest("hex");
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Vérifiez les informations saisies." }, { status: 400 });
  }
  if (parsed.data.website) return NextResponse.json({ ok: true }, { status: 201 });

  try {
    const supabase = getAdminClient();
    const requestIpHash = getRequestIpHash(request);
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error: rateError } = await supabase
      .from("api_request_log")
      .select("id", { count: "exact", head: true })
      .eq("endpoint", "public-lead")
      .eq("request_ip_hash", requestIpHash)
      .gte("created_at", since);
    if (rateError) throw rateError;
    if ((count ?? 0) >= 5) {
      return NextResponse.json({ error: "Trop de demandes. Réessayez dans quelques minutes." }, { status: 429 });
    }

    const { data: requestLog, error: logError } = await supabase
      .from("api_request_log")
      .insert({ endpoint: "public-lead", status: 202, request_ip_hash: requestIpHash })
      .select("id")
      .single();
    if (logError) throw logError;

    // Apres la limitation de debit, jamais avant : la resolution lit la base,
    // et un appelant qui abuse doit tomber sur le 429 sans qu'on lui offre une
    // lecture de plus. Le journal est deja ecrit, donc un rejet est trace.
    const resolution = await resoudreSiteDeclare(supabase, parsed.data.site_id);
    if (!resolution.ok) {
      const { error: logStatusError } = await supabase
        .from("api_request_log")
        .update({ status: 400 })
        .eq("id", requestLog.id);
      if (logStatusError) console.error("[public-lead] Impossible de journaliser le rejet.");
      return NextResponse.json({ error: resolution.erreur }, { status: 400 });
    }

    const { error: leadError } = await supabase.from("leads").insert({
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      message: parsed.data.message,
      site_id: resolution.siteId,
      tenant_id: resolution.tenantId,
    });
    if (leadError) {
      const { error: logUpdateError } = await supabase
        .from("api_request_log")
        .update({ status: 503 })
        .eq("id", requestLog.id);
      if (logUpdateError) console.error("[public-lead] Impossible de journaliser l’échec.");
      throw leadError;
    }
    return NextResponse.json({ ok: true, message: "Votre demande a bien été reçue." }, { status: 201 });
  } catch (error) {
    console.error("[public-lead] Impossible d'enregistrer la demande.", error);
    return NextResponse.json({ error: "Demande non enregistrée. Écrivez-nous sur WhatsApp." }, { status: 503 });
  }
}
