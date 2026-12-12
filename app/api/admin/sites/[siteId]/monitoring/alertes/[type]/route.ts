import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Acquittement d'une alerte de monitoring d'un site.
 *
 * `PATCH /v1/admin/sites/:siteId/monitoring/alertes/:type` cote mgs-vps :
 * acquittement idempotent, l'alerte reste dans le monitoring avec son etat
 * acquitte et sa date. Le parametre `type` est borne ici (non vide,
 * longueur limitee) puis encode dans le chemin relaie.
 *
 * Gardes, dans l'ordre des routes sensibles voisines (paiements, code) :
 * origine fiable, permission `sites.manage`, puis confirmation par code
 * personnel (`exigerReauthentification`, rejeu cote navigateur par
 * `fetchAvecReauthentification`). Le corps n'est pas lu ici.
 */
export const maxDuration = 30;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;
const LONGUEUR_MAX_TYPE_ALERTE = 100;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ siteId: string; type: string }> },
) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, type } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  if (!type.trim() || type.length > LONGUEUR_MAX_TYPE_ALERTE) {
    return NextResponse.json({ error: "Type d’alerte invalide." }, { status: 400 });
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/monitoring/alertes/${encodeURIComponent(type)}`,
  });
}
