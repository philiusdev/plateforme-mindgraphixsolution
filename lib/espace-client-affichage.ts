/**
 * Regles pures de l'espace client de la console : lecture de `/v1/me`,
 * aiguillage administrateur/membre, libelles et liens surs.
 *
 * Ce module ne fait aucun appel reseau et n'importe ni React ni Next : la
 * page racine (serveur), le relais `/api/espace-client/*` et l'ecran client
 * lisent la meme definition. Une seconde copie de ces regles divergerait au
 * premier changement du contrat mgs.
 *
 * Deux faits du contrat actuel sont assumes ici, tels qu'ils sont lus dans
 * `mgs-vps` :
 *
 *  - `GET /v1/me` renvoie `utilisateur` ({ id, email, nom, emailVerifie,
 *    image }), `profil` ({ prenom, nom, telephone } ou null), `memberships`
 *    ([{ tenantId, slug, nom, role }]) et `administrateurPlateforme`
 *    (role plateforme valide ET second facteur active). Aucun champ TOTP
 *    n'est expose aujourd'hui : `totpActif` reste donc `null` (« non
 *    indique ») tant que l'API ne le porte pas, et plusieurs noms sont lus
 *    pour le jour ou elle le portera (`totpActive`, `totp_active`,
 *    `twoFactorEnabled`, `two_factor_enabled`, a la racine ou sur
 *    l'utilisateur). Meme prudence pour un eventuel `rolePlateforme`
 *    explicite, lu s'il apparait sans jamais etre suppose.
 *  - Un administrateur plateforme sans second facteur actif n'est pas
 *    distingue d'un membre par `administrateurPlateforme` (faux dans les
 *    deux cas). L'aiguillage le traite donc comme membre tant qu'aucun
 *    champ de role explicite n'est lu : l'enrolement du premier second
 *    facteur reste le flux admin historique de `/connexion/termine`, qui
 *    classe la session par `/v1/admin/session` des que l'aiguillage dit
 *    « plateforme ».
 */

export type AppartenanceMembre = {
  tenantId: string;
  slug: string;
  nom: string;
  role: string;
};

export type MeMgs = {
  utilisateur: {
    id: string;
    email: string;
    nom: string;
    emailVerifie: boolean;
    image: string | null;
  };
  profil: { prenom: string | null; nom: string | null; telephone: string | null } | null;
  memberships: AppartenanceMembre[];
  administrateurPlateforme: boolean;
  /** Role plateforme explicite s'il est un jour expose, sinon `null`. */
  rolePlateforme: string | null;
  /** Second facteur actif s'il est expose, sinon `null` (non indique). */
  totpActif: boolean | null;
};

function objetValide(valeur: unknown): valeur is Record<string, unknown> {
  return Boolean(valeur) && typeof valeur === "object" && !Array.isArray(valeur);
}

function texteNonVide(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : null;
}

function booleenOuNull(valeur: unknown): boolean | null {
  return typeof valeur === "boolean" ? valeur : null;
}

/** Premier booleen present parmi les noms connus, `null` si aucun n'existe. */
function totpDepuis(sources: Array<Record<string, unknown>>): boolean | null {
  for (const source of sources) {
    for (const cle of ["totpActive", "totp_active", "twoFactorEnabled", "two_factor_enabled"]) {
      const valeur = booleenOuNull(source[cle]);
      if (valeur !== null) return valeur;
    }
    for (const cle of ["totp_actif", "secondFacteurActif"]) {
      const valeur = booleenOuNull(source[cle]);
      if (valeur !== null) return valeur;
    }
  }
  return null;
}

/** Role plateforme explicite s'il est expose, sinon `null`. */
function rolePlateformeDepuis(sources: Array<Record<string, unknown>>): string | null {
  for (const source of sources) {
    for (const cle of ["rolePlateforme", "role_plateforme"]) {
      const valeur = texteNonVide(source[cle]);
      if (valeur) return valeur;
    }
  }
  return null;
}

/**
 * Relit un corps `GET /v1/me` sans rien inventer : un corps sans
 * utilisateur exploitable vaut `null` (aucune session membre ne peut etre
 * affirmee), une appartenance illisible est ignoree plutot que devinee.
 */
export function analyserMe(corps: unknown): MeMgs | null {
  if (!objetValide(corps) || !objetValide(corps.utilisateur)) return null;
  const utilisateur = corps.utilisateur;
  const id = texteNonVide(utilisateur.id);
  const email = texteNonVide(utilisateur.email);
  if (!id || !email) return null;

  const memberships: AppartenanceMembre[] = [];
  if (Array.isArray(corps.memberships)) {
    for (const ligne of corps.memberships) {
      if (!objetValide(ligne)) continue;
      const tenantId = texteNonVide(ligne.tenantId);
      const role = texteNonVide(ligne.role);
      if (!tenantId || !role) continue;
      memberships.push({
        tenantId,
        slug: typeof ligne.slug === "string" ? ligne.slug : "",
        nom: typeof ligne.nom === "string" ? ligne.nom : "",
        role,
      });
    }
  }

  const profil =
    objetValide(corps.profil)
      ? {
          prenom: texteNonVide(corps.profil.prenom),
          nom: texteNonVide(corps.profil.nom),
          telephone: texteNonVide(corps.profil.telephone),
        }
      : null;

  return {
    utilisateur: {
      id,
      email,
      nom: typeof utilisateur.nom === "string" ? utilisateur.nom : "",
      emailVerifie: booleenOuNull(utilisateur.emailVerifie) ?? booleenOuNull(utilisateur.email_verifie) ?? false,
      image: texteNonVide(utilisateur.image),
    },
    profil,
    memberships,
    administrateurPlateforme: booleenOuNull(corps.administrateurPlateforme) === true,
    rolePlateforme: rolePlateformeDepuis([corps, utilisateur]),
    totpActif: totpDepuis([corps, utilisateur]),
  };
}

/**
 * Aiguillage de la console apres lecture de `/v1/me`.
 *
 * « plateforme » ne dit pas que la session est prouvee administratrice : il
 * dit seulement qu'elle doit passer par la classification historique
 * (`/v1/admin/session` + preuve d'activite), qui reste la seule porte du
 * tableau de bord. « membre » n'appelle jamais cette classification : sur
 * le contrat actuel, `/v1/admin/session` supprime la session d'un compte
 * hors registre, donc la confronter a chaque visite d'un membre detruirait
 * sa session au lieu de la refuser.
 */
export function aiguillageDepuisMe(me: MeMgs | null): "plateforme" | "membre" | "anonyme" {
  if (!me) return "anonyme";
  if (me.rolePlateforme || me.administrateurPlateforme) return "plateforme";
  return "membre";
}

function sansAccents(valeur: string): string {
  return valeur
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

const ROLES_PROPRIETAIRE = new Set(["owner", "proprietaire", "proprio"]);
const ROLES_ADMINISTRATEUR = new Set(["admin", "administrateur", "administrator"]);

/** Vrai seulement pour un role proprietaire ou administrateur reconnu. */
export function rolePeutAdministrer(roleBrut: unknown): boolean {
  const cle = sansAccents(typeof roleBrut === "string" ? roleBrut : "");
  return ROLES_PROPRIETAIRE.has(cle) || ROLES_ADMINISTRATEUR.has(cle);
}

/** Libelle clair du role d'espace : un role inconnu se lit « Membre ». */
export function libelleRoleEspace(roleBrut: unknown): string {
  const cle = sansAccents(typeof roleBrut === "string" ? roleBrut : "");
  if (ROLES_PROPRIETAIRE.has(cle)) return "Propriétaire";
  if (ROLES_ADMINISTRATEUR.has(cle)) return "Administrateur";
  return "Membre";
}

/**
 * Lien cliquable d'un site : une vraie adresse HTTPS, hors `.invalid`.
 * Tout le reste (vide, HTTP, relatif, `javascript:`, identifiants dans
 * l'adresse) devient `null` : l'ecran affiche alors du texte, jamais un
 * lien fabrique.
 */
export function lienHttpsSite(valeur: unknown): string | null {
  if (typeof valeur !== "string" || !valeur.trim()) return null;
  try {
    const url = new URL(valeur.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (!url.hostname.includes(".") || url.hostname.endsWith(".invalid")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Adresse d'administration d'un site, depuis son lien HTTPS deja valide. */
export function lienAdministrationSite(urlHttps: string | null): string | null {
  if (!urlHttps) return null;
  return `${urlHttps.replace(/\/+$/, "")}/admin`;
}

const LIBELLES_STATUT_DEMANDE: Record<string, string> = {
  annulee: "Annulée",
  cancelled: "Annulée",
  closed: "Terminée",
  cloturee: "Terminée",
  done: "Terminée",
  en_attente: "En attente de devis",
  en_attente_client: "En attente de votre réponse",
  en_cours: "En cours de traitement",
  in_progress: "En cours de traitement",
  livree: "Livrée",
  new: "En attente de devis",
  nouvelle: "En attente de devis",
  pending: "En attente de devis",
  processing: "En cours de traitement",
  refusee: "Refusée",
  termine: "Terminée",
  terminee: "Terminée",
};

/**
 * Libelle d'un statut de demande, point de vue client du contrat partage.
 * Un code inconnu se lit « Demande en traitement », jamais le code brut.
 */
export function libelleStatutDemande(statutBrut: unknown): string {
  const cle = typeof statutBrut === "string" ? statutBrut.trim().toLowerCase() : "";
  return LIBELLES_STATUT_DEMANDE[cle] ?? "Demande en traitement";
}

const LIBELLES_STATUT_TICKET: Record<string, string> = {
  clos: "Résolu",
  en_cours: "En cours de traitement",
  ferme: "Résolu",
  ouvert: "Ouvert",
  resolu: "Résolu",
};

/** Libelle d'un statut de ticket : vocabulaire propre aux tickets. */
export function libelleStatutTicket(statutBrut: unknown): string {
  const cle = typeof statutBrut === "string" ? statutBrut.trim().toLowerCase() : "";
  return LIBELLES_STATUT_TICKET[cle] ?? "Demande en traitement";
}

const LIBELLES_STATUT_SITE: Record<string, string> = {
  actif: "En ligne",
  archive: "Archivé",
  active: "En ligne",
  brouillon: "Brouillon",
  draft: "Brouillon",
  en_ligne: "En ligne",
  inactive: "Hors ligne",
  maintenance: "En maintenance",
  offline: "Hors ligne",
  online: "En ligne",
  publie: "En ligne",
  suspendu: "Suspendue",
  suspended: "Suspendue",
};

/** Libelle du statut d'un site, ou `null` quand le code est inconnu. */
export function libelleStatutSite(statutBrut: unknown): string | null {
  const cle = typeof statutBrut === "string" ? statutBrut.trim().toLowerCase() : "";
  return LIBELLES_STATUT_SITE[cle] ?? null;
}

const LIBELLES_STATUT_ACHAT: Record<string, string> = {
  annulee: "Annulée",
  cancelled: "Annulée",
  awaiting_payment: "Paiement en attente",
  brouillon: "Brouillon",
  confirmee: "Confirmée",
  confirmed: "Confirmée",
  delivered: "Livrée",
  done: "Terminée",
  draft: "Brouillon",
  en_attente: "En attente",
  en_preparation: "En préparation",
  en_transit: "En transit",
  expediee: "Expédiée",
  in_transit: "En transit",
  livree: "Livrée",
  paiement_en_attente: "Paiement en attente",
  paiement_verifie: "Paiement vérifié",
  pending: "En attente",
  prete_au_retrait: "Prête au retrait",
  preparing: "En préparation",
  preuve_a_verifier: "Preuve à vérifier",
  processing: "En préparation",
  ready_for_pickup: "Prête au retrait",
  received: "Réception confirmée",
  reception_confirmee: "Réception confirmée",
  refusee: "Refusée",
  rejected: "Refusée",
  shipped: "Expédiée",
  terminee: "Terminée",
  verified: "Paiement vérifié",
};

/**
 * Libelle d'un statut d'achat du journal. Contrairement aux demandes, un
 * statut inconnu retombe sur le libelle de repli de la vitrine :
 * le code brut ne s'affiche jamais tel quel.
 */
export function libelleStatutAchat(statutBrut: unknown): string {
  const cle = typeof statutBrut === "string" ? statutBrut.trim().toLowerCase() : "";
  return LIBELLES_STATUT_ACHAT[cle] ?? "Statut mis à jour";
}

/** Valeurs canoniques du journal (`achats.statut`) proposables en filtre. */
export const VALEURS_STATUT_ACHAT = [
  "brouillon",
  "en_attente",
  "paiement_en_attente",
  "preuve_a_verifier",
  "paiement_verifie",
  "confirmee",
  "en_preparation",
  "prete_au_retrait",
  "expediee",
  "en_transit",
  "livree",
  "reception_confirmee",
  "terminee",
  "annulee",
  "refusee",
] as const;

/**
 * Montant d'achat formate comme sur l'espace vitrine : le journal porte
 * des montants en unite de devise (pas en centimes), XOF se lit « FCFA »,
 * zero decimale. Un montant illisible devient « — », jamais un zero invente.
 */
export function formaterMontantAchat(montant: unknown, devise?: unknown): string {
  const valeur = typeof montant === "number" && Number.isFinite(montant) ? montant : null;
  if (valeur === null) return "—";
  const unite =
    typeof devise === "string" && devise.trim() && devise.trim() !== "XOF"
      ? devise.trim()
      : "FCFA";
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(valeur)} ${unite}`;
}

/** Date formatee pour le compte connecte, ou la valeur brute si illisible. */
export function formaterDateEspace(valeur: unknown): string {
  if (typeof valeur !== "string" || !valeur) return "—";
  const date = new Date(valeur);
  if (!Number.isFinite(date.getTime())) return valeur;
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium",
      timeZone: "Africa/Ouagadougou",
    }).format(date);
  } catch {
    return valeur;
  }
}

/** Borne de reponse d'une demande, alignee sur le refus reel de l'API. */
export const MESSAGE_DEMANDE_MAX = 2000;

const AUTEURS_AGENCE = new Set([
  "admin",
  "agent",
  "agence",
  "equipe",
  "mindgraphix",
  "support",
  "systeme",
]);

/**
 * Le cote d'un message du fil. Le contrat ne documente que `auteur` :
 * tout auteur qui se presente comme l'agence (ou un de ses agents) est
 * une reponse de l'equipe ; dans un fil entre la personne connectee et
 * l'equipe, tout le reste est son propre message.
 */
export function coteMessage(auteurBrut: unknown): "client" | "agence" {
  const cle = sansAccents(typeof auteurBrut === "string" ? auteurBrut : "");
  if (AUTEURS_AGENCE.has(cle)) return "agence";
  if (/agence|mindgraphix/.test(cle)) return "agence";
  return "client";
}

/**
 * Le nom affiche au-dessus d'un message : « Vous » pour la personne
 * connectee, « L'agence » pour un code interne de l'equipe, l'auteur
 * libre sinon — un code brut connu ne s'affiche jamais tel quel.
 */
export function libelleAuteurMessage(auteurBrut: unknown, cote: "client" | "agence"): string {
  if (cote === "client") return "Vous";
  const auteur = typeof auteurBrut === "string" ? auteurBrut.trim() : "";
  const cle = sansAccents(auteur);
  if (!auteur || AUTEURS_AGENCE.has(cle)) return "L’agence";
  return auteur;
}
