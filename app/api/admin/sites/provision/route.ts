import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { sanitiserReponseProvision } from "@/lib/admin-site-provision-response";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Catalogue et provisionnement d'un site client.
 *
 * Le catalogue, la creation du client, du depot GitHub et du projet Vercel
 * vivent desormais dans `mgs-vps`. La console garde ses permissions, sa
 * confirmation par code personnel et relaie le corps tel quel : la validation
 * et les codes 400/409/503 sont ceux de l'API, pas une seconde copie locale.
 *
 * `existing_github_repository` reste soumis a `github.manage` dans la console,
 * comme avant : le role qui provisionne ne doit pas rattacher un depot
 * existant sans cette permission.
 */
const CHEMIN = "/v1/admin/sites/provision";
const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur);
}

function demandeDepotExistant(corps: string): boolean {
  if (!corps) return false;
  try {
    const valeur = JSON.parse(corps) as { existing_github_repository?: unknown };
    return typeof valeur?.existing_github_repository === "string" &&
      valeur.existing_github_repository.trim().length > 0;
  } catch {
    // Un corps illisible part vers l'API : c'est elle qui rend le 400.
    return false;
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.provision");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return NextResponse.json(
      { error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" },
      { status: 403 },
    );
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const corps = await request.text();
  if (demandeDepotExistant(corps) && !roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json(
      { error: "Votre rôle ne permet pas de rattacher un dépôt GitHub." },
      { status: 403 },
    );
  }

  const provisionnement = await proxyAdmin(request, { chemin: CHEMIN, body: corps });
  if (!provisionnement.ok) return provisionnement;

  const resultat = await provisionnement.json().catch(() => null) as unknown;
  if (!estObjet(resultat) || typeof resultat.site_id !== "string" || !SITE_ID_ECART.test(resultat.site_id)) {
    return NextResponse.json(
      { error: "La réponse de création du site est invalide.", code: "REPONSE_PROVISIONNEMENT_INVALIDE" },
      { status: 502 },
    );
  }

  // Le CMS fournit le type réellement enregistré et les capacités résolues.
  // Le sanitiseur n'expose que les champs nécessaires à l'écran de succès.
  const reponseCms = await proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(resultat.site_id)}/cms`,
    method: "GET",
  });
  const donneesCms = await reponseCms.json().catch(() => null) as unknown;
  const siteCms = estObjet(donneesCms) && estObjet(donneesCms.site) ? donneesCms.site : null;
  const capabilities =
    reponseCms.ok && estObjet(donneesCms) && estObjet(donneesCms.capabilities)
      ? donneesCms.capabilities
      : null;
  const erreurCms = estObjet(donneesCms) && typeof donneesCms.code === "string"
    ? donneesCms.code
    : null;
  const reponse = sanitiserReponseProvision(resultat, {
    siteType: siteCms?.site_type,
    capabilities,
    errorCode: erreurCms,
  });
  if (!reponse) {
    return NextResponse.json(
      { error: "La réponse de création du site est invalide.", code: "REPONSE_PROVISIONNEMENT_INVALIDE" },
      { status: 502 },
    );
  }

  const entetes = new Headers({ "Cache-Control": "no-store, private" });

  return Response.json(reponse, { status: provisionnement.status, headers: entetes });
}
