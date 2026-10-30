import { NextResponse } from "next/server";

import { autoriserCron } from "@/lib/cron-auth";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { verifierSanteGlobale } from "@/lib/monitoring/health-check";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Endpoint de santé global de la plateforme.
 *
 * GET /api/v1/monitoring/health
 *
 * Retourne le statut de tous les composants critiques (base, auth, jobs,
 * notifications) avec un statut global agrégé.
 */
export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    const autorisation = await requirePlatformPermission(request, "security.view");
    if ("response" in autorisation) return autorisation.response;
  }

  const supabase = getAdminClient();
  const sante = await verifierSanteGlobale(supabase);

  const statusHttp = sante.statut === "panne" ? 503 : sante.statut === "degrade" ? 200 : 200;

  return NextResponse.json(sante, {
    status: statusHttp,
    headers: { "Cache-Control": "no-store" },
  });
}