import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  ErreurVercel,
  supprimerDomaineProjet,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Retrait d'un domaine personnalise d'un site.
 *
 * Le DNS n'est pas touche : le domaine cesse de pointer vers ce projet, ce
 * qui est reversible. Le code personnel est exige, comme pour les autres
 * operations de routage public.
 */

export const maxDuration = 60;

const DOMAINE_ECART = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const paramsSchema = z.object({
  siteId: z.string().uuid(),
  domaine: z.string().trim().toLowerCase().regex(DOMAINE_ECART, "Domaine invalide."),
});

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ siteId: string; domaine: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Domaine invalide." }, 400);

  const chargement = await chargerSiteVercel(parsed.data.siteId);
  if (estErreurChargement(chargement)) return chargement.response;
  const admin = getAdminClient();

  const acces = { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId };
  try {
    await supprimerDomaineProjet(chargement.site.vercelProjectId, acces, parsed.data.domaine);

    await journaliserAction(admin, authorization.email, {
      action: "domaine_projet_retire",
      cible: "sites",
      cible_id: parsed.data.siteId,
      avant: { domaine: parsed.data.domaine },
      apres: null,
      detail: { site_name: chargement.site.name, projet: chargement.site.vercelProjectId },
    });

    return reponse({ ok: true });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, 502);
    }
    console.error("[mgs-domaines] Retrait du domaine impossible.", erreur);
    return reponse({ error: "Le retrait du domaine a échoué." }, 503);
  }
}
