/**
 * Transmission d'un devis : nom de fichier du PDF, lien WhatsApp et message
 * de notification de l'envoi.
 *
 * Le PDF est genere par `mgs-vps` (`GET /v1/admin/agency/devis/:id/pdf`) et
 * relaie tel quel par la console : ici on ne reconstruit ni le document ni
 * son nom, on lit l'en-tete `Content-Disposition` renvoye par le backend.
 *
 * Le lien WhatsApp part des donnees deja lues par le tiroir du devis. Le DTO
 * de detail actuel ne rend ni demandeur ni telephone : le numero n'est lu
 * que s'il est present dans ces donnees (`requester_phone` de la demande liee
 * ou du detail), et sans numero le lien vaut `null` — jamais de `wa.me` sans
 * cible. Le PDF lui-meme se joint a la main dans la conversation : le lien
 * n'envoie aucun fichier.
 */

import { lienWhatsapp } from "../../lib/agency-shared-contract.ts";

/** Nom de fichier a proposer pour le PDF telecharge, lu dans la disposition du backend. */
export function nomFichierPdfDevis(disposition: string | null, numero: string): string {
  const correspondance = disposition?.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)/i);
  const lu = correspondance?.[1]?.trim().replace(/["\s]+$/, "").replace(/[\\/]/g, "-");
  if (lu) return lu;
  const numeroSur = numero.replace(/[^A-Za-z0-9._-]/g, "-") || "devis";
  return `devis-${numeroSur}.pdf`;
}

/**
 * Motif d'un refus du telechargement, tel que le backend ou le relais l'a
 * renvoye : enveloppe imbriquee du service (`error.message`) ou chaine apres
 * relais (`error`). Sans motif lisible, le refus le dit avec son statut.
 */
export function messageErreurPdf(corps: unknown, statut: number): string {
  if (corps && typeof corps === "object") {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object") {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return `Le PDF du devis n’a pas pu être téléchargé (code ${statut}).`;
}

/**
 * Message de notification apres l'envoi du devis, construit depuis les deux
 * champs additifs de la reponse du backend (`notification_email_envoye` et
 * `notification_destinataire`) : le succes ne s'annonce qu'avec l'adresse
 * lue, et un envoi sans notification le dit au lieu de promettre un courriel
 * jamais parti. Sans ces champs (backend ancien), `null` : le tiroir garde
 * son comportement actuel plutot que d'inventer un etat de notification.
 */
export function messageNotificationEnvoiDevis(
  corps: unknown,
): { ton: "vert" | "orange"; texte: string } | null {
  if (!corps || typeof corps !== "object") return null;
  const reponse = corps as { notification_email_envoye?: unknown; notification_destinataire?: unknown };
  if (typeof reponse.notification_email_envoye !== "boolean") return null;
  const destinataire =
    typeof reponse.notification_destinataire === "string" && reponse.notification_destinataire.trim()
      ? reponse.notification_destinataire.trim()
      : null;
  if (reponse.notification_email_envoye) {
    return {
      ton: "vert",
      texte: destinataire
        ? `Devis envoyé : le client a été notifié à ${destinataire}.`
        : "Devis envoyé : le client a été notifié par e-mail.",
    };
  }
  return {
    ton: "orange",
    texte: destinataire
      ? `Devis envoyé, mais le client n’a pas été notifié par e-mail à ${destinataire}.`
      : "Devis envoyé, mais le client n’a pas été notifié par e-mail (aucune adresse).",
  };
}

/**
 * Lien `wa.me` vers le demandeur, avec le message sobre du devis pre-rempli.
 *
 * `montantTexte` est deja formate par l'appelant (le formateur du tiroir) :
 * ce helper ne recalcule aucun montant. Sans numero exploitable, `null` :
 * l'appelant desactive le bouton avec son motif plutot que de viser un chat
 * qui n'existe pas. Aucun saut de ligne ne survit dans le message.
 */
export function construireLienWhatsAppDevis(entree: {
  telephone?: string | null;
  nom?: string | null;
  numero: string;
  montantTexte?: string | null;
}): string | null {
  const propre = (valeur: string | null | undefined) =>
    (valeur ?? "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  const nom = propre(entree.nom);
  const numero = propre(entree.numero);
  const montantTexte = propre(entree.montantTexte);
  const salutation = nom ? `Bonjour ${nom},` : "Bonjour,";
  const montantClause = montantTexte ? ` d’un montant de ${montantTexte}` : "";
  const message = `${salutation} votre devis ${numero}${montantClause} est prêt.`;
  return lienWhatsapp(entree.telephone, message);
}
