/**
 * Validation basique des URL de webhook sortants.
 *
 * Refuse les adresses internes et les protocoles autres que HTTP(S), y compris
 * localhost, link-local, réseaux privés et adresses de metadata cloud.
 * `fetchWebhookSecurise` complète cette validation en épinglant le socket à
 * l'adresse DNS vérifiée et en ne suivant aucune redirection.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { requeteWebhookIpEpinglee, type AdresseWebhook } from "./request.ts";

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

type ResolutionDestination =
  | { adresse: AdresseWebhook; erreur: null }
  | { adresse: null; erreur: string };

/**
 * Valide la destination et retourne une adresse publique à épingler à la
 * connexion. La même adresse sera utilisée pour éviter une seconde résolution
 * DNS au moment de l'ouverture du socket.
 *
 * Une URL peut passer le controle litteral tout en pointant vers `127.0.0.1`
 * via un nom de domaine. Si l'hote ne se resout pas ou retourne une adresse
 * privée, l'envoi échoue.
 */
async function resoudreDestination(url: string): Promise<ResolutionDestination> {
  const erreur = verifierUrlWebhook(url);
  if (erreur) return { adresse: null, erreur };

  const hostname = new URL(url).hostname.replace(/^\[|\]$/g, "");
  const familleLitterale = isIP(hostname);
  if (familleLitterale !== 0) {
    if (estIpv4Privee(hostname) || estIpv6Privee(hostname)) {
      return { adresse: null, erreur: "L'URL du webhook ne peut pas pointer vers une adresse interne." };
    }
    return {
      adresse: { address: hostname, family: familleLitterale === 4 ? 4 : 6 },
      erreur: null,
    };
  }

  const adresses = await lookup(hostname, { all: true, verbatim: true }).catch(
    () => null,
  );
  if (!adresses || adresses.length === 0) {
    return { adresse: null, erreur: "Impossible de resoudre le domaine du webhook." };
  }
  if (
    adresses.some(({ address }) =>
      isIP(address) === 4 ? estIpv4Privee(address) : estIpv6Privee(address),
    )
  ) {
    return { adresse: null, erreur: "L'URL du webhook ne peut pas pointer vers une adresse interne." };
  }

  const adresse = adresses[0];
  return {
    adresse: { address: adresse.address, family: adresse.family === 4 ? 4 : 6 },
    erreur: null,
  };
}

/** Retourne un message d'erreur, ou null si l'URL et sa résolution sont acceptables. */
export async function verifierDestinationWebhook(url: string): Promise<string | null> {
  return (await resoudreDestination(url)).erreur;
}

/**
 * Effectue une requête webhook sans redirection automatique et en épinglant
 * le socket sur l'adresse IP qui vient d'être validée.
 */
export async function fetchWebhookSecurise(
  url: string,
  options: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): ReturnType<typeof requeteWebhookIpEpinglee> {
  const resolution = await resoudreDestination(url);
  if (resolution.erreur || !resolution.adresse) {
    throw new Error(resolution.erreur ?? "Destination webhook invalide.");
  }

  return requeteWebhookIpEpinglee(url, resolution.adresse, options);
}
