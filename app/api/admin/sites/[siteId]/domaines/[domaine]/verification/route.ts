import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  ErreurVercel,
  verifierDomaineProjet,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Relance la vérification d'un domaine personnalisé : Vercel re-contrôle les
 * enregistrements DNS ou le challenge TXT. Opération idempotente, lecture +
 * contrôle — ouverte à `vercel.view`.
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string; domaine: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.view");
  if ("response" in authorization) return authorization.response;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Domaine invalide." }, 400);

  const chargement = await chargerSiteVercel(parsed.data.siteId);
  if (estErreurChargement(chargement)) return chargement.response;
  const admin = getAdminClient();

  const acces = { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId };
  try {
    const resultat = await verifierDomaineProjet(chargement.site.vercelProjectId, acces, parsed.data.domaine);

    await journaliserAction(admin, authorization.email, {
      action: "domaine_projet_verifie",
      cible: "sites",
      cible_id: parsed.data.siteId,
      avant: { domaine: parsed.data.domaine },
      apres: { domaine: parsed.data.domaine, verifie: resultat.verified },
      detail: { site_name: chargement.site.name, projet: chargement.site.vercelProjectId },
    });

    return reponse(resultat);
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, 502);
    }
    console.error("[mgs-domaines] Vérification du domaine impossible.", erreur);
    return reponse({ error: "La vérification du domaine a échoué." }, 503);
  }
}
