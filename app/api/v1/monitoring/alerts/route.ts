import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { listerAlertesNonResolues } from "@/lib/monitoring/alerter";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * API des alertes de monitoring.
 *
 * GET : liste les alertes non résolues.
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const supabase = getAdminClient();
  const { alertes, error } = await listerAlertesNonResolues(supabase);
  if (error) {
    return NextResponse.json({ error: "Impossible de lister les alertes." }, { status: 500 });
  }

  return NextResponse.json({ alertes, total: alertes.length });
}