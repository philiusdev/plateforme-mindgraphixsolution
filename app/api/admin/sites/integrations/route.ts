import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Etat des integrations d'un site (GitHub, Vercel, pagination des
 * deploiements) pour la fiche et l'onglet developpement.
 *
 * `mgs-vps` agrege les fournisseurs et rend la meme forme qu'avant
 * (`{ site, github, vercel, limitations, hebergement }`, et `{ vercel }`
 * seul quand `deployments_until` est present). La console garde
 * `development.view` et les roles `github.view` + `vercel.view`.
 *
 * Ecarts connus a confirmer cote API : le bloc `supabase` (compteurs du
 * projet partage, latence) et les champs `limitations` / `hebergement` ne
 * sont plus calcules ici — aucun n'est invente par la console. Tant que
 * l'API ne les renvoie pas, `fiche-site.tsx` degrade en `null` mais
 * `panneau-developpement.tsx` lit `integration.supabase.counts` sans
 * garde optionnelle sur `supabase` lui-meme.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.view") ||
    !roleAutorisePermission(authorization.role, "vercel.view")
  ) {
    return NextResponse.json({ error: "Accès GitHub/Vercel refusé." }, { status: 403 });
  }

  return proxyAdmin(request, {
    chemin: "/v1/admin/sites/integrations",
    search: new URL(request.url).search,
  });
}
