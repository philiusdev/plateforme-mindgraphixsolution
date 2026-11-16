import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  ErreurVercel,
  lireDeploiement,
  promouvoirDeploiementProduction,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Retablir la production sur un deploiement existant d'un site.
 *
 * C'est l'equivalent du bouton « Promote to Production » de Vercel : AUCUN
 * rebuild n'est declenche, Vercel repinte les alias de production vers le
 * deploiement choisi. C'est l'outil de rollback : une version passee READY
 * redevient immediatement la version servie.
 *
 * Garde-fous : `production.deploy` (proprietaire), code personnel, et la
 * verification que le deploiement vise appartient bien AU MEME projet, est une
 * READY de PRODUCTION — jamais un deploiement d'un autre projet ou d'une autre
 * cible. Le delta exact a retablir est journalise.
 */

export const maxDuration = 60;

const paramsSchema = z.object({
  siteId: z.string().uuid(),
  deploymentId: z.string().regex(/^dpl_[A-Za-z0-9]{10,60}$/, "Identifiant de déploiement invalide."),
});

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string; deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "production.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Paramètres invalides." }, 400);

  const chargement = await chargerSiteVercel(parsed.data.siteId);
  if (estErreurChargement(chargement)) return chargement.response;
  const { site } = chargement;
  const admin = getAdminClient();

  const acces = { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId };
  try {
    const deploiement = await lireDeploiement(parsed.data.deploymentId, acces);
    if (!deploiement) {
      return reponse({ error: "Déploiement introuvable (ou d’un autre projet) ; rien à rétablir." }, 404);
    }
    if (deploiement.projectId !== site.vercelProjectId) {
      return reponse({
        error: "Ce déploiement n’appartient pas au projet Vercel de ce site. Rétablissement refusé.",
      }, 409);
    }
    if (deploiement.target !== "production") {
      return reponse({
        error: "Seuls les déploiements de production peuvent être rétablis en production.",
      }, 409);
    }
    if (deploiement.readyState !== "READY") {
      return reponse({
        error: `Ce déploiement est dans l’état ${deploiement.readyState ?? "inconnu"} ; il doit être READY pour être rétabli.`,
      }, 409);
    }

    await promouvoirDeploiementProduction(site.vercelProjectId, deploiement.id, acces);

    await journaliserAction(admin, authorization.email, {
      action: "production_retablie_sur_deploiement",
      cible: "sites",
      cible_id: site.id,
      avant: { target: "production" },
      apres: { deployment_id: deploiement.id },
      detail: { site_name: site.name, projet: site.vercelProjectId },
    });

    return reponse({ ok: true, deployment_id: deploiement.id });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      console.error("[mgs-promote] Vercel a refusé.", { statut: erreur.statut, message: erreur.message });
      // 409 = déjà la version en production (Vercel en fournit la raison) ; 410 = déploiement disparu.
      const statut = erreur.statut === 409 || erreur.statut === 410 || erreur.statut === 404 ? erreur.statut : 502;
      return reponse({ error: erreur.message }, statut);
    }
    console.error("[mgs-promote] Rétablissement impossible.", erreur);
    return reponse({ error: "Le rétablissement de la production a échoué." }, 503);
  }
}
