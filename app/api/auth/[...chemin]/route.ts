import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { appelMgs, entetesRelayes, recopierCookies } from "@/lib/mgs-api/server";

/**
 * Relais same-origin vers les endpoints Better Auth de `mgs-vps`.
 *
 * Le navigateur appelle `/api/auth/two-factor/verify-totp` sur l'origine de la
 * console ; cette route transmet la requete et recopie les cookies. Le
 * challenge TOTP et la session restent donc de premiere partie, sans cookie
 * cross-site ni configuration CORS supplementaire.
 */
async function relayer(
  request: Request,
  chemin: string[],
): Promise<Response> {
  // Meme regle d'origine que les autres mutations de la console : un GET
  // passe librement, une methode mutante refusee ne part jamais vers l'API.
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const entetes = entetesRelayes(request.headers);
  const corps = request.method === "GET" || request.method === "HEAD"
    ? undefined
    : await request.text();

  try {
    const reponse = await appelMgs(`/api/auth/${chemin.map(encodeURIComponent).join("/")}`, {
      method: request.method,
      headers: entetes,
      body: corps || undefined,
    });

    const sortie = new NextResponse(await reponse.arrayBuffer(), {
      status: reponse.status,
      headers: {
        "content-type": reponse.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
    recopierCookies(reponse.headers, sortie.headers);
    const location = reponse.headers.get("location");
    if (location) sortie.headers.set("location", location);
    return sortie;
  } catch {
    return NextResponse.json(
      { error: { code: "API_INDISPONIBLE", message: "Le service d’authentification est indisponible." } },
      { status: 503 },
    );
  }
}

export async function GET(
  request: Request,
  contexte: { params: Promise<{ chemin: string[] }> },
): Promise<Response> {
  return relayer(request, (await contexte.params).chemin);
}

export async function POST(
  request: Request,
  contexte: { params: Promise<{ chemin: string[] }> },
): Promise<Response> {
  return relayer(request, (await contexte.params).chemin);
}
