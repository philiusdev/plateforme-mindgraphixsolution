/**
 * Validation et publication du contenu de la vitrine.
 *
 * Ce module porte ce qui est partage entre la lecture, l'enregistrement du
 * brouillon et la publication : le schema Zod complet (chaque champ, pas
 * seulement les textes), la serialisation stable utilisee pour comparer le
 * document publie avec ce que le site public renvoie, et la detection des
 * erreurs « ressource absente » qui distinguent une migration non appliquee
 * d'une panne ordinaire.
 *
 * Le schema est ici et non dans la route pour que les tests le chargent sans
 * monter de serveur HTTP. Le code reste sans accents, comme le reste de la
 * plateforme ; les messages destines a l'administrateur sont accentues.
 */

import { z } from "zod";

/**
 * Message fixe renvoye quand la verification post-publication echoue.
 *
 * La publication peut reussir cote base alors que le site public sert encore
 * l'ancienne version (cache edge, delais de revalidation) : l'administrateur
 * doit lire cette phrase et attendre, jamais un faux « verifie ».
 */
export const MESSAGE_PROPAGATION_VITRINE =
  "La vitrine publique n’a pas encore reflété le changement (délai de propagation). Réessayez dans quelques minutes.";

/** Nombre maximal d'erreurs de validation renvoyees au panneau. */
export const ERREURS_RENVOYEES_MAX = 20;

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

export const schemaContenuVitrine = z.object({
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
    // Dimensions reelles de l'image sur mesure, relevées à l'envoi depuis la
    // console. Optionnelles : un document publié avant leur ajout, ou une
    // image dont l'en-tête n'a pas pu être lu, reste valide.
    ogImageWidth: z.number().int().positive().max(100000).optional(),
    ogImageHeight: z.number().int().positive().max(100000).optional(),
    keywords: z.array(chaine).max(20),
    noindex: z.boolean(),
  }).passthrough().optional(),
}).passthrough();

export const schemaEnveloppeVitrine = z.object({
  content: schemaContenuVitrine,
});

/** Une erreur de validation lisible par le panneau. */
export type ErreurValidationVitrine = {
  /** Chemin lisible : `textes.heroTitle[0].texte` ; `document` pour la racine. */
  chemin: string;
  message: string;
};

function cheminZod(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "document";
  let chemin = "";
  for (const segment of path) {
    if (typeof segment === "number") {
      chemin += `[${segment}]`;
    } else {
      const cle = String(segment);
      chemin += chemin ? `.${cle}` : cle;
    }
  }
  return chemin || "document";
}

/**
 * Aplatit les issues Zod en une liste bornee chemin + message.
 *
 * Le schema racine est `{ content: ... }` : le premier segment est retire du
 * chemin affiche, sinon chaque ligne porterait « content. » sans rien dire.
 * Au-dela de `ERREURS_RENVOYEES_MAX` la suite est perdue, volontairement : un
 * formulaire de deux cents erreurs illisible n'aide personne.
 */
export function detailsErreursZod(erreur: z.ZodError): ErreurValidationVitrine[] {
  return erreur.issues.slice(0, ERREURS_RENVOYEES_MAX).map((issue) => ({
    chemin: cheminZod(issue.path[0] === "content" ? issue.path.slice(1) : issue.path),
    message: issue.message,
  }));
}

/**
 * Serialisation stable d'une valeur JSON.
 *
 * `JSON.stringify` conserve l'ordre d'insertion des cles : deux documents
 * identiques mais construits dans un ordre different passeraient pour
 * differents. On trie donc les cles a chaque niveau et on ignore les valeurs
 * `undefined`, qui ne representent pas une donnee publiee.
 */
export function serialiserStable(valeur: unknown): string {
  if (valeur === undefined) return "undefined";
  if (valeur === null || typeof valeur !== "object") {
    return JSON.stringify(valeur) ?? "null";
  }
  if (Array.isArray(valeur)) {
    return `[${valeur.map(serialiserStable).join(",")}]`;
  }
  const objet = valeur as Record<string, unknown>;
  const cles = Object.keys(objet)
    .filter((cle) => objet[cle] !== undefined)
    .sort();
  return `{${cles.map((cle) => `${JSON.stringify(cle)}:${serialiserStable(objet[cle])}`).join(",")}}`;
}

function messageErreur(erreur: unknown): string {
  if (erreur && typeof erreur === "object" && "message" in erreur) {
    const message = (erreur as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

/**
 * Vrai quand l'erreur PostgreSQL/PostgREST signale des colonnes de brouillon
 * absentes : en pratique, la migration 202611160008 n'est pas appliquee.
 * PostgREST repond PGRST204/42703 selon le pilote ; les deux citent la colonne.
 */
export function estErreurColonnesBrouillonAbsentes(erreur: unknown): boolean {
  const message = messageErreur(erreur);
  return /draft_(content|updated_at|updated_by)/.test(message);
}

/**
 * Vrai quand l'erreur signale la table des versions absente : meme cause
 * (migration non appliquee), autre symptome (42P01 / PGRST205).
 */
export function estErreurTableVersionsAbsente(erreur: unknown): boolean {
  const message = messageErreur(erreur);
  return message.includes("agency_site_content_versions");
}
