/**
 * Client serveur vers l'API `mgs-vps`.
 *
 * La console garde ses routes `/api/admin/*` et `/api/auth/*` : le navigateur
 * ne parle qu'a l'origine de la console, donc les cookies de session restent
 * de premiere partie. Ce module relaie les en-tetes utiles et recopie les
 * `Set-Cookie` en retirant un eventuel `Domain` : le cookie doit appartenir a
 * l'hote de la console, pas au sous-domaine de l'API.
 *
 * Aucun secret n'est lu ici : l'autorisation vient du cookie ou du jeton Bearer
 * de la requete entrante, exactement comme si le navigateur appelait l'API.
 */

export const MGS_API_URL = (
  process.env.MGS_API_URL ??
  (process.env.NODE_ENV === "production"
    ? "https://api.45-15-41-13.sslip.io"
    : "http://localhost:4000")
)
  .trim()
  .replace(/\/+$/, "");

const ENTETES_NON_RELAYABLES = new Set([
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "upgrade",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
]);

/** En-tetes de la requete entrante, sans ceux qui appartiennent au saut HTTP. */
export function entetesRelayes(source: Headers): Headers {
  const entetes = new Headers();
  source.forEach((valeur, cle) => {
    if (!ENTETES_NON_RELAYABLES.has(cle.toLowerCase())) entetes.set(cle, valeur);
  });
  return entetes;
}

/** Construit les en-tetes a partir des cookies Next d'un Server Component. */
export function entetesDepuisCookies(cookies: Array<{ name: string; value: string }>): Headers {
  const entetes = new Headers();
  if (cookies.length > 0) {
    entetes.set("cookie", cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; "));
  }
  return entetes;
}

/**
 * Un `Set-Cookie` de l'API devient un cookie de la console.
 *
 * Better Auth ne pose pas de `Domain` : le cookie est deja host-only. Le
 * retrait est une ceinture de securite si un deploiement en ajoute un, et il
 * evite qu'un cookie `api.example` soit ignore par le navigateur de la console.
 */
export function cookiePourConsole(valeur: string): string {
  return valeur
    .split(";")
    .filter((morceau) => !/^\s*domain\s*=/i.test(morceau))
    .join(";");
}

/** Copie les `Set-Cookie` d'une reponse API vers une reponse Next. */
export function recopierCookies(source: Headers, destination: Headers): void {
  const cookies = source.getSetCookie?.() ?? [];
  for (const cookie of cookies) {
    destination.append("set-cookie", cookiePourConsole(cookie));
  }
}

/** Appel serveur a l'API, sans cache. */
export async function appelMgs(
  chemin: string,
  init: { method?: string; headers?: Headers; body?: BodyInit } = {},
): Promise<Response> {
  return fetch(`${MGS_API_URL}${chemin}`, {
    method: init.method ?? "GET",
    headers: init.headers,
    body: init.body,
    cache: "no-store",
    redirect: "manual",
  });
}
