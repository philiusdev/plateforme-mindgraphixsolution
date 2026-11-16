import { NextResponse } from "next/server";

import { evaluerAncienneteCleApi, listerClesApi } from "@/lib/api-keys";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const ENTETES = { "Cache-Control": "no-store, private" } as const;

/**
 * GET /api/admin/securite/cles-api
 *
 * Liste les cles API des sites pour la console (owner et administrateur
 * uniquement) : site concerne, etat, dernier usage, compteur d'appels et
 * anciennete de la cle. Aucune empreinte n'est renvoyee — le prefixe public
 * suffit a reconnaitre une cle, la lecture n'est pas journalisee (un GET
 * n'ecrit pas dans le journal d'audit).
 */
export async function GET(request: Request) {
  const autorisation = await requirePlatformAdmin(request, "administrator");
  if ("response" in autorisation) {
    autorisation.response.headers.set("cache-control", "no-store, private");
    return autorisation.response;
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return NextResponse.json(
      { error: "Le centre de sécurité n’est pas configuré sur ce déploiement." },
      { status: 503, headers: ENTETES },
    );
  }

  const { cles, error } = await listerClesApi(admin);
  if (error) {
    return NextResponse.json(
      { error: "Les clés API sont momentanément indisponibles." },
      { status: 503, headers: ENTETES },
    );
  }

  const maintenant = Date.now();
  return NextResponse.json({
    cles: cles.map((cle) => ({
      id: cle.id,
      siteId: cle.siteId,
      tenantId: cle.tenantId,
      siteName: cle.siteName,
      label: cle.label,
      prefixe: cle.prefixe,
      active: cle.active,
      statut: cle.active ? "active" : "revoquee",
      lastUsedAt: cle.lastUsedAt,
      compteurUtilisation: cle.compteurUtilisation,
      createdAt: cle.createdAt,
      revokedAt: cle.revokedAt,
      anciennete: evaluerAncienneteCleApi(cle.createdAt, maintenant),
    })),
    portee: "Les clés sont listées avec leur préfixe public uniquement ; aucune empreinte n’est sélectionnée ni renvoyée.",
  }, { headers: ENTETES });
}
