/** Repere le refus de Supabase Auth lie a la fenetre `smtp_max_frequency`
 *  (60 secondes par adresse). Ce n'est pas un echec d'envoi : le client doit
 *  patienter, pas croire que le message a echoue. Retourne le texte a afficher,
 *  ou null quand l'erreur ne releve pas de cette limite. */
export const MESSAGE_ATTENTE_ENVOI = "Trop de demandes. Réessayez dans une minute.";

export function attenteEnvoi(error: { message: string; code?: string | number }): string | null {
  const codeFrequent = String(error.code ?? "") === "over_email_send_rate_limit";
  if (!codeFrequent && !/can only request this after \d+ seconds?/i.test(error.message)) {
    return null;
  }
  const secondes = /(\d+) seconds?/i.exec(error.message)?.[1];
  const unite = secondes === "1" ? "seconde" : "secondes";
  return secondes ? `Trop de demandes. Réessayez dans ${secondes} ${unite}.` : MESSAGE_ATTENTE_ENVOI;
}