import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Suppression definitive d'un site ou d'un espace client.
 *
 * La verification d'archivage, la suppression GitHub/Vercel, le detachement
 * des donnees et la progression (`etapes`, `site_supprime`) sont faits par
 * `mgs-vps`. La console garde les deux verrous qui comptent pour elle : la
 * permission `sites.manage`, reservee au proprietaire pour cette action, et la
 * confirmation par code personnel.
 *
 * Aucun `delete()` Supabase, aucun jeton fournisseur lu ici : le corps
 * (`site_id`, `confirmation`, `portee`, options) part tel quel vers l'API.
 */
export const maxDuration = 300;

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;
  if (authorization.role !== "owner") {
    return NextResponse.json(
      { error: "Seul le propriétaire peut supprimer définitivement un site ou un espace client." },
      { status: 403 },
    );
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/sites/suppression" });
}
