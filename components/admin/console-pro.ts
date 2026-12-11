/**
 * Donnees des vues « console pro » : sessions, taches, systeme et barre de sante.
 *
 * Les contrats viennent de `mgs-vps` (`/v1/admin/securite/sessions`,
 * `/v1/admin/jobs`, `/v1/admin/systeme`) et de `/api/health`. Ce module ne
 * fait aucun appel reseau : il nomme les champs tels que le serveur les
 * renvoie, et donne les regles d'affichage partagees (valeur absente,
 * troncature, pourcentage, duree). Une valeur absente se dit
 * « Non renseigne », jamais un zero ni une estimation inventee.
 */

export type SessionConsole = {
  id: string;
  user_id: string | null;
  email: string | null;
  cree_le: string | null;
  expire_le: string | null;
  user_agent: string | null;
  ip_address: string | null;
  actuelle: boolean;
};

export type ReponseSessions = {
  sessions: SessionConsole[];
};

export type FileTache = {
  name: string;
  en_attente: number | null;
  actifs: number | null;
  echoues: number | null;
};

export type JobRecent = {
  id: string;
  name: string;
  state: string;
  cree_le: string | null;
  echoue_le: string | null;
  erreur: string | null;
};

export type ReponseJobs = {
  files: FileTache[];
  recents: JobRecent[];
  genere_le: string | null;
  avertissements?: string[];
};

/**
 * Diagnostic d'un fournisseur rendu par `/v1/admin/systeme` : `acces`
 * resume jeton absent ou invalide, equipe inaccessible ou organisation
 * incoherente ; le detail corrigeable vit dans `erreur`, message serveur
 * prete a afficher. Tous les champs sont optionnels et defensifs : un
 * ancien backend peut ne renvoyer aucun d'eux.
 */
export type FournisseurVercelSysteme = {
  acces?: boolean | null;
  erreur?: string | null;
  compte?: string | null;
  equipe_configuree?: string | null;
  equipe_accessible?: boolean | null;
};

export type FournisseurGithubSysteme = {
  acces?: boolean | null;
  erreur?: string | null;
  compte?: string | null;
  organisation_configuree?: string | null;
  organisation_coherente?: boolean | null;
};

export type FournisseursSysteme = {
  vercel?: FournisseurVercelSysteme | null;
  github?: FournisseurGithubSysteme | null;
};

export type ReponseSysteme = {
  charge_moyenne: (number | null)[];
  memoire: {
    totale_bytes: number | null;
    disponible_bytes: number | null;
    swap_totale_bytes: number | null;
    swap_libre_bytes: number | null;
  } | null;
  disque: {
    total_bytes: number | null;
    libre_bytes: number | null;
    pct_utilise: number | null;
  } | null;
  uptime_sec: number | null;
  genere_le: string | null;
  /** Diagnostic fournisseurs : absent chez un ancien backend. */
  fournisseurs?: FournisseursSysteme | null;
  avertissements?: string[];
  /** Champ defensif : seulement si le backend le renvoie un jour. */
  coeurs?: number | null;
};

/** Libelle d'une valeur texte absente : « Non renseigne », jamais vide. */
export function valeurTexte(valeur: string | null | undefined): string {
  return typeof valeur === "string" && valeur.trim() ? valeur : "Non renseigné";
}

/** Tronque proprement un texte long ; le texte complet reste en `title`. */
export function tronquerTexte(
  valeur: string | null | undefined,
  maximum: number,
): string {
  if (typeof valeur !== "string" || !valeur.trim()) return "Non renseigné";
  return valeur.length > maximum ? `${valeur.slice(0, maximum)}…` : valeur;
}

/** Un compteur lu, ou « Non renseigne » quand la source ne l'a pas donne. */
export function nombreOuNonRenseigne(valeur: number | null | undefined): string {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return "Non renseigné";
  return new Intl.NumberFormat("fr-FR").format(valeur);
}

/** Un nombre reel formate en francais, ou « Non renseigne ». */
export function nombreReelOuNonRenseigne(
  valeur: number | null | undefined,
): string {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return "Non renseigné";
  return valeur.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
}

const UNITES_OCTETS = ["o", "Ko", "Mo", "Go", "To"] as const;

/** Octets en unite lisible ; absent ou negatif se dit « Non renseigne ». */
export function formaterOctets(octets: number | null | undefined): string {
  if (typeof octets !== "number" || !Number.isFinite(octets) || octets < 0) {
    return "Non renseigné";
  }
  let valeur = octets;
  let unite = 0;
  while (valeur >= 1024 && unite < UNITES_OCTETS.length - 1) {
    valeur /= 1024;
    unite += 1;
  }
  const formatee = valeur.toLocaleString("fr-FR", {
    maximumFractionDigits: valeur >= 100 || Number.isInteger(valeur) ? 0 : 1,
  });
  return `${formatee} ${UNITES_OCTETS[unite]}`;
}

/**
 * Pourcentage borne entre 0 et 100, ou `null` quand une des deux valeurs
 * manque. Le `null` est l'etat « jauge absente » : l'ecran n'affiche alors
 * aucune barre remplie plutot qu'un niveau invente.
 */
export function pourcentage(
  utilise: number | null | undefined,
  total: number | null | undefined,
): number | null {
  if (
    typeof utilise !== "number" ||
    typeof total !== "number" ||
    !Number.isFinite(utilise) ||
    !Number.isFinite(total) ||
    total <= 0 ||
    utilise < 0
  ) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round((utilise / total) * 100)));
}

/** Duree de fonctionnement humaine : « 3 j 4 h », « 2 h 15 min », « 45 s ». */
export function formaterUptime(secondes: number | null | undefined): string {
  if (typeof secondes !== "number" || !Number.isFinite(secondes) || secondes < 0) {
    return "Non renseigné";
  }
  const totalMinutes = Math.floor(secondes / 60);
  const jours = Math.floor(totalMinutes / (60 * 24));
  const heures = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  const restantes = Math.floor(secondes % 60);
  if (jours > 0) return `${jours} j ${heures} h`;
  if (heures > 0) return `${heures} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min`;
  return `${restantes} s`;
}

/** Ton d'un badge d'etat de tache, sans traduire l'etat affiche tel quel. */
export function tonEtatTache(
  etat: string | null | undefined,
): "vert" | "orange" | "rouge" | "bleu" | "neutre" {
  const valeur = (etat ?? "").toLocaleLowerCase("fr-FR");
  if (/(echou|fail|error|dead)/.test(valeur)) return "rouge";
  if (/(termin|complet|success|done|ok)/.test(valeur)) return "vert";
  if (/(actif|running|en_cours|cours)/.test(valeur)) return "bleu";
  if (/(attente|pending|queued|retry|retard)/.test(valeur)) return "orange";
  return "neutre";
}

/** Texte present tel quel, ou `null` quand il manque : l'appelant decide de l'afficher. */
export function valeurTexteOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur : null;
}

/**
 * Badge d'un fournisseur : vert seulement quand `acces` vaut exactement
 * `true`. Tout le reste (faux, absent, objet manquant) se lit
 * « A verifier » plutot que deviner une connexion.
 */
export function etatFournisseur(
  fournisseur: { acces?: boolean | null } | null | undefined,
): { ton: "vert" | "orange"; libelle: string } {
  return fournisseur?.acces === true
    ? { ton: "vert", libelle: "Connecté" }
    : { ton: "orange", libelle: "À vérifier" };
}

/** Ligne « Compte : x », seulement quand le compte est present. */
export function ligneCompteFournisseur(
  compte: string | null | undefined,
): string | null {
  const valeur = valeurTexteOuNull(compte);
  return valeur ? `Compte : ${valeur}` : null;
}

/**
 * Equipe Vercel configuree et son accessibilite, en texte simple. Le
 * suffixe d'accessibilite n'apparait que si le booleen est present ;
 * sans equipe configuree, la ligne dit « Non renseigne » sans qualifier
 * une equipe inconnue.
 */
export function detailEquipeVercel(
  fournisseur: FournisseurVercelSysteme | null | undefined,
): string {
  const equipe = valeurTexteOuNull(
    fournisseur && typeof fournisseur === "object"
      ? fournisseur.equipe_configuree
      : null,
  );
  if (!equipe) return "Équipe configurée : Non renseigné";
  const base = `Équipe configurée : ${equipe}`;
  if (fournisseur?.equipe_accessible === true) return `${base} · accessible`;
  if (fournisseur?.equipe_accessible === false) return `${base} · non accessible`;
  return base;
}

/**
 * Organisation GitHub configuree et sa coherence avec le jeton. Meme
 * regle que l'equipe Vercel : pas de suffixe sans booleen, pas de nom
 * invente sans configuration.
 */
export function detailOrganisationGithub(
  fournisseur: FournisseurGithubSysteme | null | undefined,
): string {
  const organisation = valeurTexteOuNull(
    fournisseur && typeof fournisseur === "object"
      ? fournisseur.organisation_configuree
      : null,
  );
  if (!organisation) return "Organisation : Non renseigné";
  const base = `Organisation : ${organisation}`;
  if (fournisseur?.organisation_coherente === true) return `${base} · cohérente`;
  if (fournisseur?.organisation_coherente === false) {
    return `${base} · différente du jeton`;
  }
  return base;
}

/**
 * Message d'erreur du backend, affiche tel quel quand l'acces n'est pas
 * confirme. Un acces confirme ne montre aucune erreur, meme si le champ
 * trainait dans la reponse ; sans message serveur, rien n'est invente.
 */
export function erreurFournisseur(
  fournisseur:
    | { acces?: boolean | null; erreur?: string | null }
    | null
    | undefined,
): string | null {
  if (
    !fournisseur ||
    typeof fournisseur !== "object" ||
    fournisseur.acces === true
  ) {
    return null;
  }
  return valeurTexteOuNull(fournisseur.erreur);
}

export type EtatBarreSante = {
  ton: "vert" | "orange" | "rouge" | "neutre";
  libelle: string;
  sitesInjoignables: number | null;
};

/**
 * Derive la pastille permanente depuis la reponse de `/api/health`.
 *
 * La reponse peut etre un 503 « hs » avec un corps valide : ce n'est pas une
 * erreur de lecture, c'est le statut affiche. Seule une reponse illisible ou
 * un appel en echec donne « Indisponible » (rouge) ; un statut inconnu ne
 * pretend jamais etre operationnel.
 */
export function deriverEtatBarreSante(corps: unknown): EtatBarreSante {
  if (!corps || typeof corps !== "object") {
    return { ton: "rouge", libelle: "Indisponible", sitesInjoignables: null };
  }
  const objet = corps as { status?: unknown; sites?: unknown };
  const sites = objet.sites as { injoignables?: unknown } | null | undefined;
  const sitesInjoignables =
    sites && typeof sites === "object" && typeof sites.injoignables === "number" &&
    Number.isFinite(sites.injoignables)
      ? sites.injoignables
      : null;
  if (objet.status === "ok") {
    return { ton: "vert", libelle: "Opérationnel", sitesInjoignables };
  }
  if (objet.status === "degrade") {
    const suffixe =
      sitesInjoignables === null
        ? ""
        : sitesInjoignables === 1
          ? " · 1 site injoignable"
          : ` · ${sitesInjoignables} sites injoignables`;
    return { ton: "orange", libelle: `Dégradé${suffixe}`, sitesInjoignables };
  }
  return { ton: "rouge", libelle: "Indisponible", sitesInjoignables };
}
