import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { appelMgs, entetesRelayes } from "@/lib/mgs-api/server";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Instantane d'administration Royal Shop depuis la fiche du site.
 *
 * `mgs-vps` rend produits, commandes et preuves en une reponse
 * (`GET /v1/royal-shop/admin/snapshot?tenantId=`), mais exige l'identifiant
 * d'espace alors que la fiche ne connait que son slug : la console le
 * resout serveur, par la liste des espaces accessibles au compte connecte
 * (`GET /v1/tenants`), et ne renvoie jamais cet identifiant au navigateur.
 * Un slug absent de cette liste est un 404 explicite, pas un tenant devine.
 *
 * Lecture : permission `sites.view`, comme la fiche. L'acces tenant
 * (administrateur plateforme ou membre) reste verifie par `mgs-vps`.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const slug = new URL(request.url).searchParams.get("slug");
  if (slug !== "royal-shop") {
    return NextResponse.json(
      { error: "L’instantané de boutique ne concerne que royal-shop ; les autres boutiques passent par leurs routes produits/commandes." },
      { status: 400 },
    );
  }

  let tenantId: string | null = null;
  try {
    const reponse = await appelMgs("/v1/tenants", {
      method: "GET",
      headers: entetesRelayes(request.headers),
    });
    const corps = (await reponse.json().catch(() => null)) as
      | { id?: unknown; slug?: unknown }[]
      | null;
    if (reponse.ok && Array.isArray(corps)) {
      tenantId =
        corps.find((tenant) => tenant.slug === slug && typeof tenant.id === "string")?.id as
          | string
          | undefined ?? null;
    }
  } catch {
    return NextResponse.json(
      { error: "Le service d’administration est temporairement indisponible." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (!tenantId) {
    return NextResponse.json(
      { error: "Espace boutique introuvable pour ce compte." },
      { status: 404, headers: { "cache-control": "no-store, private" } },
    );
  }

  return proxyAdmin(request, {
    chemin: "/v1/royal-shop/admin/snapshot",
    search: `?tenantId=${encodeURIComponent(tenantId)}`,
  });
}
