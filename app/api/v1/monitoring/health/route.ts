import { NextResponse } from "next/server";

import { autoriserCron } from "@/lib/cron-auth";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { verifierSanteGlobale } from "@/lib/monitoring/health-check";

/**
 * Endpoint de sante global de la plateforme.
 *
 * GET /api/v1/monitoring/health
 *
 * La lecture vient de `GET /health` sur mgs-vps (`base_mgs` distingue une
 * base tombee d'une API tombee). Aucune lecture Supabase n'est faite ici :
 * ni la table `sites`, ni la file de jobs historique, ni les variables de
 * prestataires de la console, qui vivent desormais chez mgs-vps.
 */
export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    const autorisation = await requirePlatformPermission(request, "security.view");
    if ("response" in autorisation) return autorisation.response;
  }

  const sante = await verifierSanteGlobale();

  const statusHttp = sante.statut === "panne" ? 503 : 200;

  return NextResponse.json(sante, {
    status: statusHttp,
    headers: { "Cache-Control": "no-store" },
  });
}
