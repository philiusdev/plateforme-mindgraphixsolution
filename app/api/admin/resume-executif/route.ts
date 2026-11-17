import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

export const maxDuration = 30;

const ENTETES = { "cache-control": "no-store, private" };

const kpiSchema = z.object({
  boutiques: z.record(z.string(), z.object({
    commandes: z.coerce.number().int().nonnegative(),
    revenus: z.coerce.number().nonnegative(),
  })),
  global: z.object({
    commandes: z.coerce.number().int().nonnegative(),
    revenus: z.coerce.number().nonnegative(),
    clients: z.coerce.number().int().nonnegative(),
    ventes_payees: z.coerce.number().int().nonnegative(),
  }),
});

/**
 * GET /api/admin/resume-executif — KPIs agregés du centre.
 *
 * Paramètre : boutique=<slug> pour restreindre à un seul magasin
 * (utile dans la fiche du site).
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) {
    return authorization.response;
  }

  const url = new URL(request.url);
  const boutiqueFiltre = url.searchParams.get("boutique");

  const admin = getAdminClient();
  const { data, error } = await admin.rpc("kpi_plateforme");
  if (error) {
    console.error("[mgs-exec] KPIs illisibles.", error.message);
    return NextResponse.json({ error: "Les indicateurs sont momentanément indisponibles." }, { status: 503, headers: ENTETES });
  }

  const parsed = kpiSchema.safeParse(data);
  if (!parsed.success) {
    console.error("[mgs-exec] KPI invalide.", parsed.error.issues);
    return NextResponse.json({ error: "Les indicateurs sont incohérents." }, { status: 503, headers: ENTETES });
  }

  const kpi = parsed.data;
  const boutiques: Record<string, { commandes: number; revenus: number }> = {};
  if (typeof boutiqueFiltre === "string") {
    const trouve = kpi.boutiques[boutiqueFiltre];
    if (trouve) boutiques[boutiqueFiltre] = trouve;
  } else {
    Object.assign(boutiques, kpi.boutiques);
  }
  const commandes = Object.values(boutiques).reduce((acc, b) => acc + b.commandes, 0);
  const revenus = Object.values(boutiques).reduce((acc, b) => acc + b.revenus, 0);
  const v = kpi.global.ventes_payees;
  const clients = kpi.global.clients;

  return NextResponse.json({
    global: {
      commandes,
      revenus,
      ventes_payees: boutiqueFiltre ? 0 : v,
      clients: boutiqueFiltre ? 0 : clients,
      panier_moyen: commandes > 0 ? Math.round(revenus / commandes) : 0,
    },
    boutiques,
  }, { headers: ENTETES });
}
