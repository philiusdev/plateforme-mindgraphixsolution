import { lookup as lookupDns } from "node:dns/promises";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { isIP } from "node:net";

const DELAI_VERIFICATION_MS = 8_000;
const REDIRECTIONS_MAX = 4;

export type ResultatVerificationPublique = {
  verifie: boolean;
  status: number | null;
  detail: string;
};

type ReponsePublique = { status: number; location: string | null };

function adresseIpv4Publique(value: string): boolean {
  const morceaux = value.split(".").map(Number);
  if (morceaux.length !== 4 || morceaux.some((morceau) => !Number.isInteger(morceau) || morceau < 0 || morceau > 255)) {
    return false;
  }
  const [a, b, c] = morceaux;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || (b === 88 && c === 99) || (b === 168))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

async function resoudreIpv4Publique(hostname: string): Promise<string> {
  if (isIP(hostname) === 4) {
    if (!adresseIpv4Publique(hostname)) throw new Error("L’URL ne pointe pas vers une adresse publique.");
    return hostname;
  }
  if (isIP(hostname) === 6) throw new Error("Les adresses IPv6 littérales ne sont pas acceptées.");

  const adresses = await lookupDns(hostname, { all: true, family: 4, verbatim: true });
  const adresse = adresses.find(({ address }) => adresseIpv4Publique(address))?.address;
  if (!adresse) throw new Error("L’URL ne pointe pas vers une adresse IPv4 publique.");
  return adresse;
}

function validerUrlPublique(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("L’URL publique doit utiliser HTTP ou HTTPS.");
  }
  if (url.username || url.password) throw new Error("Les identifiants intégrés à l’URL ne sont pas acceptés.");
  if (url.port && url.port !== (url.protocol === "https:" ? "443" : "80")) {
    throw new Error("Seuls les ports HTTP et HTTPS standards sont acceptés.");
  }
}

async function requeterUrlPublique(url: URL): Promise<ReponsePublique> {
  validerUrlPublique(url);
  const adresse = await resoudreIpv4Publique(url.hostname);
  const client = url.protocol === "https:" ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    const requete = client(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: { "Cache-Control": "no-cache, no-store", Pragma: "no-cache" },
        // `autoSelectFamily` est le defaut depuis Node 20 : le callback de
        // `lookup` doit alors rendre un tableau d'adresses (options.all),
        // sinon l'agent lit une adresse `undefined` et echoue en
        // `ERR_INVALID_IP_ADDRESS`, ce qui faisait echouer toute verification
        // publique et annuler la suspension des sites.
        lookup: (_hostname, options, callback) => {
          if (options?.all) callback(null, [{ address: adresse, family: 4 }]);
          else callback(null, adresse, 4);
        },
        timeout: DELAI_VERIFICATION_MS,
      },
      (reponse) => {
        const resultat = {
          status: reponse.statusCode ?? 0,
          location: typeof reponse.headers.location === "string" ? reponse.headers.location : null,
        };
        reponse.destroy();
        resolve(resultat);
      },
    );
    requete.once("timeout", () => requete.destroy(new Error("TimeoutError")));
    requete.once("error", reject);
    requete.end();
  });
}

function redirectionVersProtectionVercel(location: string | null, base: URL): boolean {
  if (!location) return false;
  try {
    const url = new URL(location, base);
    return url.hostname === "vercel.com" && url.pathname.startsWith("/sso-api");
  } catch {
    return false;
  }
}

export async function verifierUrlPubliqueSuspendue(value: string): Promise<ResultatVerificationPublique> {
  let url: URL;
  try {
    url = new URL(value);
    validerUrlPublique(url);
  } catch (error) {
    return {
      verifie: false,
      status: null,
      detail: error instanceof Error ? error.message : "URL publique invalide.",
    };
  }

  try {
    const response = await requeterUrlPublique(url);
    const bloque =
      [401, 403, 404, 410, 423, 503].includes(response.status) ||
      (response.status >= 300 && response.status < 400 && redirectionVersProtectionVercel(response.location, url));
    return {
      verifie: bloque,
      status: response.status,
      detail: bloque
        ? `L’URL est bloquée (HTTP ${response.status}).`
        : `L’URL répond encore (HTTP ${response.status}).`,
    };
  } catch (error) {
    return {
      verifie: false,
      status: null,
      detail: error instanceof Error && error.message === "TimeoutError"
        ? "La vérification publique a expiré."
        : error instanceof Error && /adresse|IPv6|ports|identifiants|URL publique/.test(error.message)
          ? error.message
          : "L’URL publique n’a pas pu être vérifiée.",
    };
  }
}

export async function verifierUrlPubliqueAccessible(value: string): Promise<ResultatVerificationPublique> {
  let url: URL;
  try {
    url = new URL(value);
    validerUrlPublique(url);
  } catch (error) {
    return {
      verifie: false,
      status: null,
      detail: error instanceof Error ? error.message : "URL publique invalide.",
    };
  }

  try {
    let response: ReponsePublique;
    for (let redirections = 0; ; redirections += 1) {
      response = await requeterUrlPublique(url);
      if (response.status < 300 || response.status >= 400 || !response.location) break;
      if (redirections >= REDIRECTIONS_MAX) {
        return { verifie: false, status: response.status, detail: "Trop de redirections pendant la vérification publique." };
      }
      url = new URL(response.location, url);
      validerUrlPublique(url);
    }
    const verifie = response.status >= 200 && response.status < 300;
    return {
      verifie,
      status: response.status,
      detail: verifie
        ? `L’URL répond (HTTP ${response.status}).`
        : `L’URL n’est pas accessible (HTTP ${response.status}).`,
    };
  } catch (error) {
    return {
      verifie: false,
      status: null,
      detail: error instanceof Error && error.message === "TimeoutError"
        ? "La vérification publique a expiré."
        : error instanceof Error && /adresse|IPv6|ports|identifiants|URL publique/.test(error.message)
          ? error.message
          : "L’URL publique n’a pas pu être vérifiée.",
    };
  }
}
