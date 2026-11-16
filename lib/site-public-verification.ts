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

/**
 * Vrai si une redirection 3xx mene a la protection Vercel (sso-api). Une
 * reponse de ce type prouve que le site est toujours protege, pas qu'il
 * sert a nouveau. Exportee pour les routes qui sondent les sites suspendus :
 * une seule definition de cette regle.
 */
export function redirectionVersProtectionVercel(location: string | null, base: URL): boolean {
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

/* ======================================================================== *
 *  Inventaire et verification par URL (Phase suspension MGS)
 * ======================================================================== */

import { createHash } from "node:crypto";

const CORPS_MAX_OCTETS = 256 * 1024;
const REESSAI_INTERVALLE_MS = 5_000;
const REESSAI_DEADLINE_MS = 90_000;

export type EmpreinteReference = { hash: string; titre: string | null };

export type ResultatUrlBloquee = {
  url: string;
  source: string;
  code: number | null;
  /** "oui" = bloquee, "non" = encore joignable, "deja_hs" = injoignable avant suspension. */
  bloquee: "oui" | "non" | "deja_hs";
  methode: string;
  verifie_a: string;
};

type ReponseAvecCorps = { status: number; location: string | null; corps: string | null };

/** Lecture bornee a 256 Kio ; le corps n'est conserve que pour les 2xx (empreinte). */
async function requeterUrlPubliqueAvecCorps(url: URL): Promise<ReponseAvecCorps> {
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
        lookup: (_hostname, options, callback) => {
          if (options?.all) callback(null, [{ address: adresse, family: 4 }]);
          else callback(null, adresse, 4);
        },
        timeout: DELAI_VERIFICATION_MS,
      },
      (reponse) => {
        const status = reponse.statusCode ?? 0;
        const location = typeof reponse.headers.location === "string" ? reponse.headers.location : null;
        const est2xx = status >= 200 && status < 300;
        if (!est2xx) {
          reponse.destroy();
          resolve({ status, location, corps: null });
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const vider = () => resolve({ status, location, corps: Buffer.concat(chunks).toString("utf8") });
        reponse.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > CORPS_MAX_OCTETS) {
            reponse.destroy();
            vider();
            return;
          }
          chunks.push(chunk);
        });
        reponse.once("end", vider);
        reponse.once("error", vider);
      },
    );
    requete.once("timeout", () => requete.destroy(new Error("TimeoutError")));
    requete.once("error", reject);
    requete.end();
  });
}

function extraireTitre(html: string | null): string | null {
  if (!html) return null;
  const match = /<title[^>]*>([^<]{0,300})<\/title>/i.exec(html);
  return match ? match[1].trim().toLowerCase() : null;
}

export function empreinteCorps(corps: string): string {
  return createHash("sha256").update(corps).digest("hex");
}

/** Mesure de reference avant toute modification : empreinte + titre par URL. */
export async function prendreEmpreintes(
  urls: string[],
): Promise<Map<string, EmpreinteReference | null>> {
  const references = new Map<string, EmpreinteReference | null>();
  const concurrence = 4;
  let index = 0;
  async function ouvrier() {
    while (index < urls.length) {
      const url = urls[index];
      index += 1;
      let empreinte: EmpreinteReference | null = null;
      try {
        const reponse = await requeterUrlPubliqueAvecCorps(new URL(url));
        if (reponse.corps !== null) {
          empreinte = { hash: empreinteCorps(reponse.corps), titre: extraireTitre(reponse.corps) };
        }
      } catch {
        empreinte = null;
      }
      references.set(url, empreinte);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrence, urls.length) }, ouvrier));
  return references;
}

function bloqueSelonReference(
  reponse: ReponseAvecCorps,
  reference: EmpreinteReference | null | undefined,
  probe: URL,
): boolean {
  if (reponse.status >= 300 && reponse.status < 400) {
    return redirectionVersProtectionVercel(reponse.location, probe);
  }
  if (reponse.status < 200 || reponse.status >= 300) return true;
  // 2xx : le site est encore visible si le contenu n'a pas change. Sans
  // reference exploitable (site deja hors ligne), on ne peut pas conclure.
  if (reference && reponse.corps !== null) {
    if (empreinteCorps(reponse.corps) !== reference.hash) return true;
  }
  return false;
}

/**
 * Verifie que chaque URL de l'inventaire est bloquee. Relance toutes les 5
 * secondes pendant au plus 90 secondes (propagation) avant de conclure.
 * Une URL deja hors ligne AVANT la suspension (empreinte nulle) est comptee
 * comme bloquee avec la mention "deja_hs", sans faire echouer l'operation.
 */
export async function verifierUrlsPubliquesBloquees(
  urls: { url: string; source: string }[],
  references: Map<string, EmpreinteReference | null>,
): Promise<{ toutesBloquees: boolean; resultats: ResultatUrlBloquee[] }> {
  let resultats = await sonderToutes(urls, references);
  const deadline = Date.now() + REESSAI_DEADLINE_MS;
  while (Date.now() < deadline && resultats.some((resultat) => resultat.bloquee === "non")) {
    await new Promise((resolve) => setTimeout(resolve, REESSAI_INTERVALLE_MS));
    resultats = await sonderToutes(urls, references);
  }
  return {
    toutesBloquees: resultats.every((resultat) => resultat.bloquee !== "non"),
    resultats,
  };
}

async function sonderToutes(
  cibles: { url: string; source: string }[],
  empreintes: Map<string, EmpreinteReference | null>,
): Promise<ResultatUrlBloquee[]> {
  const sortie: ResultatUrlBloquee[] = new Array(cibles.length);
  const concurrence = 4;
  let index = 0;
  async function ouvrier() {
    while (index < cibles.length) {
      const cible = cibles[index];
      index += 1;
      const position = index - 1;
      const verifieA = new Date().toISOString();
      const reference = empreintes.get(cible.url);
      try {
        const probe = new URL(cible.url);
        const reponse = await requeterUrlPubliqueAvecCorps(probe);
        const bloque = bloqueSelonReference(reponse, reference, probe);
        const dejaHorsLigne = bloque && reference === null;
        sortie[position] = {
          url: cible.url,
          source: cible.source,
          code: reponse.status,
          bloquee: bloque ? (dejaHorsLigne ? "deja_hs" : "oui") : "non",
          methode: bloque
            ? dejaHorsLigne
              ? "injoignable avant suspension"
              : "blocage confirme par requete HTTP"
            : "reponse 2xx avec le contenu du site",
          verifie_a: verifieA,
        };
      } catch {
        sortie[position] = {
          url: cible.url,
          source: cible.source,
          code: null,
          bloquee: "deja_hs",
          methode: "injoignable (DNS, timeout ou TLS)",
          verifie_a: verifieA,
        };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrence, cibles.length) }, ouvrier));
  return sortie;
}
