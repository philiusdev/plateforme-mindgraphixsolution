import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  ErreurVercel,
  ajouterDomaineProjet,
  lireDomainesProjet,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Domaines personnalises d'un site client.
 *
 * Attacher un domaine change le routage public du site ; detacher le retire
 * de Vercel sans toucher au DNS. La verification (POST .../verification)
 * relance le controle des enregistrements exiges par Vercel.
 *
 * GET  — liste (`vercel.view`).
 * POST — ajout d'un domaine (`sites.manage` + code personnel).
 */

export const maxDuration = 60;

const paramsSchema = z.object({ siteId: z.string().uuid() });

const DOMAINE_ECART = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const ajoutSchema = z.object({
  name: z.string().trim().toLowerCase().regex(DOMAINE_ECART, "Nom de domaine invalide."),
}).strict();

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.view");
  if ("response" in authorization) return authorization.response;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Site invalide." }, 400);

  const chargement = await chargerSiteVercel(parsed.data.siteId);
  if (estErreurChargement(chargement)) return chargement.response;

  const acces = { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId };
  try {
    const domaines = await lireDomainesProjet(chargement.site.vercelProjectId, acces);
    return reponse({ domaines });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, erreur.statut === 404 ? 404 : 502);
    }
    console.error("[mgs-domaines] Lecture des domaines impossible.", erreur);
    return reponse({ error: "La lecture des domaines Vercel a échoué." }, 503);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Site invalide." }, 400);

  const corpsBrut = await request.json().catch(() => null);
  const corps = ajoutSchema.safeParse(corpsBrut);
  if (!corps.success) {
    return reponse({ error: corps.error.issues[0]?.message ?? "Domaine invalide." }, 400);
  }

  const chargement = await chargerSiteVercel(parsed.data.siteId);
  if (estErreurChargement(chargement)) return chargement.response;
  const admin = getAdminClient();

  const acces = { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId };
  try {
    const resultat = await ajouterDomaineProjet(chargement.site.vercelProjectId, acces, corps.data.name);

    await journaliserAction(admin, authorization.email, {
      action: "domaine_projet_ajoute",
      cible: "sites",
      cible_id: parsed.data.siteId,
      avant: null,
      apres: { domaine: resultat.domaine.name, verifie: resultat.domaine.verified },
      detail: { site_name: chargement.site.name, projet: chargement.site.vercelProjectId },
    });

    return reponse(resultat, 201);
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, erreur.statut === 409 ? 409 : 502);
    }
    console.error("[mgs-domaines] Ajout du domaine impossible.", erreur);
    return reponse({ error: "L’ajout du domaine sur Vercel a échoué." }, 503);
  }
}
