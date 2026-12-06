import { NextResponse } from "next/server";

import { appelMgs, entetesRelayes } from "./mgs-api/server.ts";

/**
 * Garde du code personnel : `null` si le code est valide, sinon le refus prêt
 * à renvoyer.
 *
 * La verification et l'empreinte salee vivent dorenavant dans `mgs-vps` : la
 * console ne lit plus `admin_security_phrases`. L'en-tete
 * `x-admin-security-phrase` et le cookie de session sont relayes tels quels ;
 * l'API verifie elle-meme la session, le code et le verrou. Les codes et les
 * statuts de refus sont identiques a ceux d'avant pour que les dialogues
 * n'aient pas a changer.
 *
 * L'appel se place APRÈS `requirePlatformPermission`, jamais avant : le refus
 * doit dire « confirme ton identite » a quelqu'un dont la session est deja
 * reconnue, et un visiteur sans session doit continuer a recevoir `401`.
 */
export async function exigerCodePersonnel(
  request: Request,
  _email: string,
): Promise<NextResponse | null> {
  let reponse: Response;
  try {
    reponse = await appelMgs("/v1/admin/security-phrase/verifier", {
      method: "POST",
      headers: entetesRelayes(request.headers),
    });
  } catch {
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }

  if (reponse.status === 204) return null;

  const corps = (await reponse.json().catch(() => null)) as
    | { error?: unknown }
    | null;
  const erreur = corps?.error;
  const objet =
    erreur && typeof erreur === "object"
      ? (erreur as { code?: unknown; message?: unknown })
      : null;
  const message =
    typeof objet?.message === "string" && objet.message.trim()
      ? objet.message
      : typeof erreur === "string" && erreur.trim()
        ? erreur
        : "La vérification de sécurité a refusé la demande.";
  const code = typeof objet?.code === "string" ? objet.code : undefined;

  return NextResponse.json(
    { error: message, ...(code ? { code } : {}) },
    { status: reponse.status, headers: { "cache-control": "no-store, private" } },
  );
}

/**
 * Garde historique conservée pour les routes existantes : les actions qu'elle
 * protégeait exigent maintenant le même code personnel que toutes les autres.
 */
export function exigerReauthentification(
  request: Request,
  email: string,
): Promise<NextResponse | null> {
  return exigerCodePersonnel(request, email);
}
