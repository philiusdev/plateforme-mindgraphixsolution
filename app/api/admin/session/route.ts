import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import {
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
  optionsCookieActivite,
  sessionDebutDepuisValeur,
  valeurActivite,
} from "@/lib/admin-session-idle";
import {
  appelMgs,
  entetesRelayes,
  recopierCookies,
} from "@/lib/mgs-api/server";

/**
 * Echange du lien magique et ouverture de la session de console.
 *
 * Le lien envoye par `mgs-vps` porte un jeton a usage unique. Cette route
 * l'echange cote serveur contre une session Better Auth, puis presente cette
 * session a `/v1/admin/session` : si le compte a un TOTP actif, l'API supprime
 * la session et ouvre le challenge, que le navigateur resout ensuite via le
 * proxy `/api/auth/*`.
 *
 * Tous les cookies sont recopies vers l'origine de la console. Le navigateur
 * ne parle jamais directement au sous-domaine de l'API : pas de cookie tiers,
 * pas de CORS, et le lien magique ne depose aucun jeton dans le JavaScript.
 */
export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  if (body && body.token !== undefined && !token) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 400 });
  }

  const entetes = entetesRelayes(request.headers);
  // Les deux appels sont sans corps : ne pas relayer le content-type JSON du
  // navigateur, que Fastify interpreterait comme un corps vide a parser.
  entetes.delete("content-type");
  const entetesReponse = new Headers();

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

    const session = await appelMgs("/v1/admin/session", {
      method: "POST",
      headers: entetes,
    });
    recopierCookies(session.headers, entetesReponse);

    const corps = (await session.json().catch(() => null)) as
      | {
          ok?: unknown;
          administrateur?: unknown;
          requires_totp?: unknown;
          requires_enrollment?: unknown;
          error?: { code?: unknown; message?: unknown };
        }
      | null;

    if (!session.ok) {
      const message = typeof corps?.error?.message === "string" && corps.error.message.trim()
        ? corps.error.message
        : "Connexion requise.";
      return NextResponse.json(
        { error: message, code: corps?.error?.code },
        { status: session.status, headers: entetesReponse },
      );
    }

    if (corps?.ok !== true) {
      return NextResponse.json(
        { error: "La session d’administration n’a pas pu être vérifiée." },
        { status: 503, headers: entetesReponse },
      );
    }

    const emailAdministrateur =
      corps.administrateur &&
      typeof corps.administrateur === "object" &&
      typeof (corps.administrateur as { email?: unknown }).email === "string"
        ? ((corps.administrateur as { email: string }).email).trim().toLowerCase()
        : "";

    const reponse = NextResponse.json(
      {
        ok: true,
        administrateur: corps.administrateur,
        ...(corps.requires_totp === true ? { requires_totp: true } : {}),
        ...(corps.requires_enrollment === true ? { requires_enrollment: true } : {}),
      },
      { headers: entetesReponse },
    );

    if (
      emailAdministrateur &&
      corps.requires_totp !== true &&
      corps.requires_enrollment !== true
    ) {
      // La preuve d'activite n'est posee que si ni un challenge ni un enrolement
      // n'est requis : une session en attente du second facteur n'est pas encore
      // une session prouvee. Elle porte la date de debut de la session pour que
      // la limite absolue de duree ne puisse pas etre repoussee par un simple appel.
      const existante = (await cookies()).get(NOM_COOKIE_ACTIVITE)?.value;
      const debut =
        existante && activiteRecente(existante, emailAdministrateur)
          ? (sessionDebutDepuisValeur(existante) ?? Date.now())
          : Date.now();
      const valeur = valeurActivite(emailAdministrateur, Date.now(), debut);
      // Sans preuve d'activite posee, la garde refuserait la session juste
      // ouverte : le dire en 503 explicite plutot qu'un ok sans cookie qui
      // renverrait en boucle vers la connexion.
      if (!valeur) {
        return NextResponse.json(
          { error: "La session d’administration n’a pas pu être ouverte. Réessayez dans un instant." },
          { status: 503, headers: entetesReponse },
        );
      }
      reponse.cookies.set(NOM_COOKIE_ACTIVITE, valeur, optionsCookieActivite());
    }

    return reponse;
  } catch {
    console.error("[mgs-admin] Echange de session impossible.");
    return NextResponse.json(
      { error: "La connexion n’a pas pu être vérifiée. Réessayez dans un instant." },
      { status: 503, headers: entetesReponse },
    );
  }
}
