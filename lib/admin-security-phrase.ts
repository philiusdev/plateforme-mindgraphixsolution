import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const TAILLE_CLE = 64;
export const ADMIN_PROPRIETAIRE_EMAIL = "philippefaizsanon@gmail.com";

function derivee(phrase: string, sel: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(phrase, sel, TAILLE_CLE, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (erreur, cle) => {
      if (erreur) reject(erreur);
      else resolve(cle);
    });
  });
}

export function normaliserPhraseSecurite(phrase: string): string {
  return phrase.normalize("NFKC").trim();
}

export function phraseSecuriteValide(phrase: string): boolean {
  return /^[\x21-\x7e]{8}$/.test(phrase);
}

export async function hacherPhraseSecurite(phrase: string): Promise<{ salt: string; hash: string }> {
  const salt = randomBytes(16);
  const hash = await derivee(normaliserPhraseSecurite(phrase), salt);
  return { salt: salt.toString("base64url"), hash: hash.toString("base64url") };
}

export async function verifierPhraseSecurite(
  phrase: string,
  saltEncode: string,
  hashEncode: string,
): Promise<boolean> {
  if (
    !/^[A-Za-z0-9_-]{20,24}$/.test(saltEncode)
    || !/^[A-Za-z0-9_-]{80,90}$/.test(hashEncode)
  ) return false;

  const salt = Buffer.from(saltEncode, "base64url");
  const attendu = Buffer.from(hashEncode, "base64url");
  if (salt.length !== 16 || attendu.length !== TAILLE_CLE) return false;

  const fourni = await derivee(normaliserPhraseSecurite(phrase), salt);
  return timingSafeEqual(attendu, fourni);
}
