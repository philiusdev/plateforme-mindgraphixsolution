import { analyserMe, type MeMgs } from "../classification-session.ts";
import { appelMgs } from "./server.ts";

/**
 * Lecture de `GET /v1/me` aupres de `mgs-vps`, sans Next : ce module reste
 * importable par les tests Node du depot, comme `admin-proxy.ts`.
 *
 * Non destructif : contrairement a `/v1/admin/session`, cet endpoint ne
 * supprime jamais la session d'un compte hors registre — il la relit
 * seulement. C'est donc la lecture de session sure pour distinguer, a la
 * racine comme a l'echange de connexion, un administrateur plateforme
 * d'un membre a rediriger vers l'espace client de la vitrine.
 */

export type LectureMe =
  | { readonly ok: true; readonly me: MeMgs; readonly corps: unknown }
  | {
      readonly ok: false;
      readonly status: number;
      readonly message: string;
      readonly code: string | null;
    };

function messageDepuisCorps(corps: unknown, defaut: string): string {
  if (corps && typeof corps === "object") {
    const erreur = (corps as { error?: unknown }).error;
    if (typeof erreur === "string" && erreur.trim()) return erreur;
    if (erreur && typeof erreur === "object") {
      const message = (erreur as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
  }
  return defaut;
}

function codeDepuisCorps(corps: unknown): string | null {
  if (corps && typeof corps === "object") {
    const erreur = (corps as { error?: unknown }).error;
    if (erreur && typeof erreur === "object") {
      const code = (erreur as { code?: unknown }).code;
      if (typeof code === "string" && code.trim()) return code;
    }
  }
  return null;
}

export async function lireMeMgs(entetes: Headers): Promise<LectureMe> {
  let reponse: Response;
  try {
    reponse = await appelMgs("/v1/me", { method: "GET", headers: entetes });
  } catch {
    return {
      ok: false,
      status: 503,
      message: "La vérification de la session est temporairement indisponible.",
      code: null,
    };
  }

  const corps: unknown = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    return {
      ok: false,
      status: reponse.status,
      message: messageDepuisCorps(corps, "Connexion requise."),
      code: codeDepuisCorps(corps),
    };
  }
  const me = analyserMe(corps);
  if (!me) {
    return {
      ok: false,
      status: 401,
      message: "Connexion requise.",
      code: codeDepuisCorps(corps),
    };
  }
  return { ok: true, me, corps };
}
