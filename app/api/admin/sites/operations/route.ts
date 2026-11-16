import { NextResponse } from "next/server";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { derniereOperation, operationEnCours } from "@/lib/site-operations";

export const maxDuration = 15;

/**
 * Lecture seule : dernier etat de l'operation de cycle de vie d'un site
 * (etape par etape), pour la progression en direct et le bouton
 * « Reprendre » apres un echec. Le journal reste la reference durable.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const siteId = new URL(request.url).searchParams.get("site_id");
  if (!siteId || !/^[0-9a-f-]{36}$/i.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const [dernier, enCours] = await Promise.all([
    derniereOperation(admin, siteId),
    operationEnCours(admin, siteId),
  ]);

  const resume = (operation: typeof dernier) =>
    operation
      ? {
          id: operation.id,
          type: operation.type,
          status: operation.status,
          requested_by: operation.requested_by,
          raison: operation.raison,
          steps: operation.steps,
          verification: operation.verification,
          created_at: operation.created_at,
          started_at: operation.started_at,
          finished_at: operation.finished_at,
        }
      : null;

  return NextResponse.json({
    en_cours: resume(enCours),
    derniere: resume(dernier),
    reprise_possible: Boolean(
      dernier && dernier.site_id === siteId && ["failed", "partial"].includes(dernier.status)
        && dernier.type === "archiver",
    ),
  }, { headers: { "cache-control": "no-store, private" } });
}
