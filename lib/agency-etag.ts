import { createHash } from "node:crypto";

/**
 * Calcule un ETag sur la representation complete de l'agence.
 *
 * Une empreinte reduite a quelques compteurs laissait le portail reutiliser
 * une reponse 304 apres la modification d'une offre ou d'une demande ancienne.
 */
export function calculerEtagAgence(representation: string): string {
  return createHash("sha256").update(representation).digest("base64url");
}
