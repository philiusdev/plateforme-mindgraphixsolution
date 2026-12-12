import { urlHttpExterne } from "./http-url.ts";

/**
 * Enregistrement en un lot de l'editeur de code et bornes de l'assistant IA.
 *
 * L'enregistrement unitaire (un fichier, une branche dediee, une pull
 * request) reste le parcours d'origine. Le lot envoie tous les onglets
 * modifies dans le meme corps `files[]` du meme `PUT code/file` : le
 * service cree alors UNE branche et UNE pull request pour le lot entier.
 * Ce module ne fait que construire ce corps et relire sa reponse additive
 * (`{ pr_url, pr_number, branche, fichiers }`) ; il ne touche ni au
 * contenu affiche ni au code personnel, qui restent dans l'editeur.
 *
 * Les bornes ci-dessous sont celles du backend reel de l'assistant :
 * au plus 8 fichiers par proposition, instruction de 4000 caracteres.
 * L'interface les affiche telles quelles plutot que de promettre au-dela.
 */

/** Nombre maximal de fichiers dans une proposition de l'assistant IA. */
export const EDITS_IA_MAX = 8;

/** Longueur maximale de l'instruction envoyee a l'assistant IA. */
export const INSTRUCTION_IA_MAX = 4000;

export type OngletLotSource = {
  path: string;
  content: string;
  originalContent: string;
  sha: string | null;
  nouveau: boolean;
  secretsMasked: number;
};

export type FichierLot = {
  path: string;
  content: string;
  sha?: string;
};

export type CorpsLot = {
  files: FichierLot[];
  message: string;
};

export type ResultatLot = {
  pr_url: string;
  pr_number: number | null;
  branche: string | null;
  fichiers: string[];
};

/** Onglets dont le brouillon differe de la version lue (nouveau compris). */
export function ongletsModifiesLot(onglets: OngletLotSource[]): OngletLotSource[] {
  return onglets.filter((onglet) => onglet.nouveau || onglet.content !== onglet.originalContent);
}

/**
 * Chemins des onglets modifies qui contiennent des secrets masques.
 *
 * Un tel onglet ne peut partir dans un lot : l'enregistrer effacerait les
 * valeurs masquees. L'appelant refuse le lot entier et nomme ces fichiers,
 * comme l'enregistrement unitaire refuse le fichier ouvert.
 */
export function cheminsOngletsSensiblesModifies(onglets: OngletLotSource[]): string[] {
  return ongletsModifiesLot(onglets)
    .filter((onglet) => onglet.secretsMasked > 0)
    .map((onglet) => onglet.path);
}

/**
 * Corps `files[]` du lot : un entree par onglet modifie, `sha` seulement
 * quand l'empreinte lue est connue (un nouveau fichier n'en a pas). Retourne
 * `null` sans message, sans onglet modifie ou avec un onglet sensible
 * modifie — jamais un lot tronque en silence.
 */
export function construireCorpsEnregistrementLot(
  onglets: OngletLotSource[],
  message: string,
): CorpsLot | null {
  const propre = message.trim();
  if (!propre) return null;
  if (cheminsOngletsSensiblesModifies(onglets).length > 0) return null;
  const modifies = ongletsModifiesLot(onglets);
  if (modifies.length === 0) return null;
  return {
    files: modifies.map((onglet) => ({
      path: onglet.path,
      content: onglet.content,
      ...(onglet.sha ? { sha: onglet.sha } : {}),
    })),
    message: propre,
  };
}

/**
 * Texte de confirmation du lot, avant l'envoi.
 *
 * Seuls les chemins et le message du commit y figurent : ni le contenu ni
 * aucun secret ne sont affiches ni journalises.
 */
export function libelleConfirmationLot(chemins: string[], message: string): string {
  const liste = chemins.map((chemin) => `— ${chemin}`).join("\n");
  return (
    `Enregistrer les ${chemins.length} fichiers modifiés ensemble ?\n\n${liste}\n\n` +
    "Le service créera une branche dédiée et ouvrira une seule pull request vers la production. Rien n’est commité directement en production et rien n’est fusionné automatiquement.\n\n" +
    `Message de commit : ${message}`
  );
}

function cheminDeFichierRenvoye(valeur: unknown): string | null {
  if (typeof valeur === "string" && valeur) return valeur;
  if (valeur && typeof valeur === "object" && "path" in valeur) {
    const chemin = (valeur as { path?: unknown }).path;
    return typeof chemin === "string" && chemin ? chemin : null;
  }
  return null;
}

/**
 * Relit la reponse additive du lot (`{ pr_url, pr_number, branche, fichiers }`).
 *
 * Le lien de pull request doit etre une vraie URL HTTP, et le champ
 * `fichiers` (liste de chemins ou nombre, selon le service) doit confirmer
 * exactement les fichiers envoyes. Absent, il vaut la liste envoyee : le
 * champ est additif et son absence ne doit pas faire echouer un lot deja
 * cree. Tout le reste retourne `null` : l'appelant demande alors de
 * verifier le depot avant de continuer, sans marquer les brouillons comme
 * enregistres.
 */
export function analyserResultatLot(
  valeur: unknown,
  cheminsEnvoyes: string[],
): ResultatLot | null {
  if (!valeur || typeof valeur !== "object") return null;
  const reponse = valeur as Record<string, unknown>;
  const prUrl = typeof reponse.pr_url === "string" ? urlHttpExterne(reponse.pr_url) : null;
  if (!prUrl) return null;

  let fichiers: string[] = [...cheminsEnvoyes];
  if (Array.isArray(reponse.fichiers)) {
    const renvoyes = reponse.fichiers.map(cheminDeFichierRenvoye);
    if (renvoyes.some((chemin) => chemin === null)) return null;
    const liste = renvoyes as string[];
    const ensemble = new Set(liste);
    if (liste.length !== cheminsEnvoyes.length || cheminsEnvoyes.some((chemin) => !ensemble.has(chemin))) {
      return null;
    }
    fichiers = liste;
  } else if (typeof reponse.fichiers === "number") {
    if (!Number.isInteger(reponse.fichiers) || reponse.fichiers !== cheminsEnvoyes.length) return null;
  } else if (reponse.fichiers !== undefined) {
    return null;
  }

  return {
    pr_url: prUrl,
    pr_number:
      typeof reponse.pr_number === "number" && Number.isFinite(reponse.pr_number)
        ? Math.trunc(reponse.pr_number)
        : null,
    branche: typeof reponse.branche === "string" && reponse.branche ? reponse.branche : null,
    fichiers,
  };
}
