/**
 * Forme du contenu public de la vitrine, partagee par la route d'administration
 * et par l'editeur du centre de controle.
 *
 * Le site vitrine possede sa propre copie du contrat (`lib/agency-data.ts` et
 * `lib/contenu-vitrine.ts` dans le depot du site). Ce fichier ne remplace pas
 * cette copie : il decrit ce que la console accepte de lire et d'ecrire, en
 * conservant les cles qu'il ne connait pas encore. Une section ajoutee plus tard
 * sur le site ne doit pas disparaitre parce que la console a ete deployee avant
 * elle.
 *
 * Le code reste sans accents, comme le reste de la plateforme ; les libelles
 * affiches a l'administrateur sont accentues dans les composants.
 */

export type ReseauxSociauxVitrine = {
  facebook: string;
  instagram: string;
  linkedin: string;
  x: string;
  [cle: string]: unknown;
};

export type AgenceVitrine = {
  name: string;
  short: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  address: string;
  hours: string;
  domain: string;
  social: ReseauxSociauxVitrine;
  [cle: string]: unknown;
};

export type ServiceVitrine = {
  id: string;
  title: string;
  tagline: string;
  description: string;
  features: string[];
  fromPrice: number;
  [cle: string]: unknown;
};

export type EtapeVitrine = {
  num: string;
  title: string;
  desc: string;
  [cle: string]: unknown;
};

export type EtapeProjetVitrine = {
  num: string;
  title: string;
  description: string;
  [cle: string]: unknown;
};

export type OffreCarteVitrine = {
  id: string;
  titre: string;
  description: string;
  prestations: string[];
  offres: { label: string; prix: number; [cle: string]: unknown }[];
  dessin: "navigateur" | "application" | "affiches";
  preset: string;
  [cle: string]: unknown;
};

export type CreationVitrine = {
  titre: string;
  legende: string;
  image?: string;
  alt?: string;
  description?: string;
  tags?: string[];
  lien?: string;
  [cle: string]: unknown;
};

export type StatistiqueVitrine = {
  value: string;
  label: string;
  [cle: string]: unknown;
};

export type AvantageVitrine = {
  title: string;
  description: string;
  [cle: string]: unknown;
};

export type ConseilVitrine = {
  id: string;
  label: string;
  title: string;
  description: string;
  points: string[];
  [cle: string]: unknown;
};

export type FaitEtudeVitrine = { label: string; value: string; [cle: string]: unknown };
export type SectionEtudeVitrine = { title: string; description: string; [cle: string]: unknown };

export type EtudeDeCasVitrine = {
  cover: string;
  coverAlt: string;
  introduction: string;
  facts: FaitEtudeVitrine[];
  sections: SectionEtudeVitrine[];
  [cle: string]: unknown;
};

export type ProjetVitrine = {
  slug: string;
  title: string;
  category: string;
  description: string;
  tags: string[];
  link: string;
  caseStudy?: EtudeDeCasVitrine;
  [cle: string]: unknown;
};

export type MembreVitrine = {
  name: string;
  role: string;
  bio: string;
  skills: string[];
  portfolio?: string;
  [cle: string]: unknown;
};

export type TitreHeroVitrine = {
  texte: string;
  accent?: boolean;
  [cle: string]: unknown;
};

export type TextesVitrine = {
  heroTitle: TitreHeroVitrine[];
  [cle: string]: unknown;
};

/**
 * Referencement de la page d'accueil.
 *
 * Les champs vides ne sont pas une erreur : le site reprend ses valeurs par
 * defaut. La console les rend modifiables pour que le titre et la description
 * affiches dans les moteurs de recherche ne dependent plus d'un deploiement.
 */
export type SeoVitrine = {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  // Dimensions reelles de l'image de partage sur mesure, lues a son envoi
  // depuis la console. Absentes pour l'image par defaut du site (deja
  // declarees par le site) et pour tout envoi non lu : le site retombe alors
  // sur une image sans dimensions plutot qu'avec des valeurs inventees.
  ogImageWidth?: number;
  ogImageHeight?: number;
  keywords: string[];
  noindex: boolean;
  [cle: string]: unknown;
};

export type ContenuVitrine = {
  agency: AgenceVitrine;
  services: ServiceVitrine[];
  processSteps: EtapeVitrine[];
  etapesProjet: EtapeProjetVitrine[];
  offresCartes: OffreCarteVitrine[];
  creations: CreationVitrine[];
  statistiques: StatistiqueVitrine[];
  avantages: AvantageVitrine[];
  conseils: ConseilVitrine[];
  projects: ProjetVitrine[];
  team: MembreVitrine[];
  timeline: { year: string; event: string; [cle: string]: unknown }[];
  faqs: { q: string; a: string; [cle: string]: unknown }[];
  navigation: { label: string; href: string; [cle: string]: unknown }[];
  textes: TextesVitrine;
  seo: SeoVitrine;
  [cle: string]: unknown;
};

export function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return Boolean(valeur && typeof valeur === "object" && !Array.isArray(valeur));
}

function chaine(valeur: unknown, defaut = ""): string {
  return typeof valeur === "string" ? valeur : defaut;
}

function chaineOptionnelle(valeur: unknown): string | undefined {
  return typeof valeur === "string" ? valeur : undefined;
}

/** Dimension d'image publiee : entier positif borne, sinon absente. */
function dimensionImage(valeur: unknown): number | undefined {
  return typeof valeur === "number" && Number.isInteger(valeur) && valeur > 0 && valeur <= 100000
    ? valeur
    : undefined;
}

function nombre(valeur: unknown, defaut = 0): number {
  if (typeof valeur === "number" && Number.isFinite(valeur)) return valeur;
  if (typeof valeur === "string" && valeur.trim() && Number.isFinite(Number(valeur))) return Number(valeur);
  return defaut;
}

function liste(valeur: unknown): unknown[] {
  return Array.isArray(valeur) ? valeur : [];
}

function listeChaines(valeur: unknown): string[] {
  return liste(valeur).filter((element): element is string => typeof element === "string");
}

function objet(valeur: unknown): Record<string, unknown> {
  return estObjet(valeur) ? valeur : {};
}

function normaliserService(brut: unknown): ServiceVitrine {
  const service = objet(brut);
  return {
    ...service,
    id: chaine(service.id),
    title: chaine(service.title),
    tagline: chaine(service.tagline),
    description: chaine(service.description),
    features: listeChaines(service.features),
    fromPrice: nombre(service.fromPrice),
  };
}

function normaliserEtape(brut: unknown): EtapeVitrine {
  const etape = objet(brut);
  return {
    ...etape,
    num: chaine(etape.num),
    title: chaine(etape.title),
    desc: chaine(etape.desc),
  };
}

function normaliserEtapeProjet(brut: unknown): EtapeProjetVitrine {
  const etape = objet(brut);
  return {
    ...etape,
    num: chaine(etape.num),
    title: chaine(etape.title),
    description: chaine(etape.description),
  };
}

function normaliserOffreCarte(brut: unknown): OffreCarteVitrine {
  const carte = objet(brut);
  const dessin = chaine(carte.dessin);
  return {
    ...carte,
    id: chaine(carte.id),
    titre: chaine(carte.titre),
    description: chaine(carte.description),
    prestations: listeChaines(carte.prestations),
    offres: liste(carte.offres).map((element) => {
      const offre = objet(element);
      return { ...offre, label: chaine(offre.label), prix: nombre(offre.prix) };
    }),
    dessin: dessin === "application" || dessin === "affiches" ? dessin : "navigateur",
    preset: chaine(carte.preset),
  };
}

function normaliserCreation(brut: unknown): CreationVitrine {
  const creation = objet(brut);
  return {
    ...creation,
    titre: chaine(creation.titre),
    legende: chaine(creation.legende),
    image: chaineOptionnelle(creation.image),
    alt: chaineOptionnelle(creation.alt),
    description: chaineOptionnelle(creation.description),
    tags: Array.isArray(creation.tags) ? listeChaines(creation.tags) : undefined,
    lien: chaineOptionnelle(creation.lien),
  };
}

function normaliserEtude(brut: unknown): EtudeDeCasVitrine {
  const etude = objet(brut);
  return {
    ...etude,
    cover: chaine(etude.cover),
    coverAlt: chaine(etude.coverAlt),
    introduction: chaine(etude.introduction),
    facts: liste(etude.facts).map((element) => {
      const fait = objet(element);
      return { ...fait, label: chaine(fait.label), value: chaine(fait.value) };
    }),
    sections: liste(etude.sections).map((element) => {
      const section = objet(element);
      return { ...section, title: chaine(section.title), description: chaine(section.description) };
    }),
  };
}

function normaliserProjet(brut: unknown): ProjetVitrine {
  const projet = objet(brut);
  return {
    ...projet,
    slug: chaine(projet.slug),
    title: chaine(projet.title),
    category: chaine(projet.category),
    description: chaine(projet.description),
    tags: listeChaines(projet.tags),
    link: chaine(projet.link),
    caseStudy: estObjet(projet.caseStudy) ? normaliserEtude(projet.caseStudy) : undefined,
  };
}

function normaliserMembre(brut: unknown): MembreVitrine {
  const membre = objet(brut);
  return {
    ...membre,
    name: chaine(membre.name),
    role: chaine(membre.role),
    bio: chaine(membre.bio),
    skills: listeChaines(membre.skills),
    portfolio: chaineOptionnelle(membre.portfolio),
  };
}

/**
 * Ramene un document lu depuis l'API a une forme complete pour l'editeur.
 *
 * Les tableaux absents deviennent vides, les textes absents deviennent vides,
 * mais les cles inconnues sont conservees telles quelles. C'est volontaire :
 * une section ajoutee sur le site apres le deploiement de la console doit
 * traverser une lecture puis une ecriture sans etre perdue.
 */
export function normaliserContenuVitrine(brut: unknown): ContenuVitrine {
  const racine = objet(brut);
  const agence = objet(racine.agency);
  const social = objet(agence.social);
  const textes = objet(racine.textes);
  const seo = objet(racine.seo);

  return {
    ...racine,
    agency: {
      ...agence,
      name: chaine(agence.name),
      short: chaine(agence.short),
      city: chaine(agence.city),
      country: chaine(agence.country),
      email: chaine(agence.email),
      phone: chaine(agence.phone),
      address: chaine(agence.address),
      hours: chaine(agence.hours),
      domain: chaine(agence.domain),
      social: {
        ...social,
        facebook: chaine(social.facebook),
        instagram: chaine(social.instagram),
        linkedin: chaine(social.linkedin),
        x: chaine(social.x),
      },
    },
    services: liste(racine.services).map(normaliserService),
    processSteps: liste(racine.processSteps).map(normaliserEtape),
    etapesProjet: liste(racine.etapesProjet).map(normaliserEtapeProjet),
    offresCartes: liste(racine.offresCartes).map(normaliserOffreCarte),
    creations: liste(racine.creations).map(normaliserCreation),
    statistiques: liste(racine.statistiques).map((element) => {
      const statistique = objet(element);
      return { ...statistique, value: chaine(statistique.value), label: chaine(statistique.label) };
    }),
    avantages: liste(racine.avantages).map((element) => {
      const avantage = objet(element);
      return { ...avantage, title: chaine(avantage.title), description: chaine(avantage.description) };
    }),
    conseils: liste(racine.conseils).map((element) => {
      const conseil = objet(element);
      return {
        ...conseil,
        id: chaine(conseil.id),
        label: chaine(conseil.label),
        title: chaine(conseil.title),
        description: chaine(conseil.description),
        points: listeChaines(conseil.points),
      };
    }),
    projects: liste(racine.projects).map(normaliserProjet),
    team: liste(racine.team).map(normaliserMembre),
    timeline: liste(racine.timeline).map((element) => {
      const entree = objet(element);
      return { ...entree, year: chaine(entree.year), event: chaine(entree.event) };
    }),
    faqs: liste(racine.faqs).map((element) => {
      const faq = objet(element);
      return { ...faq, q: chaine(faq.q), a: chaine(faq.a) };
    }),
    navigation: liste(racine.navigation).map((element) => {
      const lien = objet(element);
      return { ...lien, label: chaine(lien.label), href: chaine(lien.href) };
    }),
    textes: {
      ...textes,
      heroTitle: liste(textes.heroTitle).map((element) => {
        const ligne = objet(element);
        return { ...ligne, texte: chaine(ligne.texte), accent: ligne.accent === true };
      }),
    },
    seo: {
      ...seo,
      title: chaine(seo.title),
      description: chaine(seo.description),
      ogTitle: chaine(seo.ogTitle),
      ogDescription: chaine(seo.ogDescription),
      ogImage: chaine(seo.ogImage),
      ogImageWidth: dimensionImage(seo.ogImageWidth),
      ogImageHeight: dimensionImage(seo.ogImageHeight),
      keywords: listeChaines(seo.keywords),
      noindex: seo.noindex === true,
    },
  };
}

/**
 * Fusion profonde : les objets se completent, les tableaux et les valeurs
 * simples sont remplaces par la version la plus recente.
 *
 * Elle sert deux fois : lire le contenu enregistre par-dessus les valeurs
 * actuelles du site (pour que l'editeur voie toutes les sections), et ecrire le
 * contenu saisi par-dessus l'ancien (pour qu'une cle inconnue de la console ne
 * soit jamais effacee par une publication).
 */
export function fusionnerProfond(base: unknown, dessus: unknown): unknown {
  if (dessus === undefined) return base;
  if (!estObjet(base) || !estObjet(dessus)) return dessus;
  const resultat: Record<string, unknown> = { ...base };
  for (const [cle, valeur] of Object.entries(dessus)) {
    resultat[cle] = fusionnerProfond(base[cle], valeur);
  }
  return resultat;
}

/** Modifie une valeur imbriquee sans muter le document d'origine. */
export function avecChemin<T>(valeur: T, chemin: readonly (string | number)[], nouvelle: unknown): T {
  if (chemin.length === 0) return nouvelle as T;
  const [tete, ...reste] = chemin;
  if (Array.isArray(valeur)) {
    const copie = valeur.slice();
    const index = typeof tete === "number" ? tete : Number(tete);
    copie[index] = avecChemin(copie[index], reste, nouvelle);
    return copie as unknown as T;
  }
  if (estObjet(valeur)) {
    const copie: Record<string, unknown> = { ...valeur };
    const cle = String(tete);
    copie[cle] = avecChemin(copie[cle], reste, nouvelle);
    return copie as T;
  }
  const cle = String(tete);
  return { [cle]: avecChemin(undefined, reste, nouvelle) } as T;
}
