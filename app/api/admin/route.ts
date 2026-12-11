import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export const maxDuration = 60;

/**
 * Tableau de bord de la console.
 *
 * `mgs-vps` sert les sections demandees (`?sections=`), applique les
 * permissions par section, borne la pagination et renvoie le niveau de la
 * session. La console ne lit plus aucune table Supabase pour cet ecran.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin",
    search: new URL(request.url).search,
  });
}

/**
 * Mutations du tableau de bord (site, espace, demande, ticket, offre,
 * abonnement, facture, annonce).
 *
 * Le diagnostic d'action destructrice, la session fraiche, le verrouillage du
 * dernier administrateur, la transaction et le journal vivent dans `mgs-vps`.
 */
export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin" });
}

/**
 * Creations du tableau de bord (annonce, offre, nomination de membre,
 * abonnement sans identifiant) : meme relais que PATCH. Sans cet export,
 * Next repond 405 aux POST authentifies alors que mgs sait traiter la
 * creation (gardes par kind cote API).
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin" });
}

/**
 * Suppressions du tableau de bord (devis, lead, ticket supprimes par le
 * diagnostic d'action destructrice) : meme relais que PATCH.
 */
export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin" });
}
