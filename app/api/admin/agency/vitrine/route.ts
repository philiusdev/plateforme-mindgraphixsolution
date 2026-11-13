import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { fusionnerProfond } from "@/lib/vitrine-content";

const TAILLE_CONTENU_MAX = 250_000;
const URL_VITRINE_DEFAUT = "https://site-vitrine-mindgraphixsolution.vercel.app";
const chaine = z.string().max(5000);
const nombre = z.number().finite().nonnegative();
const texteHero = z.object({ texte: chaine, accent: z.boolean().optional() }).passthrough();

/**
 * Les textes de section connus aujourd'hui.
 *
 * La liste est volontairement separee du schema : elle sert aussi a verifier,
 * dans l'editeur, qu'aucun libelle courant n'a ete oublie. Les cles absentes
 * restent optionnelles pour qu'un document enregistre avant l'ajout d'un texte
 * continue d'etre accepte.
 */
const CLES_TEXTES = [
  "heroEyebrow",
  "heroIntro",
  "heroWorkLink",
  "heroContactLink",
  "heroPrimaryCta",
  "heroServiceLink",
  "heroMethodLink",
  "heroAgencyLink",
  "heroRingLabel",
  "heroResponse",
  "heroSignature",
  "servicesEyebrow",
  "servicesTitle",
  "servicesIntro",
  "servicesMore",
  "servicesDevis",
  "servicesEyebrowOld",
  "servicesTitleOld",
  "servicesIntroOld",
  "projectsEyebrow",
  "projectsTitle",
  "projectsIntro",
  "projectsTitleOld",
  "projectsIntroOld",
  "methodEyebrow",
  "methodTitle",
  "methodIntro",
  "methodEyebrowOld",
  "methodTitleOld",
  "methodeTitle",
  "agencyEyebrow",
  "agencyTitle",
  "agencyIntro",
  "agencyEyebrowOld",
  "agencyTitleOld",
  "agencyIntroOld",
  "agenceTitre",
  "agenceTexte",
  "agenceTexteSuite",
  "agenceRepereBase",
  "agenceRepereBaseValeur",
  "agenceRepereClients",
  "agenceRepereClientsValeur",
  "agenceRepereFondateur",
  "agenceRepereFondateurValeur",
  "faqEyebrow",
  "faqTitle",
  "faqEyebrowOld",
  "faqTitleOld",
  "questionsTitle",
  "portfolioLabel",
  "contactEyebrow",
  "contactTitle",
  "contactIntro",
  "contactPhoneLabel",
  "contactEmailLabel",
  "contactAddressLabel",
  "contactHoursLabel",
  "contactWhatsAppLabel",
  "contactBriefTitle",
  "contactBriefIntro",
  "contactBriefButton",
  "contactBriefNote",
  "contactBriefSeparator",
  "contactBriefWhatsApp",
  "contactEyebrowOld",
  "contactTitleOld",
  "contactIntroOld",
  "contactTitre",
  "contactTexte",
  "contactLabelWhatsApp",
  "contactLabelAdresse",
  "contactAdresseValeur",
  "contactLabelSuivre",
  "tariffsEyebrow",
  "tariffsTitle",
  "tariffsIntro",
  "tariffsCreateLabel",
  "tariffsIncludedLabel",
  "tariffsMonthLabel",
  "tariffsTalkLabel",
  "tariffsNoneLabel",
  "tariffsUnavailableLabel",
  "tariffsMoreLabel",
  "tariffsDetails",
  "trustEyebrow",
  "trustIntro",
  "trustClientsLabel",
  "advantagesEyebrow",
  "advantagesTitle",
  "advantagesIntro",
  "tipsEyebrow",
  "tipsTitle",
  "tipsIntro",
  "detailsEyebrow",
  "detailsTitle",
  "detailsIntro",
  "manifestePhrase",
  "manifesteReponse",
  "creationsTitle",
  "creationsIntro",
  "creationsVoir",
  "navigationClient",
  "navigationEspaceClient",
  "navigationMenu",
  "navigationClose",
  "navigationDialogTitle",
  "footerAddress",
  "footerHours",
  "footerContact",
  "footerSocial",
  "piedAppel",
  "piedDroits",
  "ctaEyebrow",
  "ctaTitle",
  "ctaIntro",
  "ctaPrimary",
  "ctaSecondary",
] as const;

const champsTextes = Object.fromEntries(
  CLES_TEXTES.map((cle) => [cle, chaine.optional()]),
);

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
    social: z.object({ facebook: chaine, instagram: chaine, linkedin: chaine, x: chaine }).passthrough(),
  }).passthrough(),
  services: z.array(z.object({
    id: chaine,
    title: chaine,
    tagline: chaine,
    description: chaine,
    features: z.array(chaine).max(30),
    fromPrice: nombre,
  }).passthrough()).max(50),
  processSteps: z.array(z.object({ num: chaine, title: chaine, desc: chaine }).passthrough()).max(50),
  etapesProjet: z.array(z.object({ num: chaine, title: chaine, description: chaine }).passthrough()).max(50).optional(),
  offresCartes: z.array(z.object({
    id: chaine,
    titre: chaine,
    description: chaine,
    prestations: z.array(chaine).max(30),
    offres: z.array(z.object({ label: chaine, prix: nombre }).passthrough()).max(10),
    dessin: z.enum(["navigateur", "application", "affiches"]),
    preset: chaine,
  }).passthrough()).max(20).optional(),
  creations: z.array(z.object({
    titre: chaine,
    legende: chaine,
    image: chaine.optional(),
    alt: chaine.optional(),
    description: chaine.optional(),
    tags: z.array(chaine).max(30).optional(),
    lien: chaine.optional(),
  }).passthrough()).max(50).optional(),
  statistiques: z.array(z.object({ value: chaine, label: chaine }).passthrough()).max(50).optional(),
  avantages: z.array(z.object({ title: chaine, description: chaine }).passthrough()).max(50).optional(),
  conseils: z.array(z.object({
    id: chaine,
    label: chaine,
    title: chaine,
    description: chaine,
    points: z.array(chaine).max(30),
  }).passthrough()).max(50).optional(),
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
      facts: z.array(z.object({ label: chaine, value: chaine }).passthrough()).max(30),
      sections: z.array(z.object({ title: chaine, description: chaine }).passthrough()).max(30),
    }).passthrough().optional(),
  }).passthrough()).max(50),
  team: z.array(z.object({
    name: chaine,
    role: chaine,
    bio: chaine,
    skills: z.array(chaine).max(30),
    portfolio: chaine.optional(),
  }).passthrough()).max(50),
  timeline: z.array(z.object({ year: chaine, event: chaine }).passthrough()).max(100),
  faqs: z.array(z.object({ q: chaine, a: chaine }).passthrough()).max(100),
  navigation: z.array(z.object({ label: chaine, href: chaine }).passthrough()).max(30),
  textes: z.object({
    heroTitle: z.array(texteHero).min(1).max(20),
    ...champsTextes,
  }).passthrough(),
  // Le referencement est optionnel : un document publie avant l'ajout de ces
  // champs reste valide, et une console plus ancienne peut continuer d'ecrire
  // sans le connaitre.
  seo: z.object({
    title: chaine,
    description: chaine,
    ogTitle: chaine,
    ogDescription: chaine,
    ogImage: chaine,
    keywords: z.array(chaine).max(20),
    noindex: z.boolean(),
  }).passthrough().optional(),
}).passthrough();
const schema = z.object({
  content: schemaContenu,
});

function reponseErreur(statut: number, message: string) {
  return NextResponse.json({ error: message }, { status: statut });
}

/**
 * Cache court des valeurs publiques de depart.
 *
 * La lecture complete du contenu enregistre est fusionnee avec ces valeurs :
 * c'est ce qui permet a l'editeur de montrer une section ajoutee sur le site
 * apres la derniere publication. Sans cache, chaque ouverture de l'onglet
 * appellerait le site public. Le cache est volontairement court : une valeur
 * par defaut corrigee sur le site doit reapparaitre vite dans la console.
 */
const DUREE_CACHE_DEFAUTS_MS = 5 * 60_000;
const DUREE_CACHE_ECHEC_MS = 30_000;
let cacheValeursInitiales: {
  valeur: Record<string, unknown> | null;
  erreur: string | null;
  expiration: number;
} | null = null;

async function chargerValeursInitiales(forcer = false): Promise<{
  valeur: Record<string, unknown> | null;
  erreur: string | null;
}> {
  const maintenant = Date.now();
  if (!forcer && cacheValeursInitiales && cacheValeursInitiales.expiration > maintenant) {
    return { valeur: cacheValeursInitiales.valeur, erreur: cacheValeursInitiales.erreur };
  }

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
    const erreur = "La source de la vitrine est mal configurée. Vérifiez MGS_AGENCY_SHOWCASE_URL dans sa configuration de déploiement.";
    cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
    return { valeur: null, erreur };
  }

  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      console.error(`[mgs-vitrine-admin] Valeurs initiales indisponibles (HTTP ${response.status}).`);
      const erreur = `La source de la vitrine répond avec HTTP ${response.status}. Vérifiez son déploiement et MGS_AGENCY_SHOWCASE_URL.`;
      cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
      return { valeur: null, erreur };
    }
    let corps: unknown;
    try {
      corps = await response.json();
    } catch {
      const erreur = "La source de la vitrine a répondu avec un contenu illisible.";
      cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
      return { valeur: null, erreur };
    }
    if (!corps || typeof corps !== "object" || Array.isArray(corps)) {
      const erreur = "La source de la vitrine a renvoyé une réponse invalide.";
      cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
      return { valeur: null, erreur };
    }
    const contenu = (corps as Record<string, unknown>).content;
    const valeur = contenu && typeof contenu === "object" && !Array.isArray(contenu)
      ? contenu as Record<string, unknown>
      : null;
    const erreur = valeur
      ? null
      : "La source de la vitrine a répondu sans contenu par défaut exploitable.";
    cacheValeursInitiales = {
      valeur,
      erreur,
      expiration: maintenant + (valeur ? DUREE_CACHE_DEFAUTS_MS : DUREE_CACHE_ECHEC_MS),
    };
    return { valeur, erreur };
  } catch (error) {
    console.error("[mgs-vitrine-admin] Impossible de lire les valeurs initiales.", error);
    const erreur = "La source de la vitrine n’a pas pu être jointe. Vérifiez son déploiement et MGS_AGENCY_SHOWCASE_URL.";
    cacheValeursInitiales = { valeur: null, erreur, expiration: maintenant + DUREE_CACHE_ECHEC_MS };
    return { valeur: null, erreur };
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
  const actualiser = new URL(request.url).searchParams.get("actualiser") === "1";
  const { valeur: contenuInitial, erreur: erreurSource } = await chargerValeursInitiales(actualiser);
  // Le contenu enregistre prime, mais les sections qu'il ne porte pas encore
  // viennent des valeurs publiques : l'editeur voit ainsi toutes les sections,
  // et une publication ne remplace pas un champ inconnu par du vide.
  const contenu = enregistre
    ? (contenuInitial
      ? fusionnerProfond(contenuInitial, data.content) as Record<string, unknown>
      : data.content as Record<string, unknown>)
    : contenuInitial;
  if (!contenu) {
    return reponseErreur(
      503,
      `Le contenu enregistré est vide et les valeurs actuelles de la vitrine sont indisponibles. ${erreurSource ?? "Vérifiez le déploiement de la source de la vitrine."}`,
    );
  }

  return NextResponse.json({
    content: contenu,
    updated_at: data.updated_at,
    updated_by: data.updated_by,
    source: enregistre ? "enregistre" : "valeurs_actuelles",
    defaults: Boolean(contenuInitial),
  });
}

export async function PATCH(request: Request) {
  const autorisation = await requirePlatformPermission(request, "agency.manage");
  if ("response" in autorisation) return autorisation.response;
  const reauthentification = await exigerCodePersonnel(request, autorisation.email);
  if (reauthentification) return reauthentification;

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
  const contenuSaisi = analyse.data.content;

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

  // Une cle que la console ne connait pas encore survit a la publication :
  // le document saisi complete l'ancien au lieu de le remplacer en entier.
  const contenu = fusionnerProfond(avant.content, contenuSaisi) as Record<string, unknown>;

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
