import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

export const maxDuration = 30;

const ENTETES = { "cache-control": "no-store, private" };

const presenceSchema = z.object({
  actifs_5min: z.coerce.number().int().nonnegative(),
  actifs_60min: z.coerce.number().int().nonnegative(),
  uniques_30j: z.coerce.number().int().nonnegative(),
  connexions_30j: z.coerce.number().int().nonnegative(),
  sites_joignables: z.coerce.number().int().nonnegative(),
  sites_total: z.coerce.number().int().nonnegative(),
});

/**
 * GET /api/admin/resume-executif
 *
 * Aperçu de la présence client agrégée — aucune donnée nominale.
 * Seule la voûte de statistiques est lue (customer_activity).
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) {
    return authorization.response;
  }

  const admin = getAdminClient();
  const { data, error } = await admin.rpc("presence_plateforme");
  if (error) {
    console.error("[mgs-exec] Présence illisible.", error.message);
    return NextResponse.json({ error: "Les indicateurs sont momentanément indisponibles." }, { status: 503, headers: ENTETES });
  }

  const parsed = presenceSchema.safeParse(data);
  if (!parsed.success) {
    console.error("[mgs-exec] Présence invalide.", parsed.error.issues);
    return NextResponse.json({ error: "Les indicateurs sont incohérents." }, { status: 503, headers: ENTETES });
  }

  return NextResponse.json(parsed.data, { headers: ENTETES });
}
