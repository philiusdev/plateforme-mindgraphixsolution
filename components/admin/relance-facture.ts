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
 * Message de succes detaille pour une relance devis ou facture de prestation.
 *
 * Le backend renvoie `ok`, `destinataires` et `envoyee_le` : le message rend
 * le nombre de destinataires et la date d'envoi tels qu'ils arrivent, sans
 * inventer d'adresse. Sans `ok: true`, aucun succes n'est annonce et
 * `messageRefusRelance` prend le motif du refus.
 */
export function messageRelanceDetaillee(corps: unknown): string | null {
  if (!corps || typeof corps !== "object") return null;
  const reponse = corps as { ok?: unknown; destinataires?: unknown; envoyee_le?: unknown };
  if (reponse.ok !== true) return null;
  const nombre =
    typeof reponse.destinataires === "number" && Number.isInteger(reponse.destinataires) && reponse.destinataires >= 0
      ? reponse.destinataires
      : Array.isArray(reponse.destinataires)
        ? reponse.destinataires.filter(
            (adresse): adresse is string => typeof adresse === "string" && adresse.trim() !== "",
          ).length
        : null;
  let dateTexte: string | null = null;
  if (typeof reponse.envoyee_le === "string" && reponse.envoyee_le.trim()) {
    const date = new Date(reponse.envoyee_le);
    if (!Number.isNaN(date.getTime())) {
      dateTexte = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
    }
  }
  const destinatairesTexte =
    nombre === null ? null : `à ${nombre} destinataire${nombre > 1 ? "s" : ""}`;
  if (destinatairesTexte && dateTexte) return `Relance envoyée ${destinatairesTexte} le ${dateTexte}.`;
  if (destinatairesTexte) return `Relance envoyée ${destinatairesTexte}.`;
  if (dateTexte) return `Relance envoyée le ${dateTexte}.`;
  return "Relance envoyée.";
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
