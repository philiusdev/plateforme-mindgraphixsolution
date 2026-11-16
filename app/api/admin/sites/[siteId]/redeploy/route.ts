import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  ErreurVercel,
  lireDernierDeploiementProduction,
  lireNomProjetVercel,
  redeploiementProduction,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Redeploiement de production d'un site client, depuis la console.
 *
 * Le redeploiement reconstruit EXACTEMENT le dernier deploiement de
 * production READY de ce site, avec la configuration courante du projet :
 * c'est ce que le bouton « Redeploy » du tableau de bord Vercel fait, et c'est
 * le seul geste sur quand la cause d'un echec est en amont (variable
 * d'environnement qui vient de changer, dependance externe, cache).
 *
 * Il ne publie PAS un nouveau code : un commit reste la seule facon de
 * changer ce qui est construit. Vercel deduplique les deploiements identiques ;
 * `forceNew=1` force une construction reelle.
 */

export const maxDuration = 60;

const paramsSchema = z.object({ siteId: z.string().uuid() });

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Site invalide." }, 400);

  const admin = getAdminClient();
  const chargement = await chargerSiteVercel(parsed.data.siteId);
  if (estErreurChargement(chargement)) return chargement.response;
  const { site } = chargement;
  const acces = { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId };

  try {
    // Les deux lectures sont independantes (meme projet, aucun lien entre
    // elles) : elles partent ensemble. `allSettled`, jamais `all` — une
    // lecture en echec ne doit pas masquer l'autre, et chaque erreur garde son
    // message propre (404 introuvable / 409 rien a redeployer).
    const [resultatNom, resultatDernier] = await Promise.allSettled([
      lireNomProjetVercel(site.vercelProjectId, acces),
      lireDernierDeploiementProduction(site.vercelProjectId, acces),
    ]);
    if (resultatNom.status === "rejected") {
      throw resultatNom.reason;
    }
    const nomProjet = resultatNom.value;
    if (!nomProjet) {
      return reponse({ error: "Le projet Vercel relié est introuvable ou inaccessible." }, 404);
    }
    if (resultatDernier.status === "rejected") {
      throw resultatDernier.reason;
    }
    const dernier = resultatDernier.value;
    if (!dernier) {
      return reponse({
        error: "Aucun déploiement de production READY n’a été trouvé pour ce projet ; rien à redéployer.",
      }, 409);
    }
    const deploiement = await redeploiementProduction(site.vercelProjectId, nomProjet, dernier.id, acces);

    await journaliserAction(admin, authorization.email, {
      action: "site_redeploie_production",
      cible: "sites",
      cible_id: site.id,
      avant: { deployment_id: dernier.id, ready_state: dernier.readyState },
      apres: { deployment_id: deploiement.id, ready_state: deploiement.readyState, cible: "production" },
      detail: { site_name: site.name, projet: site.vercelProjectId },
    });

    return reponse({
      deployment: deploiement,
      redeployed_from: dernier.id,
    }, 201);
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      console.error("[mgs-redeploy] Vercel a refusé.", { statut: erreur.statut, message: erreur.message });
      return reponse({ error: erreur.message }, erreur.statut === 409 ? 409 : 502);
    }
    console.error("[mgs-redeploy] Redéploiement impossible.", erreur);
    return reponse({ error: "Le redéploiement Vercel a échoué." }, 503);
  }
}
