import {
  CODE_PHRASE_SECURITE_INCORRECTE,
  estSessionNonFraiche,
} from "./admin-step-up-partage.ts";

/**
 * Decision de re-demande du code personnel dans l'editeur de code.
 *
 * L'ouverture de l'editeur demande le code une fois puis le garde en memoire
 * pour les ecritures de la session. Sans verification immediate, une boite
 * qui se ferme sans message laissait croire a un code accepte alors que le
 * refus n'apparaissait qu'a la premiere ecriture. Ces helpers bornent la
 * re-demande apres un refus explicite du serveur et nomment le succes, sans
 * jamais contenir le code lui-meme.
 */

/** Nombre maximal de saisies verifiees pendant une preparation d'ecriture. */
export const ESSAIS_VERIFICATION_CODE_MAX = 3;

/** Retour visible affiche dans l'editeur quand le code est confirme. */
export const MESSAGE_CODE_CONFIRME_EDITEUR =
  "Code personnel confirmé — vous pouvez enregistrer.";

/** Repli quand le serveur refuse sans livrer de message exploitable. */
export const MESSAGE_REFUS_VERIFICATION_DEFAUT =
  "Le code personnel a été refusé. Réessayez.";

/**
 * Vrai quand un nouvel essai reste possible apres un refus.
 *
 * `essai` compte la saisie qui vient d'etre refusee : le premier et le
 * deuxieme refus rouvrent la boite, le troisieme abandonne la preparation.
 * Le plafond lui-meme reste souverain cote serveur (verrouillage apres
 * echecs repetes), ce helper ne fait que borner la boucle du navigateur.
 */
export function doitRedemanderCodeApresRefus(
  essai: number,
  plafond: number = ESSAIS_VERIFICATION_CODE_MAX,
): boolean {
  return Number.isInteger(essai) && essai >= 1 && essai < plafond;
}

/**
 * Message affiche dans la boite au moment de la re-demande.
 *
 * Le texte du serveur est conserve tel quel (hors espaces de bord) ; sans
 * texte exploitable, un repli explicite vaut mieux qu'une boite muette.
 */
export function messageInitialApresRefus(messageServeur: string | null | undefined): string {
  const texte = typeof messageServeur === "string" ? messageServeur.trim() : "";
  return texte || MESSAGE_REFUS_VERIFICATION_DEFAUT;
}

/**
 * Vrai quand un echec d'ecriture est un refus du code personnel.
 *
 * La chaine existante repond 403 avec le code de refus partage ; sans code
 * dans la reponse, un 403 reste traite comme ce refus plutot que de retomber
 * dans la banniere generique. Le 403 explicite SESSION_NON_FRAICHE (session
 * ouverte depuis plus de dix minutes, refusee par les ecritures sensibles)
 * suit le meme chemin de banniere dediee : l'appelant y affiche alors la
 * reconnexion guidee au lieu du texte serveur. Tout autre statut ou code
 * garde le parcours d'erreur habituel.
 */
export function estRefusVerificationCodeEcriture(
  statut: number,
  code?: string | null,
): boolean {
  if (statut !== 403) return false;
  return !code || code === CODE_PHRASE_SECURITE_INCORRECTE || estSessionNonFraiche(statut, code);
}
