import { NextResponse } from "next/server";

import { getAdminClient } from "@/lib/supabase-admin";
import { jetonsSite, type JetonsSite } from "@/lib/comptes-fournisseurs";

/**
 * Chargement partagé d'un site et de ses jetons fournisseurs pour les
 * opérations d'hébergement (variables d'environnement, domaines, redéploiement).
 *
 * La lecture du site et la résolution des jetons ne disent rien, et c'est
 * voulu : c'est la route qui décide quelle permission y est rattachée.
 */

export type SiteRelie = {
  site: { id: string; name: string; vercelProjectId: string };
  jetons: JetonsSite;
};

export type ErreurChargementSite = { response: NextResponse };

export async function chargerSiteVercel(siteId: string): Promise<SiteRelie | ErreurChargementSite> {
  const admin = getAdminClient();
  const { data: site, error } = await admin
    .from("sites")
    .select("id,name,vercel_project_id")
    .eq("id", siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-hebergement] Lecture du site impossible.", error.message);
    return { response: NextResponse.json({ error: "La fiche du site est indisponible." }, { status: 503 }) };
  }
  if (!site) {
    return { response: NextResponse.json({ error: "Site introuvable." }, { status: 404 }) };
  }
  if (typeof site.vercel_project_id !== "string" || !site.vercel_project_id) {
    return {
      response: NextResponse.json(
        { error: "Aucun projet Vercel n’est relié à ce site." },
        { status: 409 },
      ),
    };
  }
  const jetons = await jetonsSite(site.id);
  if (!jetons.vercelToken) {
    return {
      response: NextResponse.json(
        { error: jetons.erreur ?? "L’intégration Vercel n’est pas configurée côté serveur." },
        { status: 503 },
      ),
    };
  }
  return {
    site: { id: site.id, name: site.name, vercelProjectId: site.vercel_project_id },
    jetons,
  };
}

export function estErreurChargement(chargement: SiteRelie | ErreurChargementSite): chargement is ErreurChargementSite {
  return "response" in chargement;
}
