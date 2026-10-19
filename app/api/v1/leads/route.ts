import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminClient } from "@/lib/supabase-admin";
import { authenticateSite } from "@/lib/site-auth";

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
  // Facultatif : le brief de la vitrine ne demande pas d'adresse, le telephone
  // et WhatsApp suffisent a repondre. Un e-mail fourni reste valide.
  email: z.string().trim().email().max(254).optional(),
  phone: telephone.optional(),
  message: z.string().trim().min(10).max(4000),
  website: z.string().max(200).optional(),
  // Boutique qui affiche le formulaire. Facultatif : voir `resoudreSiteDeclare`.
  site_id: z.string().trim().uuid().optional(),
});

/**
 * Espace auquel rattacher une demande, soit depuis une boutique authentifiee,
 * soit depuis une declaration publique.
 *
 * Ce que permet cette route, et rien de plus
 * ------------------------------------------
 * La demande vient d'un visiteur : la route reste accessible sans compte. Un
 * relais serveur-a-serveur peut toutefois presenter les identifiants du site;
 * dans ce cas, l'identite provient de la cle verifiee et non du corps public.
 * Pour une requete sans identifiants, le rattachement declare reste une
 * indication, jamais une authentification :
 *
 *   * un navigateur ne recoit jamais `x-site-key` ni le secret Bearer; le
 *     formulaire MGS relaie la demande depuis le serveur du site, qui peut
 *     donc authentifier ce rattachement sans exposer de secret.
 *   * aucun autre en-tete, cookie ou parametre du depot ne porte d'identifiant
 *     de site sur une route publique ; `CIBLE_INTERDITE`
 *     (lib/site-availability.ts) sert a interdire aux sondes d'atteindre le
 *     reseau prive, pas a reconnaitre un appelant.
 *
 * Un relais authentifie est rattache au site de ses identifiants. Sans
 * identifiants, la route conserve la compatibilite avec les formulaires
 * publics : le `site_id` declare est verifie en base mais n'est pas une preuve
 * de l'origine.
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
    const identifiantsPresents = request.headers.has("x-site-key") || request.headers.has("authorization");
    let siteDeclare = parsed.data.site_id;
    if (identifiantsPresents) {
      const authentification = await authenticateSite(request);
      if ("error" in authentification) {
        const { error: logStatusError } = await supabase
          .from("api_request_log")
          .update({ status: authentification.status })
          .eq("id", requestLog.id);
        if (logStatusError) console.error("[public-lead] Impossible de journaliser le refus d'authentification.");
        return NextResponse.json({ error: authentification.error }, { status: authentification.status });
      }
      siteDeclare = authentification.siteId;
    }

    const resolution = await resoudreSiteDeclare(supabase, siteDeclare);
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
      email: parsed.data.email ?? null,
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
