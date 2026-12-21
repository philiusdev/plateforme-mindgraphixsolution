import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { validerEntitlementsCms } from "@/lib/cms-entitlements";
import { z } from "zod";

const schemaEntitlementsCms = z.strictObject({
  modules: z.array(z.enum([
    "pages", "seo", "medias", "catalogue", "commandes",
    "reglages_boutique", "reglages_application",
  ])),
  limits: z.strictObject({
    pages: z.number().finite().nonnegative().optional(),
    produits: z.number().finite().nonnegative().optional(),
    medias_mo: z.number().finite().nonnegative().optional(),
  }),
});

/**
 * Formules d'abonnement : lecture du catalogue et écriture des tarifs.
 *
 * Les bornes, la troncature et les règles de prix sont désormais calculées par
 * `mgs-vps`. La console ne lit plus la table des formules et ne peut plus
 * modifier un tarif sans permission `billing.manage` ni confirmation par code
 * personnel.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "billing.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/agency/formules" });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "billing.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const corps = await request.clone().json().catch(() => null);
  if (corps && typeof corps === "object") {
    const kind = (corps as Record<string, unknown>).kind;
    if (kind === "formule_creer" || kind === "formule_modifier") {
      const entitlements = (corps as Record<string, unknown>).cms_entitlements;
      const validationPure = validerEntitlementsCms(entitlements);
      const validation = schemaEntitlementsCms.safeParse(entitlements);
      if (!validationPure.ok || !validation.success) {
        return Response.json(
          { error: { code: "VALIDATION", message: "Les droits CMS ou leurs limites sont invalides.", details: { champ: "cms_entitlements" } } },
          { status: 400 },
        );
      }
    }
  }

  return proxyAdmin(request, { chemin: "/v1/admin/agency/formules" });
}
