/** Codes de refus partagés entre les routes et le dialogue de confirmation. */
export const CODE_PHRASE_SECURITE_REQUISE = "PHRASE_SECURITE_REQUISE";
export const CODE_PHRASE_SECURITE_A_CONFIGURER = "PHRASE_SECURITE_A_CONFIGURER";
export const CODE_PHRASE_SECURITE_INCORRECTE = "PHRASE_SECURITE_INCORRECTE";
export const CODE_SESSION_NON_FRAICHE = "SESSION_NON_FRAICHE";

/**
 * Vrai quand une action sensible est refusee faute de session recente
 * (403 SESSION_NON_FRAICHE, session ouverte depuis plus de dix minutes).
 * La sortie n'est pas une correction du contenu envoye : c'est une
 * reconnexion, qui rouvre une session fraiche.
 */
export function estSessionNonFraiche(statut: number, code?: string | null): boolean {
  return statut === 403 && code === CODE_SESSION_NON_FRAICHE;
}
