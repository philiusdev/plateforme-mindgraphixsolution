import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  ErreurVercel,
  annulerDeploiement,
  lireDeploiement,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Annule un deploiement en cours d'un site (mise en file, initialisation ou
 * construction). L'action est IRREVERSIBLE : le build est stoppe, il ne peut
 * pas etre repris — il faudra un nouveau push ou un redeploiement.
 *
 * Le verification du projet est identique a celle du retablissement : l'appel
 * vise le projet du site, jamais un deploiement arbitraire.
 */

export const maxDuration = 60;

const ANNULABLES = new Set(["QUEUED", "INITIALIZING", "BUILDING"]);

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
  const authorization = await requirePlatformPermission(request, "vercel.deploy");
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
      return reponse({ error: "Déploiement introuvable (ou d’un autre projet) ; rien à annuler." }, 404);
    }
    if (deploiement.projectId !== site.vercelProjectId) {
      return reponse({
        error: "Ce déploiement n’appartient pas au projet Vercel de ce site. Annulation refusée.",
      }, 409);
    }

    const annulation = await annulerDeploiement(deploiement.id, acces);
    const etat = annulation.readyState ?? deploiement.readyState;
    if (etat && !ANNULABLES.has(etat) && etat !== "CANCELED") {
      console.error("[mgs-cancel] Vercel n’a pas confirmé l’annulation.", { etat });
      return reponse({ error: `Vercel indique l’état ${etat} ; l’annulation n’est peut-être pas effective.` }, 502);
    }

    await journaliserAction(admin, authorization.email, {
      action: "deploiement_annule",
      cible: "sites",
      cible_id: site.id,
      avant: { deployment_id: deploiement.id, state: deploiement.readyState },
      apres: { deployment_id: deploiement.id, state: etat ?? "CANCELED" },
      detail: { site_name: site.name, projet: site.vercelProjectId },
    });

    return reponse({ ok: true, deployment_id: deploiement.id, ready_state: etat });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      console.error("[mgs-cancel] Vercel a refusé.", { statut: erreur.statut, message: erreur.message });
      return reponse({ error: erreur.message }, erreur.statut === 400 ? 409 : 502);
    }
    console.error("[mgs-cancel] Annulation impossible.", erreur);
    return reponse({ error: "L’annulation du déploiement a échoué." }, 503);
  }
}
