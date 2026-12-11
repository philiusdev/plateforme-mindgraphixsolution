import { appelMgs, entetesRelayes } from "./server.ts";

/**
 * Relais d'une route publique `/api/v1/*` vers `mgs-vps`.
 *
 * Les sites clients continuent d'appeler la plateforme sur son origine : la cle
 * de site et le secret sont relayes tels quels, et `mgs-vps` reste seul juge de
 * l'authentification, du tenant et de la limite de debit. Aucun acces Supabase
 * n'est fait ici.
 *
 * Les en-tetes de saut HTTP ne sont pas relayes ; les `Set-Cookie` non plus,
 * car ces routes sont sans session. Le corps de la reponse (JSON, CSV, flux)
 * est rendu tel quel pour ne pas casser les contrats existants.
 */

const ENTETES_REPONSE_NON_RELAYABLES = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export async function proxySite(
  request: Request,
  chemin: string,
  options: { method?: string; body?: string | null } = {},
): Promise<Response> {
  // Les routes mgs vivent sous /v1 (montage historique) ou /api/v1 selon
  // leur fichier d'enregistrement : les deux prefixe sont relayes tels quels.
  if (!chemin.startsWith("/api/v1/") && !chemin.startsWith("/v1/")) {
    return Response.json(
      { error: "Route de site invalide." },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }

  const methode = (options.method ?? request.method).toUpperCase();
  const entetes = entetesRelayes(request.headers);
  const url = new URL(request.url);

  let corps: BodyInit | undefined;
  if (methode !== "GET" && methode !== "HEAD") {
    corps = options.body ?? (await request.text());
  }
  if (!corps) entetes.delete("content-type");

  let resultat: Response;
  try {
    resultat = await appelMgs(`${chemin}${url.search}`, {
      method: methode,
      headers: entetes,
      body: corps,
    });
  } catch {
    return Response.json(
      { error: "Service momentanément indisponible" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  const sortie = new Headers();
  resultat.headers.forEach((valeur, cle) => {
    if (!ENTETES_REPONSE_NON_RELAYABLES.has(cle.toLowerCase())) {
      sortie.set(cle, valeur);
    }
  });
  if (!sortie.has("cache-control")) sortie.set("cache-control", "no-store");

  return new Response(resultat.body, { status: resultat.status, headers: sortie });
}
