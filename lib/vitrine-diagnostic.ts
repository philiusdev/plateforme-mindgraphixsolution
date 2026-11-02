/**
 * Analyse du contenu de la vitrine avant publication.
 *
 * Le diagnostic ne bloque rien : il aide l'editeur a voir les incoherences
 * avant d'enregistrer ou de publier. Il travaille sur une copie normalisee du
 * document, ne modifie jamais le contenu, et ne reprend aucune valeur saisie
 * dans ses messages (email, telephone, URL, identifiant, slug) pour qu'une
 * donnee personnelle ne se retrouve pas dans un journal ou une notification.
 */

import { estObjet, normaliserContenuVitrine } from "./vitrine-content.ts";

export type NiveauDiagnostic = "erreur" | "avertissement" | "conseil";

export type DiagnosticVitrine = {
  code: string;
  niveau: NiveauDiagnostic;
  onglet: string;
  message: string;
};

export type RapportVitrine = {
  diagnostics: DiagnosticVitrine[];
  compteurs: { erreurs: number; avertissements: number; conseils: number };
};

/** Ordre des onglets de l'editeur : il sert a garder un rapport stable. */
const ORDRE_ONGLETS = [
  "agence",
  "hero",
  "services",
  "tarifs",
  "realisations",
  "equipe",
  "faq",
  "navigation",
  "textes",
  "seo",
] as const;

/**
 * Textes connus du site. Cette liste reprend celle de la route
 * `app/api/admin/agency/vitrine/route.ts` : elle sert a compter les champs qui
 * garderont leur valeur par defaut, sans exposer ces valeurs.
 */
const CLES_TEXTES_CONNUES = [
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

const LIBELLES_RESEAUX: Record<string, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  x: "X",
};

function texte(valeur: unknown): string {
  return typeof valeur === "string" ? valeur.trim() : "";
}

function estVide(valeur: unknown): boolean {
  return texte(valeur).length === 0;
}

function estUrlHttp(valeur: string): boolean {
  const lien = valeur.trim();
  if (!lien) return false;
  try {
    const url = new URL(lien);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function emailValide(valeur: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valeur.trim());
}

/**
 * Une destination de navigation accepte une ancre, un chemin interne ou une
 * URL http(s). « # » reste le signe d'un lien encore a brancher.
 */
function destinationNavigationValide(valeur: string): boolean {
  const lien = valeur.trim();
  if (!lien || lien === "#") return true;
  if (lien.startsWith("#") || lien.startsWith("/")) return true;
  return estUrlHttp(lien);
}

/** Positions (1-based) des valeurs en double, une seule entree par valeur. */
function groupesEnDouble<T>(
  elements: readonly T[],
  valeur: (element: T) => string,
  versCle: (valeur: string) => string = (valeur) => valeur.toLowerCase(),
): number[][] {
  const groupes = new Map<string, number[]>();
  elements.forEach((element, index) => {
    const brut = valeur(element).trim();
    if (!brut) return;
    const cle = versCle(brut);
    const positions = groupes.get(cle);
    if (positions) positions.push(index + 1);
    else groupes.set(cle, [index + 1]);
  });
  return [...groupes.values()].filter((positions) => positions.length > 1);
}

function enumererPositions(positions: number[]): string {
  if (positions.length === 2) return `${positions[0]} et ${positions[1]}`;
  return `${positions.slice(0, -1).join(", ")} et ${positions[positions.length - 1]}`;
}

export function diagnostiquerContenuVitrine(contenu: unknown): RapportVitrine {
  const normalise = normaliserContenuVitrine(contenu);
  const diagnostics: DiagnosticVitrine[] = [];
  const dejaVus = new Set<string>();

  function ajouter(niveau: NiveauDiagnostic, onglet: string, code: string, message: string): void {
    const cle = `${onglet}\u0000${code}\u0000${niveau}\u0000${message}`;
    if (dejaVus.has(cle)) return;
    dejaVus.add(cle);
    diagnostics.push({ code, niveau, onglet, message });
  }

  if (!normalise.textes.heroTitle.some((ligne) => !estVide(ligne.texte))) {
    ajouter(
      "erreur",
      "hero",
      "hero-titre-vide",
      "Le titre du hero est vide : ajoutez au moins une ligne de texte.",
    );
  }

  const agence = normalise.agency;
  const email = texte(agence.email);
  if (email && !emailValide(email)) {
    ajouter(
      "avertissement",
      "agence",
      "agence-email-invalide",
      "L’adresse e-mail publique ne ressemble pas à une adresse valide.",
    );
  }

  const chiffresTelephone = texte(agence.phone).replace(/\D/g, "");
  if (chiffresTelephone.length < 6) {
    ajouter(
      "avertissement",
      "agence",
      "agence-telephone-invalide",
      "Le numéro de téléphone public contient moins de 6 chiffres.",
    );
  }

  if (estVide(agence.address)) {
    ajouter("avertissement", "agence", "agence-adresse-vide", "L’adresse publique de l’agence est vide.");
  }

  for (const [reseau, valeur] of Object.entries(agence.social)) {
    if (typeof valeur !== "string") continue;
    const lien = valeur.trim();
    if (!lien || lien === "#") continue;
    if (estUrlHttp(lien)) continue;
    const libelle = LIBELLES_RESEAUX[reseau];
    const sujet = libelle ? `Le lien ${libelle}` : `Le réseau « ${reseau} »`;
    ajouter(
      "avertissement",
      "agence",
      "agence-reseau-invalide",
      `${sujet} n’est pas une URL http(s) valide.`,
    );
  }

  for (const positions of groupesEnDouble(normalise.services, (service) => service.id)) {
    ajouter(
      "erreur",
      "services",
      "service-id-duplique",
      `Les services ${enumererPositions(positions)} partagent le même identifiant.`,
    );
  }

  normalise.services.forEach((service, index) => {
    const position = index + 1;
    if (estVide(service.id)) {
      ajouter("avertissement", "services", "service-id-vide", `Le service ${position} n’a pas d’identifiant.`);
    }
    if (estVide(service.title)) {
      ajouter("avertissement", "services", "service-titre-vide", `Le service ${position} n’a pas de titre.`);
    }
    if (service.fromPrice === 0) {
      ajouter("conseil", "services", "service-prix-zero", `Le service ${position} affiche un prix de départ à zéro.`);
    }
  });

  for (const positions of groupesEnDouble(normalise.offresCartes, (carte) => carte.id)) {
    ajouter(
      "erreur",
      "tarifs",
      "carte-id-duplique",
      `Les cartes ${enumererPositions(positions)} partagent le même identifiant.`,
    );
  }

  normalise.offresCartes.forEach((carte, index) => {
    const position = index + 1;
    if (carte.offres.length === 0) {
      ajouter("conseil", "tarifs", "carte-sans-offre", `La carte ${position} ne contient aucune offre.`);
    }
    if (estVide(carte.preset)) {
      ajouter("conseil", "tarifs", "carte-preset-vide", `La carte ${position} n’a pas de preset de brief.`);
    }
  });

  for (const positions of groupesEnDouble(normalise.projects, (projet) => projet.slug)) {
    ajouter(
      "erreur",
      "realisations",
      "projet-slug-duplique",
      `Les projets ${enumererPositions(positions)} partagent le même slug.`,
    );
  }

  normalise.projects.forEach((projet, index) => {
    const position = index + 1;
    const slug = texte(projet.slug);
    if (!slug) {
      ajouter("avertissement", "realisations", "projet-slug-vide", `Le projet ${position} n’a pas de slug.`);
    } else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      ajouter(
        "avertissement",
        "realisations",
        "projet-slug-invalide",
        `Le slug du projet ${position} doit être en minuscules, sans espace ni accent, et séparé par des tirets.`,
      );
    }

    if (estVide(projet.title)) {
      ajouter("avertissement", "realisations", "projet-titre-vide", `Le projet ${position} n’a pas de titre.`);
    }
    if (estVide(projet.description)) {
      ajouter(
        "avertissement",
        "realisations",
        "projet-description-vide",
        `Le projet ${position} n’a pas de description.`,
      );
    }

    const etude = projet.caseStudy;
    if (etude) {
      const couverture = texte(etude.cover);
      if (!couverture) {
        ajouter(
          "avertissement",
          "realisations",
          "etude-couverture-vide",
          `L’étude de cas du projet ${position} n’a pas d’image de couverture.`,
        );
      } else if (estVide(etude.coverAlt)) {
        ajouter(
          "avertissement",
          "realisations",
          "etude-couverture-alt-vide",
          `L’image de couverture de l’étude du projet ${position} n’a pas de texte alternatif.`,
        );
      }
      if (etude.sections.length === 0) {
        ajouter(
          "conseil",
          "realisations",
          "etude-sans-section",
          `L’étude de cas du projet ${position} ne contient aucune section.`,
        );
      }
    }

    const lien = texte(projet.link);
    if (lien && lien !== "#" && !estUrlHttp(lien)) {
      ajouter(
        "avertissement",
        "realisations",
        "projet-lien-invalide",
        `Le lien du projet ${position} n’est pas une URL http(s) valide.`,
      );
    }
  });

  normalise.creations.forEach((creation, index) => {
    const position = index + 1;
    const image = texte(creation.image);
    if (!image) {
      ajouter("avertissement", "realisations", "creation-image-vide", `La création ${position} n’a pas d’image.`);
    } else if (estVide(creation.alt)) {
      ajouter(
        "avertissement",
        "realisations",
        "creation-alt-vide",
        `L’image de la création ${position} n’a pas de texte alternatif.`,
      );
    }
    if (estVide(creation.legende)) {
      ajouter("conseil", "realisations", "creation-legende-vide", `La création ${position} n’a pas de légende.`);
    }
  });

  for (const positions of groupesEnDouble(normalise.team, (membre) => membre.name)) {
    ajouter(
      "avertissement",
      "equipe",
      "membre-nom-duplique",
      `Les membres ${enumererPositions(positions)} portent le même nom.`,
    );
  }

  normalise.team.forEach((membre, index) => {
    const position = index + 1;
    if (estVide(membre.name)) {
      ajouter("avertissement", "equipe", "membre-nom-vide", `Le membre ${position} n’a pas de nom.`);
    }
    if (estVide(membre.role)) {
      ajouter("avertissement", "equipe", "membre-role-vide", `Le membre ${position} n’a pas de rôle.`);
    }
  });

  normalise.timeline.forEach((entree, index) => {
    const position = index + 1;
    if (estVide(entree.year)) {
      ajouter(
        "avertissement",
        "equipe",
        "chronologie-annee-vide",
        `L’entrée ${position} de la chronologie n’a pas d’année.`,
      );
    }
    if (estVide(entree.event)) {
      ajouter(
        "avertissement",
        "equipe",
        "chronologie-evenement-vide",
        `L’entrée ${position} de la chronologie n’a pas d’événement.`,
      );
    }
  });

  normalise.faqs.forEach((faq, index) => {
    const position = index + 1;
    if (estVide(faq.q)) {
      ajouter("avertissement", "faq", "faq-question-vide", `La question ${position} est vide.`);
    }
    if (estVide(faq.a)) {
      ajouter("avertissement", "faq", "faq-reponse-vide", `La réponse ${position} est vide.`);
    }
  });

  for (const positions of groupesEnDouble(
    normalise.navigation,
    (lien) => lien.href,
    (valeur) => valeur,
  )) {
    ajouter(
      "avertissement",
      "navigation",
      "navigation-destination-dupliquee",
      `Les liens ${enumererPositions(positions)} mènent à la même destination.`,
    );
  }

  normalise.navigation.forEach((lien, index) => {
    const position = index + 1;
    const destination = texte(lien.href);
    if (estVide(lien.label)) {
      ajouter("avertissement", "navigation", "navigation-libelle-vide", `Le lien ${position} n’a pas de libellé.`);
    }
    if (!destination) {
      ajouter(
        "avertissement",
        "navigation",
        "navigation-destination-vide",
        `Le lien ${position} n’a pas de destination.`,
      );
    } else if (!destinationNavigationValide(destination)) {
      ajouter(
        "avertissement",
        "navigation",
        "navigation-destination-invalide",
        `La destination du lien ${position} n’est ni une ancre, ni un chemin interne, ni une URL http(s).`,
      );
    }
  });

  const vides = CLES_TEXTES_CONNUES.filter((cle) => estVide(normalise.textes[cle])).length;
  if (vides > 0) {
    ajouter(
      "conseil",
      "textes",
      "textes-vides",
      vides === 1
        ? "1 champ de texte est vide : il gardera la valeur du site."
        : `${vides} champs de texte sont vides : ils garderont les valeurs du site.`,
    );
  }

  const seo = normalise.seo;
  if (estObjet(seo)) {
    if (texte(seo.title).length > 60) {
      ajouter("avertissement", "seo", "seo-titre-long", "Le titre SEO dépasse 60 caractères.");
    }
    if (texte(seo.description).length > 160) {
      ajouter("avertissement", "seo", "seo-description-longue", "La description SEO dépasse 160 caractères.");
    }
    if (estVide(seo.ogImage)) {
      ajouter("conseil", "seo", "seo-image-vide", "L’image de partage (Open Graph) est vide.");
    }
  }

  const rang = (onglet: string): number => {
    const index = ORDRE_ONGLETS.indexOf(onglet as (typeof ORDRE_ONGLETS)[number]);
    return index === -1 ? ORDRE_ONGLETS.length : index;
  };

  diagnostics.sort(
    (a, b) =>
      rang(a.onglet) - rang(b.onglet) ||
      a.code.localeCompare(b.code, "fr") ||
      a.message.localeCompare(b.message, "fr"),
  );

  const compteurs = { erreurs: 0, avertissements: 0, conseils: 0 };
  for (const diagnostic of diagnostics) {
    if (diagnostic.niveau === "erreur") compteurs.erreurs += 1;
    else if (diagnostic.niveau === "avertissement") compteurs.avertissements += 1;
    else compteurs.conseils += 1;
  }

  return { diagnostics, compteurs };
}
