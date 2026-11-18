import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Double authentification TOTP des administrateurs de la plateforme.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CE MODULE FAIT, ET RIEN D'AUTRE
 * ---------------------------------------------------------------------------
 *   1. Genere le secret d'enrolement : 20 octets aleatoires, encodes Base32
 *      (RFC 4648), jamais derive d'une donnee de la plateforme.
 *   2. Construit l'URL `otpauth://` que Google Authenticator, Authy et les
 *      applications compatibles savent lire (RFC 6238, SHA-1, 6 chiffres,
 *      periode de 30 secondes).
 *   3. Verifie un code soumis, a l'enrolement comme a la connexion, en
 *      comparant en temps constant sur une fenetre de +/- 1 periode.
 *   4. Chiffre et dechiffre le secret en AES-256-GCM avec la cle serveur
 *      `MGS_COMPTES_FOURNISSEURS_CLE` (la meme que les comptes fournisseurs).
 *
 * Ce module ne parle jamais a la base : la route `app/api/admin/securite/totp`
 * decide qui lit, qui ecrit et quoi journaliser. Le secret n'est jamais
 * renvoye au navigateur apres l'enrolement ; cote serveur, il n'est relu que
 * pour verifier un code.
 *
 * ---------------------------------------------------------------------------
 * FORMAT DE STOCKAGE (imposé par la migration 202611090001)
 * ---------------------------------------------------------------------------
 * La table `admin_authenticators` exige des colonnes hexadecimales :
 *   - `secret_ciphertext` : `^[0-9a-f]+$`
 *   - `secret_iv`         : `^[0-9a-f]{24}$` (12 octets)
 *   - `secret_tag`        : `^[0-9a-f]{32}$` (16 octets)
 *
 * C'est le meme algorithme et la meme cle que `lib/comptes-fournisseurs.ts`
 * (AES-256-GCM, IV aleatoire de 12 octets), mais serialise en hexadecimal au
 * lieu du format `v1:iv:tag:corps` en base64url : la contrainte `CHECK` de la
 * migration l'impose. Sans la cle, aucun chiffrement ni dechiffrement n'est
 * possible et la console doit le dire — jamais faire semblant d'activer la 2FA.
 *
 * ---------------------------------------------------------------------------
 * ENROLEMENT A USAGE UNIQUE
 * ---------------------------------------------------------------------------
 * L'enrolement ne persiste rien : le secret genere n'existe qu'en memoire, le
 * temps que le navigateur affiche l'URL et que l'administrateur saisisse un
 * code. La route ne stocke le secret, chiffre, qu'apres une verification
 * reussie. Verifier un code n'ouvre donc pas la voie a une double activation :
 * un second enrolement repart d'un secret frais, et un compte dont la 2FA est
 * deja activee refuse tout nouvel enrolement.
 *
 * Aucune fonction de ce module n'ecrit de journal ni ne consulte l'environnement
 * pour autre chose que la cle de chiffrement : pas de secret en clair dans les
 * journaux, pas de code dans les traces.
 */

export const ISSUER_TOTP = "MindGraphixSolution";
export const ALGORITHME_TOTP = "SHA1";
export const CHIFFRES_TOTP = 6;
export const PERIODE_TOTP_SECONDES = 30;

const LONGUEUR_SECRET_OCTETS = 20;
const TAILLE_CLE = 32;
const ALPHABET_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const INDEX_BASE32 = new Map([...ALPHABET_BASE32].map((caractere, index) => [caractere, index]));

/** Encodage Base32 (RFC 4648), sans rembourrage. */
export function encoderBase32(octets: Uint8Array): string {
  let bits = 0;
  let valeur = 0;
  let resultat = "";
  for (const octet of octets) {
    valeur = (valeur << 8) | octet;
    bits += 8;
    while (bits >= 5) {
      resultat += ALPHABET_BASE32[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    resultat += ALPHABET_BASE32[(valeur << (5 - bits)) & 31];
  }
  return resultat;
}

/** `null` si la chaı̂ne n'est pas un Base32 structurellement valide. */
export function decoderBase32(chaine: string): Buffer | null {
  const propre = chaine.toUpperCase().replace(/[\s=]+/g, "");
  if (propre.length === 0 || !/^[A-Z2-7]+$/.test(propre)) return null;
  let bits = 0;
  let valeur = 0;
  const octets: number[] = [];
  for (const caractere of propre) {
    const index = INDEX_BASE32.get(caractere) ?? -1;
    valeur = (valeur << 5) | index;
    bits += 5;
    if (bits >= 8) {
      octets.push((valeur >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (octets.length === 0) return null;
  return Buffer.from(octets);
}

/**
 * Normalise un secret fourni (espaces, casse, rembourrage toleres).
 * Renvoie `null` si le resultat n'est pas un Base32 credible.
 */
export function normaliserSecretTotp(secret: unknown): string | null {
  if (typeof secret !== "string") return null;
  const propre = secret.toUpperCase().replace(/[\s=]+/g, "");
  if (!/^[A-Z2-7]{16,128}$/.test(propre)) return null;
  const octets = decoderBase32(propre);
  if (!octets || octets.length < 10) return null;
  return propre;
}

/** Secret d'enrolement : 20 octets aleatoires en Base32 (32 caracteres). */
export function genererSecretTotp(): string {
  return encoderBase32(randomBytes(LONGUEUR_SECRET_OCTETS));
}

/**
 * URL `otpauth://totp` pour l'enrolement.
 *
 * Le libelle `ISSUER:COMPTE` est percent-encode caractere par caractere ; les
 * parametres reprennent exactement les valeurs que les applications
 * d'authentification attendent (SHA1, 6 chiffres, 30 s).
 */
export function construireUrlOtpauth(options: {
  secret: string;
  email: string;
  issuer?: string;
}): string {
  const issuer = options.issuer?.trim() || ISSUER_TOTP;
  const compte = options.email.trim().toLowerCase();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(compte)}`;
  const parametres = [
    `secret=${encodeURIComponent(options.secret)}`,
    `issuer=${encodeURIComponent(issuer)}`,
    `algorithm=${ALGORITHME_TOTP}`,
    `digits=${CHIFFRES_TOTP}`,
    `period=${PERIODE_TOTP_SECONDES}`,
  ].join("&");
  return `otpauth://totp/${label}?${parametres}`;
}

function codePourCompteur(secret: Buffer, compteur: number): string | null {
  if (!Number.isSafeInteger(compteur) || compteur < 0) return null;
  const tampon = Buffer.alloc(8);
  tampon.writeBigUInt64BE(BigInt(compteur));
  const empreinte = createHmac("sha1", secret).update(tampon).digest();
  const decalage = empreinte[empreinte.length - 1] & 0x0f;
  const binaire =
    ((empreinte[decalage] & 0x7f) << 24)
    | (empreinte[decalage + 1] << 16)
    | (empreinte[decalage + 2] << 8)
    | empreinte[decalage + 3];
  return (binaire % 1_000_000).toString().padStart(CHIFFRES_TOTP, "0");
}

/** Code a 6 chiffres pour l'instant donne (millisecondes depuis l'epoch). */
export function codeTotp(secret: string, maintenant: number): string | null {
  const octets = decoderBase32(secret);
  if (!octets) return null;
  const compteur = Math.floor(maintenant / 1000 / PERIODE_TOTP_SECONDES);
  if (compteur < 0) return null;
  return codePourCompteur(octets, compteur);
}

/**
 * Verifie un code soumis, en temps constant.
 *
 * Options :
 *   - `maintenant` : millisecondes depuis l'epoch (testabilite) ;
 *   - `fenetre`    : periodes de 30 s acceptees avant et apres l'instant
 *                    courant (defaut 1, soit +/- 30 s de derive d'horloge).
 *
 * Un code mal forme est rejete avant tout calcul. Le secret n'est jamais
 * journalise, ni renvoye.
 */
export function verifierCodeTotp(
  secret: string,
  code: string,
  options: { maintenant?: number; fenetre?: number } = {},
): boolean {
  const soumis = typeof code === "string" ? code.trim() : "";
  if (!/^\d{6}$/.test(soumis)) return false;
  const normalise = normaliserSecretTotp(secret);
  if (!normalise) return false;
  const octets = decoderBase32(normalise);
  if (!octets) return false;

  const maintenant = options.maintenant ?? Date.now();
  if (!Number.isFinite(maintenant)) return false;
  const fenetre = options.fenetre ?? 1;
  const compteur = Math.floor(maintenant / 1000 / PERIODE_TOTP_SECONDES);
  const attendu = Buffer.from(soumis, "utf8");

  for (let decalage = -fenetre; decalage <= fenetre; decalage += 1) {
    const code = codePourCompteur(octets, compteur + decalage);
    if (code === null) continue;
    const candidat = Buffer.from(code, "utf8");
    if (candidat.length === attendu.length && timingSafeEqual(candidat, attendu)) {
      return true;
    }
  }
  return false;
}

function cleChiffrement(): Buffer | null {
  const brute = process.env.MGS_COMPTES_FOURNISSEURS_CLE?.trim();
  if (!brute) return null;
  const cle = /^[0-9a-f]{64}$/i.test(brute)
    ? Buffer.from(brute, "hex")
    : Buffer.from(brute, "base64");
  return cle.length === TAILLE_CLE ? cle : null;
}

/** Faux tant que la cle de chiffrement serveur est absente ou mal formee. */
export function chiffrementTotpDisponible(): boolean {
  return cleChiffrement() !== null;
}

export type SecretTotpChiffre = {
  secret_ciphertext: string;
  secret_iv: string;
  secret_tag: string;
};

/**
 * Chiffre le secret en AES-256-GCM, en hexadecimal, conformement aux
 * contraintes `CHECK` de `admin_authenticators`.
 *
 * Leve une erreur si la cle serveur est absente : l'appelant DOIT traduire
 * cela par un refus explicite, jamais par une activation silencieuse.
 */
export function chiffrerSecretTotp(secret: string): SecretTotpChiffre {
  const cle = cleChiffrement();
  if (!cle) {
    throw new Error("La clé de chiffrement des comptes n’est pas configurée côté serveur.");
  }
  const normalise = normaliserSecretTotp(secret);
  if (!normalise) {
    throw new Error("Le secret TOTP à chiffrer est invalide.");
  }
  const iv = randomBytes(12);
  const chiffreur = createCipheriv("aes-256-gcm", cle, iv);
  const donnees = Buffer.concat([chiffreur.update(normalise, "utf8"), chiffreur.final()]);
  return {
    secret_ciphertext: donnees.toString("hex"),
    secret_iv: iv.toString("hex"),
    secret_tag: chiffreur.getAuthTag().toString("hex"),
  };
}

/**
 * Relit le secret pour verifier un code.
 *
 * Renvoie `null` si la cle a change, si la ligne a ete alteree ou si les
 * colonnes ne respectent pas les formats de la migration : jamais de ressenti,
 * jamais une valeur partielle.
 */
export function dechiffrerSecretTotp(ligne: SecretTotpChiffre): string | null {
  const cle = cleChiffrement();
  if (!cle) return null;
  const { secret_ciphertext, secret_iv, secret_tag } = ligne;
  if (typeof secret_ciphertext !== "string" || !/^[0-9a-f]+$/.test(secret_ciphertext)) return null;
  if (typeof secret_iv !== "string" || !/^[0-9a-f]{24}$/.test(secret_iv)) return null;
  if (typeof secret_tag !== "string" || !/^[0-9a-f]{32}$/.test(secret_tag)) return null;
  try {
    const dechiffreur = createDecipheriv("aes-256-gcm", cle, Buffer.from(secret_iv, "hex"));
    dechiffreur.setAuthTag(Buffer.from(secret_tag, "hex"));
    const clair = Buffer.concat([
      dechiffreur.update(Buffer.from(secret_ciphertext, "hex")),
      dechiffreur.final(),
    ]).toString("utf8");
    return normaliserSecretTotp(clair);
  } catch {
    return null;
  }
}
