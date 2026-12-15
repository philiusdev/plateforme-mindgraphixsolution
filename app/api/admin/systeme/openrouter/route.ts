import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Reglage de la cle OpenRouter de l'assistant IA de l'editeur, depuis la console.
 *
 * `mgs-vps` garde le secret : il ne renvoie jamais la cle, seulement un masque
 * (`apercu`), le modele courant et la source (`centre`, `environnement` ou
 * `aucune`). La console relaie tel quel, sans lire ni journaliser le corps :
 * le GET exige `security.view` comme le relais systeme, le PUT et le DELETE
 * (rotation ou effacement de la cle du centre, repli sur l'environnement)
 * exigent `platform_admins.manage`, c'est-a-dire le proprietaire seul, en plus
 * des gardes proprietaire et TOTP appliquees cote API. Une cle invalide est
 * refusee par `mgs-vps` (400) et rien n'est stocke.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/systeme/openrouter",
    search: new URL(request.url).search,
  });
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, {
    chemin: "/v1/admin/systeme/openrouter",
  });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, {
    chemin: "/v1/admin/systeme/openrouter",
  });
}
