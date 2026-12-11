import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "../admin-origines.ts";
import type { MeMgs } from "../espace-client-affichage.ts";
import { lireMeMgs, type LectureMe } from "./me.ts";
import { appelMgs, entetesRelayes, recopierCookies } from "./server.ts";

export { lireMeMgs, type LectureMe };

/**
 * Relais garde de l'espace client de la console vers les endpoints
 * `GET /v1/me/*` de `mgs-vps`.
 *
 * Chaque route de `app/api/espace-client/**` passe par ici, dans cet ordre :
 *
 *  1. controle d'origine pour les mutations (le proxy de la console ne
 *     couvre que `/api/admin/*`, donc ce relais pose le meme controle) ;
 *  2. lecture de `GET /v1/me` avec les en-tetes de session d'origine
 *     (`entetesRelayes`) : sans session valide, 401 propre — jamais un
 *     repli anonyme, jamais une donnee d'un autre compte ;
 *  3. relais vers l'endpoint demande, corps et statut mgs conserves tels
 *     quels, cookies recopies sur l'origine de la console.
 *
 * L'identite ne vient jamais du corps ni de la query : les routes
 * reconstruisent les seuls champs metier acceptes (message, filtres
 * d'achats bornes) avant d'appeler ce relais. Le filtrage par compte est
 * fait cote mgs, sur la session relue a chaque appel.
 */

/**
 * Garde d'une route espace client : origine (mutations), puis session
 * relue aupres de mgs. Renvoie la reponse toute prete quand elle refuse.
 */
export async function gardeEspaceClient(
  request: Request,
): Promise<{ readonly me: MeMgs } | { readonly response: NextResponse }> {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return { response: reponseOrigineRefusee(origine.motif) };

  const lecture = await lireMeMgs(entetesRelayes(request.headers));
  if (!lecture.ok) {
    return {
      response: NextResponse.json(
        { error: lecture.message },
        {
          status: lecture.status,
          headers: { "Cache-Control": "no-store, private" },
        },
      ),
    };
  }
  return { me: lecture.me };
}

type OptionsRelais = {
  /** Chemin absolu sur mgs, par exemple `/v1/me/achats`. */
  chemin: string;
  /** Query string deja bornee par la route, sans `?` initial cote appelant accepte tel quel. */
  search?: string;
  /** Force la methode ; defaut GET. */
  method?: string;
  /** Corps deja reconstruit par la route (champs metier seulement). */
  corps?: string | null;
};

/**
 * Garde puis relais : le corps et le statut de mgs sont rendus tels quels.
 * Un GET sans corps ne relaie pas de content-type JSON (Fastify parserait
 * un corps vide), comme le relais admin existant.
 */
export async function relayerEspaceClient(
  request: Request,
  options: OptionsRelais,
): Promise<Response> {
  const garde = await gardeEspaceClient(request);
  if ("response" in garde) return garde.response;

  const methode = (options.method ?? "GET").toUpperCase();
  const entetes = entetesRelayes(request.headers);
  // Aucun corps brut n'est jamais relaie par defaut : une route qui mute
  // reconstruit le seul corps metier accepte et le passe explicitement.
  // Un corps entrant non relu ne peut donc pas traverser vers mgs.
  const corps = options.corps;
  if (corps === undefined || corps === null || corps === "") {
    entetes.delete("content-type");
  } else {
    entetes.set("content-type", "application/json");
  }

  let reponse: Response;
  try {
    reponse = await appelMgs(`${options.chemin}${options.search ?? ""}`, {
      method: methode,
      headers: entetes,
      body: corps === undefined || corps === null || corps === "" ? undefined : corps,
    });
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "API_INDISPONIBLE",
          message: "L'espace client est temporairement indisponible.",
        },
      },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const entetesSortie = new Headers({
    "cache-control": "no-store, private",
  });
  const typeContenu = reponse.headers.get("content-type");
  if (typeContenu) entetesSortie.set("content-type", typeContenu);
  recopierCookies(reponse.headers, entetesSortie);
  const corpsSortie = await reponse.arrayBuffer().catch(() => new ArrayBuffer(0));
  return new NextResponse(corpsSortie, {
    status: reponse.status,
    headers: entetesSortie,
  });
}
