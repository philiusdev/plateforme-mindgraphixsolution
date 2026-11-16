import { NextResponse } from "next/server";

import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";
import { listerClesApi } from "@/lib/api-keys";

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

/**
 * GET /api/v1/sites/keys
 *
 * Liste plate des cles API (actives comme revoquees), tous espaces
 * confondus : la console s'en sert pour montrer l'etat des cles sans ouvrir
 * la base. Permission exigee : `billing.view` ou `sites.view`.
 *
 * Le hash de la cle n'est jamais renvoye ; le prefixe public suffit a
 * reconnaitre une cle.
 */
export async function GET(request: Request) {
  const autorisation = await requirePlatformAdmin(request, "read_only");
  if ("response" in autorisation) return autorisation.response;
  if (
    !roleAutorisePermission(autorisation.role, "billing.view") &&
    !roleAutorisePermission(autorisation.role, "sites.view")
  ) {
    return NextResponse.json(
      { error: "Droits insuffisants : cette liste exige le rôle « billing.view » ou « sites.view »." },
      { status: 403, headers: SANS_CACHE },
    );
  }

  const supabase = getAdminClient();
  const { cles, error } = await listerClesApi(supabase);
  if (error) {
    return NextResponse.json(
      { error: "Impossible de lire les clés API." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  return NextResponse.json({ cles }, { headers: SANS_CACHE });
}
