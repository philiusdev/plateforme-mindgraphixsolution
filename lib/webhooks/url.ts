/**
 * Validation basique des URL de webhook sortants.
 *
 * Refuse les adresses internes et les protocoles autres que HTTP(S). Ce n'est
 * pas une protection SSRF complete (une resolution DNS peut changer apres le
 * controle), mais elle ferme les cas directs les plus dangereux : localhost,
 * link-local, reseaux prives et adresses de metadata cloud.
 *
 * `verifierDestinationWebhook` ajoute une resolution DNS au moment de l'envoi.
 * Elle ne protege pas contre le rebinding entre la resolution et `fetch`, mais
 * elle bloque les domaines qui pointent directement vers le reseau interne.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const HOTES_INTERDITS = new Set([
  "localhost",
  "localhost.localdomain",
  "0.0.0.0",
  "127.0.0.1",
  "::1",
  "[::1]",
  "169.254.169.254",
  "metadata.google.internal",
]);

export function estIpv4Privee(hostname: string): boolean {
  const parties = hostname.split(".");
  if (parties.length !== 4 || parties.some((p) => !/^\d{1,3}$/.test(p))) {
    return false;
  }
  const [a, b] = parties.map(Number);
  if (parties.some((p) => Number(p) > 255)) return true;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function estIpv6Privee(hostname: string): boolean {
  const hote = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (hote === "::" || hote === "::1") return true;
  if (hote.startsWith("fc") || hote.startsWith("fd")) return true;
  if (hote.startsWith("fe8") || hote.startsWith("fe9") || hote.startsWith("fea") || hote.startsWith("feb")) {
    return true;
  }
  if (hote.startsWith("ff")) return true;
  if (hote.startsWith("::ffff:")) {
    const reste = hote.slice("::ffff:".length);
    // `new URL` normalise `::ffff:127.0.0.1` en `::ffff:7f00:1` : il faut
    // reconstruire l'IPv4 depuis les deux groupes hexadecimaux.
    const hex = reste.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const haut = Number.parseInt(hex[1], 16);
      const bas = Number.parseInt(hex[2], 16);
      const ipv4 = [haut >> 8, haut & 255, bas >> 8, bas & 255].join(".");
      return estIpv4Privee(ipv4);
    }
    return estIpv4Privee(reste);
  }
  // `::` seul, `::1` et les formes IPv4-compatibles reservees.
  if (hote.startsWith("::")) return true;
  return false;
}

/** Retourne un message d'erreur, ou null si l'URL est acceptable. */
export function verifierUrlWebhook(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "URL de webhook invalide.";
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return "Le webhook doit utiliser HTTP ou HTTPS.";
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (parsed.username || parsed.password) {
    return "Les identifiants dans l'URL du webhook ne sont pas autorises.";
  }
  if (
    HOTES_INTERDITS.has(hostname) ||
    hostname.endsWith(".localhost") ||
    estIpv4Privee(hostname) ||
    estIpv6Privee(hostname)
  ) {
    return "L'URL du webhook ne peut pas pointer vers une adresse interne.";
  }

  return null;
}

/**
 * Verifie l'URL puis resout son hote avant l'envoi.
 *
 * Une URL peut passer le controle litteral tout en pointant vers `127.0.0.1`
 * via un nom de domaine. La resolution est faite juste avant `fetch` ; si
 * l'hote ne se resout pas, l'envoi echoue et le job sera retente.
 */
export async function verifierDestinationWebhook(url: string): Promise<string | null> {
  const erreur = verifierUrlWebhook(url);
  if (erreur) return erreur;

  const hostname = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (isIP(hostname) !== 0) {
    return estIpv4Privee(hostname) || estIpv6Privee(hostname)
      ? "L'URL du webhook ne peut pas pointer vers une adresse interne."
      : null;
  }

  const adresses = await lookup(hostname, { all: true, verbatim: true }).catch(
    () => null,
  );
  if (!adresses || adresses.length === 0) {
    return "Impossible de resoudre le domaine du webhook.";
  }
  if (
    adresses.some(({ address }) =>
      isIP(address) === 4 ? estIpv4Privee(address) : estIpv6Privee(address),
    )
  ) {
    return "L'URL du webhook ne peut pas pointer vers une adresse interne.";
  }

  return null;
}
