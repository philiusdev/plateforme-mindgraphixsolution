/**
 * Regles pures de classification d'une session apres lecture de `/v1/me` :
 * administrateur plateforme, membre ou anonyme, et adresse de l'espace
 * client de la vitrine.
 *
 * Ce module ne fait aucun appel reseau et n'importe ni React ni Next : la
 * racine de la console (serveur), l'echange de connexion
 * (`/api/connexion/session`) et la page `/connexion/termine` lisent la meme
 * definition. Une seconde copie de ces regles divergerait au premier
 * changement du contrat mgs.
 *
 * L'espace client se vit uniquement sur la vitrine : la console ne
 * l'affiche plus, elle redirige les membres valides vers
 * `URL_ESPACE_CLIENT_VITRINE`.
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

import type { LectureMe } from "./mgs-api/me.ts";

/** Adresse publique de l'espace client, uniquement sur la vitrine. */
export const URL_ESPACE_CLIENT_VITRINE = "https://mindgraphix.com/espace-client";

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
 * sa session au lieu de la refuser — la racine le redirige alors vers
 * l'espace client de la vitrine.
 */
export function aiguillageDepuisMe(me: MeMgs | null): "plateforme" | "membre" | "anonyme" {
  if (!me) return "anonyme";
  if (me.rolePlateforme || me.administrateurPlateforme) return "plateforme";
  return "membre";
}

/**
 * Vrai seulement pour le refus `403 DOUBLE_AUTHENTIFICATION_REQUISE` de
 * `/v1/me`.
 *
 * Ce refus peut etre lu comme un signal « plateforme » fiable :
 * `exigerSession` de `mgs-vps` ne le produit que pour un compte present au
 * registre plateforme, avec second facteur actif, dont la session vient
 * d'etre ouverte par le lien et n'a pas encore la marque TOTP. Un membre ou
 * un compte hors registre ne peut pas le produire.
 *
 * Il ne contourne rien : il ne donne aucun acces. Il remplace seulement
 * l'aiguillage, pour que `/connexion/termine` appelle ensuite la
 * classification historique (`/api/admin/session`, registre + challenge ou
 * enrolement TOTP, suppression hors registre inchangees cote mgs), qui reste
 * la seule porte du tableau de bord.
 */
export function refusSecondFacteurMe(lecture: LectureMe): boolean {
  return (
    !lecture.ok && lecture.status === 403 && lecture.code === "DOUBLE_AUTHENTIFICATION_REQUISE"
  );
}
