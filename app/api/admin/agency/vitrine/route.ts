import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const TAILLE_CONTENU_MAX = 250_000;
const URL_VITRINE_DEFAUT = "https://site-vitrine-mindgraphixsolution.vercel.app";
const chaine = z.string().max(5000);
const schemaContenu = z.object({
  agency: z.object({
    name: chaine,
    short: chaine,
    city: chaine,
    country: chaine,
    email: chaine,
    phone: chaine,
    address: chaine,
    hours: chaine,
    domain: chaine,
    social: z.object({ facebook: chaine, instagram: chaine, linkedin: chaine, x: chaine }),
  }),
  services: z.array(z.object({
    id: chaine,
    title: chaine,
    tagline: chaine,
    description: chaine,
    features: z.array(chaine).max(30),
    fromPrice: z.number().finite().nonnegative(),
  })).max(50),
  processSteps: z.array(z.object({ num: chaine, title: chaine, desc: chaine })).max(50),
  projects: z.array(z.object({
    slug: chaine,
    title: chaine,
    category: chaine,
    description: chaine,
    tags: z.array(chaine).max(30),
    link: chaine,
    caseStudy: z.object({
      cover: chaine,
      coverAlt: chaine,
      introduction: chaine,
      facts: z.array(z.object({ label: chaine, value: chaine })).max(30),
      sections: z.array(z.object({ title: chaine, description: chaine })).max(30),
    }).optional(),
  })).max(50),
  team: z.array(z.object({
    name: chaine,
    role: chaine,
    bio: chaine,
    skills: z.array(chaine).max(30),
    portfolio: chaine.optional(),
  })).max(50),
  timeline: z.array(z.object({ year: chaine, event: chaine })).max(100),
  faqs: z.array(z.object({ q: chaine, a: chaine })).max(100),
  navigation: z.array(z.object({ label: chaine, href: chaine })).max(30),
  textes: z.object({
    heroTitle: z.array(z.object({ texte: chaine, accent: z.boolean().optional() })).min(1).max(20),
    heroIntro: chaine,
    heroWorkLink: chaine,
    heroContactLink: chaine,
    heroResponse: chaine,
    heroSignature: chaine,
    servicesEyebrow: chaine,
    servicesTitle: chaine,
    servicesIntro: chaine,
    servicesMore: chaine,
    projectsEyebrow: chaine,
    projectsTitle: chaine,
    projectsIntro: chaine,
    methodEyebrow: chaine,
    methodTitle: chaine,
    methodIntro: chaine,
    agencyEyebrow: chaine,
    agencyTitle: chaine,
    agencyIntro: chaine,
    faqEyebrow: chaine,
    faqTitle: chaine,
    portfolioLabel: chaine,
    contactEyebrow: chaine,
    contactTitle: chaine,
    contactIntro: chaine,
    contactPhoneLabel: chaine,
    contactEmailLabel: chaine,
    contactAddressLabel: chaine,
    contactHoursLabel: chaine,
    contactWhatsAppLabel: chaine,
    tariffsEyebrow: chaine,
    tariffsTitle: chaine,
    tariffsIntro: chaine,
    tariffsCreateLabel: chaine,
    tariffsIncludedLabel: chaine,
    tariffsMonthLabel: chaine,
    tariffsTalkLabel: chaine,
    tariffsNoneLabel: chaine,
    tariffsUnavailableLabel: chaine,
    tariffsMoreLabel: chaine,
    tariffsDetails: chaine,
    navigationQuote: chaine,
    navigationClient: chaine,
    navigationMenu: chaine,
    navigationClose: chaine,
    navigationDialogTitle: chaine,
    footerAddress: chaine,
    footerHours: chaine,
    footerContact: chaine,
    footerSocial: chaine,
  }),
});
const schema = z.object({
  content: schemaContenu,
});

function reponseErreur(statut: number, message: string) {
  return NextResponse.json({ error: message }, { status: statut });
}

async function chargerValeursInitiales(): Promise<Record<string, unknown> | null> {
  const origine = process.env.MGS_AGENCY_SHOWCASE_URL ?? URL_VITRINE_DEFAUT;
  let endpoint: URL;
  try {
    const base = new URL(origine);
    if ((base.protocol !== "https:" && base.hostname !== "localhost") || base.username || base.password) {
      throw new Error("Origine de vitrine non autorisee.");
    }
    endpoint = new URL("/api/vitrine/contenu-par-defaut", base.origin);
  } catch (error) {
    console.error("[mgs-vitrine-admin] Origine de vitrine invalide.", error);
    return null;
  }

  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      console.error(`[mgs-vitrine-admin] Valeurs initiales indisponibles (HTTP ${response.status}).`);
      return null;
    }
    const corps: unknown = await response.json();
    if (!corps || typeof corps !== "object" || Array.isArray(corps)) return null;
    const contenu = (corps as Record<string, unknown>).content;
    return contenu && typeof contenu === "object" && !Array.isArray(contenu)
      ? contenu as Record<string, unknown>
      : null;
  } catch (error) {
    console.error("[mgs-vitrine-admin] Impossible de lire les valeurs initiales.", error);
    return null;
  }
}

export async function GET(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.view");
  if ("response" in autorisation) return autorisation.response;

  const { data, error } = await getAdminClient()
    .from("agency_site_content")
    .select("content,updated_at,updated_by")
    .eq("id", true)
    .maybeSingle();

  if (error || !data) {
    console.error("[mgs-vitrine-admin] Contenu de la vitrine illisible.", error?.message);
    return reponseErreur(503, "Le contenu de la vitrine est momentanément indisponible.");
  }

  const enregistre = data.content && typeof data.content === "object"
    && !Array.isArray(data.content) && Object.keys(data.content).length > 0;
  const contenu = enregistre ? data.content : await chargerValeursInitiales();
  if (!contenu) {
    return reponseErreur(503, "Les valeurs actuelles de la vitrine ne peuvent pas être chargées. Réessayez après le déploiement du site vitrine.");
  }

  return NextResponse.json({
    content: contenu,
    updated_at: data.updated_at,
    updated_by: data.updated_by,
    source: enregistre ? "enregistre" : "valeurs_actuelles",
  });
}

export async function PATCH(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;

  const corpsBrut = await request.text();
  if (Buffer.byteLength(corpsBrut, "utf8") > TAILLE_CONTENU_MAX) {
    return reponseErreur(413, "Le contenu est trop volumineux (250 Ko maximum).");
  }

  let corps: unknown;
  try {
    corps = JSON.parse(corpsBrut);
  } catch {
    return reponseErreur(400, "Le contenu doit être un objet JSON valide.");
  }
  const analyse = schema.safeParse(corps);
  if (!analyse.success) {
    return reponseErreur(400, "Le document doit contenir un objet « content ».");
  }
  const contenu = analyse.data.content;

  const supabase = getAdminClient();
  const { data: avant, error: erreurLecture } = await supabase
    .from("agency_site_content")
    .select("content,updated_at")
    .eq("id", true)
    .maybeSingle();
  if (erreurLecture || !avant) {
    console.error("[mgs-vitrine-admin] Valeur avant modification illisible.", erreurLecture?.message);
    return reponseErreur(503, "Le contenu n’a pas pu être relu avant sa modification.");
  }

  const { error } = await supabase
    .from("agency_site_content")
    .update({ content: contenu, updated_by: autorisation.email.trim() })
    .eq("id", true);
  if (error) {
    console.error("[mgs-vitrine-admin] Enregistrement du contenu refusé.", error.message);
    return reponseErreur(503, "Le contenu de la vitrine n’a pas pu être enregistré.");
  }

  await journaliserAction(supabase, autorisation.email.trim(), {
    action: "contenu_vitrine_modifie",
    cible: "agency_site_content",
    cible_id: "true",
    avant: avant.content,
    apres: contenu,
  });

  return NextResponse.json({ ok: true, updated_at: new Date().toISOString() });
}
