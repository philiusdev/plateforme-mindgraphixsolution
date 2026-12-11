import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { aiguillageDepuisMe, refusSecondFacteurMe } from "@/lib/classification-session";
import { lireMeMgs } from "@/lib/mgs-api/me";
import { appelMgs, entetesRelayes, recopierCookies } from "@/lib/mgs-api/server";

/**
 * Echange du lien de connexion et classification de la session.
 *
 * POST echange le jeton a usage unique d'un lien recu par courriel, comme
 * `/api/admin/session` le fait pour l'administrateur, mais sans appeler
 * `/v1/admin/session` : sur le contrat actuel, cet endpoint supprime la
 * session d'un compte hors registre, donc le confronter a un membre
 * detruirait la session au lieu de le classer. L'echange pose les cookies
 * de premiere partie, relit `/v1/me` avec la session fraiche, et rend
 * l'aiguillage calcule par `aiguillageDepuisMe` — `/connexion/termine`
 * decide ensuite : classification admin historique si « plateforme »,
 * redirection vers l'espace client de la vitrine sinon. La console
 * n'affiche plus d'espace client : cette route ne sert qu'a classer la
 * session ouverte par le lien.
 */
export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (body && body.token !== undefined && !token) {
    return NextResponse.json(
      { error: "Lien invalide ou expiré." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const entetes = entetesRelayes(request.headers);
  entetes.delete("content-type");
  const entetesReponse = new Headers({ "Cache-Control": "no-store, private" });

  try {
    if (token) {
      const verification = await appelMgs(
        `/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`,
        { method: "GET", headers: entetes },
      );
      recopierCookies(verification.headers, entetesReponse);
      if (!verification.ok) {
        return NextResponse.json(
          { error: "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau." },
          { status: 401, headers: entetesReponse },
        );
      }
      const poses = verification.headers.getSetCookie?.() ?? [];
      const enteteCookie = poses
        .map((cookie) => cookie.split(";")[0])
        .filter(Boolean)
        .join("; ");
      if (!enteteCookie) {
        return NextResponse.json(
          { error: "La session n’a pas pu être ouverte." },
          { status: 503, headers: entetesReponse },
        );
      }
      entetes.set("cookie", enteteCookie);
      entetes.delete("authorization");
    }

    const lecture = await lireMeMgs(entetes);
    // Refus second facteur : signal « plateforme » fiable (voir
    // `refusSecondFacteurMe`), sans aucun acces donne — la classification
    // historique de `/connexion/termine` reste obligatoire ensuite. Les
    // cookies de session deja recopies partent avec la reponse.
    if (refusSecondFacteurMe(lecture)) {
      return NextResponse.json(
        { ok: true, me: null, aiguillage: "plateforme" },
        { headers: entetesReponse },
      );
    }
    if (!lecture.ok) {
      return NextResponse.json(
        { error: "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau." },
        { status: lecture.status === 503 ? 503 : 401, headers: entetesReponse },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        me: lecture.corps,
        aiguillage: aiguillageDepuisMe(lecture.me),
      },
      { headers: entetesReponse },
    );
  } catch {
    return NextResponse.json(
      { error: "La connexion n’a pas pu être vérifiée. Réessayez dans un instant." },
      { status: 503, headers: entetesReponse },
    );
  }
}
