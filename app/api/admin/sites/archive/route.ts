import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Archivage, restauration et inventaire public d'un site.
 *
 * `mgs-vps` applique les couches de blocage Vercel, verifie chaque URL publique
 * et rend le compte-rendu. La console ne joint plus la base ni Vercel : elle
 * garde `sites.manage`, la confirmation par code personnel et relaie le corps
 * (`site_id`, `action`, `raison`, `commentaire`) sans le reecrire.
 *
 * L'inventaire GET alimente la confirmation de suspension
 * (`components/admin/suspension.tsx`) : la reponse doit conserver `{ urls }`.
 * Le POST doit conserver `public_access_verified` et `verification` pour que le
 * tableau de bord annonce un blocage reellement constate, jamais suppose.
 *
 * `vercel.deploy` reste exige ici : archiver ou restaurer change la protection
 * publique. Le controle est volontairement plus strict qu'avant pour un site
 * sans projet Vercel, afin de ne pas dependre d'une permission que l'API
 * devrait redecouvrir en lisant la base.
 */
export const maxDuration = 300;

const CHEMIN = "/v1/admin/sites/archive";

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.deploy")) {
    return NextResponse.json(
      { error: "Le rôle actuel ne peut pas modifier la protection publique Vercel." },
      { status: 403 },
    );
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: CHEMIN });
}
