import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Editeur de code d'un site : compatibilite de chemin avec les sous-routes
 * `code/tree` et `code/file`, qui sont les relais canoniques.
 *
 * Les gardes sont celles d'origine, conservees a l'identique : lecture
 * `development.view` + role `github.view` ; ecriture `development.edit` +
 * roles `github.manage` et `development.edit`, plus confirmation par code
 * personnel en `PUT`. Les anciens parametres `branch`/`path` sont traduits
 * vers `ref`/`path` du contrat porte par `mgs-vps` (`code/tree` sans
 * `path`, `code/file` avec) ; les reponses sont celles de l'API, pas les
 * anciennes formes dossier/liste de la console.
 *
 * `POST` refuse explicitement en 501 `FONCTION_NON_PORTEE` : les anciennes
 * actions (creation de branche, commit groupe, renommage, suppression,
 * creation/fusion de pull request) n'ont pas d'equivalent dans le nouveau
 * contrat. L'enregistrement d'un fichier y cree lui-meme une branche
 * dediee et une pull request ; la fusion reste une decision sur GitHub.
 * Aucun faux succes : un `POST` ne modifie rien.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

function siteInvalide(siteId: string): NextResponse | null {
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès au dépôt refusé." }, { status: 403 });
  }

  const { siteId } = await context.params;
  const invalide = siteInvalide(siteId);
  if (invalide) return invalide;

  const search = new URL(request.url).searchParams;
  const ref = search.get("ref") ?? search.get("branch");
  const path = search.get("path");
  if (path) {
    const query = new URLSearchParams({ path });
    if (ref) query.set("ref", ref);
    return proxyAdmin(request, {
      chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/code/file`,
      search: `?${query.toString()}`,
    });
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/code/tree`,
    search: ref ? `?ref=${encodeURIComponent(ref)}` : "",
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.manage") ||
    !roleAutorisePermission(authorization.role, "development.edit")
  ) {
    return NextResponse.json({ error: "La création de branches de développement est interdite." }, { status: 403 });
  }

  const invalide = siteInvalide((await context.params).siteId);
  if (invalide) return invalide;

  return NextResponse.json(
    {
      error:
        "Cette action n’est plus portée par le service d’administration : l’enregistrement d’un fichier crée une branche dédiée et une pull request (PUT .../code/file), la fusion se fait sur GitHub.",
      code: "FONCTION_NON_PORTEE",
    },
    { status: 501, headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.manage") ||
    !roleAutorisePermission(authorization.role, "development.edit")
  ) {
    return NextResponse.json({ error: "La modification de fichiers est interdite." }, { status: 403 });
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await context.params;
  const invalide = siteInvalide(siteId);
  if (invalide) return invalide;

  // Seuls les champs du contrat sont relayes : un ancien corps
  // `{ path, branch, content, sha, message }` perd `branch` et `sha` —
  // le service cree sa branche dediee depuis la branche par defaut.
  // Le contenu n'est jamais journalise : il transite dans ce seul corps.
  const corps = (await request.json().catch(() => null)) as {
    path?: unknown;
    content?: unknown;
    message?: unknown;
    ref?: unknown;
  } | null;
  if (
    !corps ||
    typeof corps.path !== "string" || !corps.path ||
    typeof corps.content !== "string" ||
    typeof corps.message !== "string" || !corps.message.trim()
  ) {
    return NextResponse.json(
      { error: "Chemin, contenu et message de commit sont requis." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/code/file`,
    method: "PUT",
    body: JSON.stringify({
      path: corps.path,
      content: corps.content,
      message: corps.message,
      ...(typeof corps.ref === "string" && corps.ref ? { ref: corps.ref } : {}),
    }),
  });
}
