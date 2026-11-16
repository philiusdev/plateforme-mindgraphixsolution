/**
 * Preuves de paiement : validation des fichiers deposes (A : preuve envoyee
 * par le client pour le paiement manuel ; B : reglement en personne a
 * l'agence).
 *
 * Un fichier n'est jamais fait confiance sur la foi de son extension : les
 * octets signatures (magic bytes) decodent son type reel. Un PDF fausse en
 * `.jpg` ou une image avec une extension exotique sont refuses.
 *
 * 5 Mo maximum. Le depot se fait via `POST /api/v1/billing/paiement-preuve`
 * (cote client, cle x-site-key) et les routes admin de reglement (comptoir).
 */

import { createHash } from "node:crypto";

export const TAILLE_PREUVE_MAX_OCTETS = 5 * 1024 * 1024; // 5 Mo
export const MIMES_PREUVE = ["image/jpeg", "image/png", "application/pdf"] as const;
export type MimePreuve = (typeof MIMES_PREUVE)[number];

export type FichierValide = {
  octets: Buffer;
  mime: MimePreuve;
  hash: string; // sha256 hex de l'integralite du fichier
  extension: string;
};

/** Detecte le type reel par les octets signatures (ne fait jamais confiance au nom). */
export function detecterMimeParMagicBytes(octets: Buffer): MimePreuve | null {
  // JPEG : FF D8 FF
  if (octets.length >= 3 && octets[0] === 0xff && octets[1] === 0xd8 && octets[2] === 0xff) return "image/jpeg";
  // PNG : 89 50 4E 47 0D 0A 1A 0A
  if (
    octets.length >= 8
    && octets[0] === 0x89 && octets[1] === 0x50 && octets[2] === 0x4e && octets[3] === 0x47
    && octets[4] === 0x0d && octets[5] === 0x0a && octets[6] === 0x1a && octets[7] === 0x0a
  ) return "image/png";
  // PDF : 25 50 44 46 (%PDF-)
  if (octets.length >= 4 && octets[0] === 0x25 && octets[1] === 0x50 && octets[2] === 0x44 && octets[3] === 0x46) return "application/pdf";
  return null;
}

/**
 * Decode le corps encodé en base64url ou base64 standard et vérifie :
 * taille (≤ 5 Mo), format declaré (jamais ecoutee sauf magic bytes),
 * et retourne le fichier prêt a l'enregistrement.
 */
export function decoderPreuve(donnees: unknown): { ok: true; fichier: FichierValide } | { ok: false; erreur: string } {
  if (typeof donnees !== "string" || donnees.length === 0) {
    return { ok: false, erreur: "Aucune donnée de fichier n’a été transmise." };
  }
  if (donnees.length > Math.ceil(TAILLE_PREUVE_MAX_OCTETS * 1.4)) {
    return { ok: false, erreur: "Le fichier dépasse 5 Mo." };
  }
  const brut = Buffer.from(donnees, "base64");
  if (brut.length === 0 || brut.length > TAILLE_PREUVE_MAX_OCTETS) {
    return { ok: false, erreur: "Le fichier est vide ou dépasse 5 Mo." };
  }
  const mime = detecterMimeParMagicBytes(brut);
  if (!mime) {
    return { ok: false, erreur: "Fichier refusé : seuls sont acceptés les JPEG, PNG et PDF (vérifiés au contenu, pas au nom)." };
  }
  const hash = createHash("sha256").update(brut).digest("hex");
  const extension = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "pdf";
  return {
    ok: true,
    fichier: { octets: brut, mime, hash, extension },
  };
}
