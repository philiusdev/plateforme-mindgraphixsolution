/**
 * Relance d'une facture impayee : URL du relais console et messages rendus.
 *
 * Le relais (`POST /api/admin/agency/facturation/factures/[id]/relance`)
 * relaie vers `mgs-vps`, qui garde la permission, la session fraiche et le
 * code personnel. Le navigateur ne construit que l'URL de son origine : aucun
 * appel direct au service dans le panneau.
 *
 * Les messages suivent la reponse telle qu'elle arrive : le succes n'est
 * annonce que sur `ok: true`, avec les destinataires renvoyes par le
 * backend ; un refus affiche son motif (`error.message` cote service,
 * `error` en chaine apres le relais), jamais un succes de repli.
 */

/** URL du relais console pour la relance d'une facture, identifiant encode. */
export function construireUrlRelanceFacture(factureId: string): string {
  return `/api/admin/agency/facturation/factures/${encodeURIComponent(factureId)}/relance`;
}

/**
 * Message de succes, ou `null` quand la reponse ne dit pas `ok: true`.
 *
 * Sans destinataire exploitable, le succes reste annonce sans adresse : le
 * backend a repondu `ok`, mais inventer un destinataire serait un faux
 * succes de plus.
 */
export function messageRelanceEnvoyee(corps: unknown): string | null {
  if (!corps || typeof corps !== "object") return null;
  const reponse = corps as { ok?: unknown; destinataires?: unknown };
  if (reponse.ok !== true) return null;
  const destinataires = Array.isArray(reponse.destinataires)
    ? reponse.destinataires.filter(
        (adresse): adresse is string => typeof adresse === "string" && adresse.trim() !== "",
      )
    : [];
  return destinataires.length > 0
    ? `Relance envoyée à ${destinataires.join(", ")}.`
    : "Relance envoyée.";
}

/**
 * Motif d'un refus, tel que le backend ou le relais l'a renvoye.
 *
 * Deux formes coexistent : `{ error: { code, message } }` cote service et
 * `{ error: "message", code }` apres le relais `proxyAdmin`. Dans les deux
 * cas le message s'affiche tel quel ; sans motif lisible, le refus le dit
 * avec son statut plutot que de promettre un envoi.
 */
export function messageRefusRelance(corps: unknown, statut: number): string {
  if (corps && typeof corps === "object") {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object") {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return `La relance n’a pas été envoyée (code ${statut}).`;
}
