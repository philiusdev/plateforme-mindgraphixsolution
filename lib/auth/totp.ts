// Génération et vérification de codes TOTP (Time-based One-Time Password).
//
// Implémente la RFC 6238 pour l'authentification à deux facteurs.
// Les secrets sont stockés en base (table `users_2fa`) et ne sortent jamais
// en clair de ce module.

import crypto from "node:crypto";

/** Période de validité d'un code TOTP, en secondes (standard : 30s). */
export const TOTP_PERIODE_S = 30;

/** Nombre de chiffres du code. */
export const TOTP_CHIFFRES = 6;

/**
 * Génère un secret TOTP encodé en base32.
 *
 * Retourne un secret aléatoire de 160 bits (20 octets) encodé en base32,
 * prêt à être scanné par une application d'authentification (Google Authenticator,
 * Authy, etc.).
 */
export function genererSecretTOTP(): string {
  const octets = crypto.randomBytes(20);
  return encoderBase32(octets);
}

/**
 * Calcule le code TOTP actuel pour un secret donné.
 *
 * Utilise l'algorithme HMAC-SHA1 avec le secret décodé et l'intervalle de temps
 * courant.
 */
export function calculerCodeTOTP(secretBase32: string): string {
  const cle = decoderBase32(secretBase32);
  let temps = Math.floor(Date.now() / 1000 / TOTP_PERIODE_S);
  const buffer = Buffer.alloc(8);
  for (let i = 7; i >= 0; i--) {
    buffer[i] = temps & 0xff;
    temps = Math.floor(temps / 256);
  }
  const hmac = crypto.createHmac("sha1", cle).update(buffer).digest();
  return tronquerHMAC(hmac);
}

/**
 * Vérifie qu'un code TOTP saisi par l'utilisateur correspond au secret.
 *
 * Accepte une fenêtre de ±1 intervalle (30s) pour tenir compte du décalage
 * d'horloge entre le client et le serveur.
 */
export function verifierCodeTOTP(
  secretBase32: string,
  codeSaisi: string,
  fenetreIntervals = 1,
): boolean {
  const tempsActuel = Math.floor(Date.now() / 1000 / TOTP_PERIODE_S);

  for (let decalage = -fenetreIntervals; decalage <= fenetreIntervals; decalage++) {
    const temps = tempsActuel + decalage;
    const code = calculerCodeTOTPPourTemps(secretBase32, temps);
    if (code === codeSaisi) {
      return true;
    }
  }
  return false;
}

/**
 * Génère l'URI otpauth:// pour affichage sous forme de QR code.
 *
 * Exemple : otpauth://totp/MGS:admin@example.com?secret=ABCDEFGHIJKLMNOP&issuer=MGS
 */
export function genererURITOTP(
  secretBase32: string,
  email: string,
  issuer = "MindGraphixSolution",
): string {
  const secretEncode = encodeURIComponent(secretBase32);
  const emailEncode = encodeURIComponent(email);
  const issuerEncode = encodeURIComponent(issuer);
  return `otpauth://totp/${issuerEncode}:${emailEncode}?secret=${secretEncode}&issuer=${issuerEncode}&algorithm=SHA1&digits=${TOTP_CHIFFRES}&period=${TOTP_PERIODE_S}`;
}

/* ------------------------------------------------------------------------ *
 * Helpers internes (base32, troncature HMAC)                              *
 * ------------------------------------------------------------------------ */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_INDEX = new Map([...BASE32_ALPHABET].map((caractere, index) => [caractere, index]));

function encoderBase32(donnees: Uint8Array): string {
  let resultat = "";
  let bits = 0;
  let valeur = 0;
  for (const octet of donnees) {
    valeur = (valeur << 8) | octet;
    bits += 8;
    while (bits >= 5) {
      resultat += BASE32_ALPHABET[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    resultat += BASE32_ALPHABET[(valeur << (5 - bits)) & 31];
  }
  // Padding pour multiple de 8 caractères.
  while (resultat.length % 8 !== 0) {
    resultat += "=";
  }
  return resultat;
}

function decoderBase32(secret: string): Buffer {
  const propre = secret.replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let valeur = 0;
  const octets: number[] = [];
  for (const caractere of propre) {
    const index = BASE32_INDEX.get(caractere) ?? -1;
    if (index === -1) continue;
    valeur = (valeur << 5) | index;
    bits += 5;
    if (bits >= 8) {
      octets.push((valeur >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(octets);
}

function calculerCodeTOTPPourTemps(secretBase32: string, temps: number): string {
  const cle = decoderBase32(secretBase32);
  const buffer = Buffer.alloc(8);
  for (let i = 7; i >= 0; i--) {
    buffer[i] = temps & 0xff;
    temps = Math.floor(temps / 256);
  }
  const hmac = crypto.createHmac("sha1", cle).update(buffer).digest();
  return tronquerHMAC(hmac);
}

function tronquerHMAC(hmac: Buffer): string {
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaire =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const code = (binaire % 10 ** TOTP_CHIFFRES).toString();
  return code.padStart(TOTP_CHIFFRES, "0");
}