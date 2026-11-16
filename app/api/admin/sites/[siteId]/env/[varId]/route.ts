import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  CIBLES_ENV,
  CLE_ENV_ECART,
  ErreurVercel,
  mettreAJourVariableEnvironnement,
  supprimerVariableEnvironnement,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Mise a jour et suppression d'une variable d'environnement d'un site.
 *
 * Meme double gate que la creation : `sites.credentials.manage` +
 * `secrets.manage`, plus le code personnel. Une variable remplacee redevient
 * chiffree cote Vercel ; la suppression est definitive cote hebergeur.
 */

export const maxDuration = 60;

const paramsSchema = z.object({ siteId: z.string().uuid(), varId: z.string().min(1).max(128) });

const modificationSchema = z.object({
  key: z.string().trim().regex(CLE_ENV_ECART).optional(),
  value: z.string().min(1).max(32_768).optional(),
  target: z.array(z.enum(CIBLES_ENV)).min(1).max(3).optional(),
}).strict().refine(
  (valeur) => valeur.key !== undefined || valeur.value !== undefined || valeur.target !== undefined,
  { message: "Aucune modification demandée." },
);

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

async function gardeEtSite(request: Request, params: { siteId: string; varId: string }) {
  const authorization = await requirePlatformPermission(request, "sites.credentials.manage");
  if ("response" in authorization) return authorization;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return { response: reponse({ error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" }, 403) };
  }
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return { response: reauthentification };

  const chargement = await chargerSiteVercel(params.siteId);
  if (estErreurChargement(chargement)) return { response: chargement.response };
  return { authorization, site: chargement.site, jetons: chargement.jetons };
}

/** PATCH — remplace la valeur, la cle ou les cibles d'une variable. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ siteId: string; varId: string }> },
) {
  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Paramètres invalides." }, 400);

  const garde = await gardeEtSite(request, parsed.data);
  if ("response" in garde) return garde.response;

  const corpsBrut = await request.json().catch(() => null);
  const corps = modificationSchema.safeParse(corpsBrut);
  if (!corps.success) {
    const message = corps.error.issues[0]?.message ?? "Modification invalide.";
    return reponse({ error: message }, 400);
  }

  const acces = { token: garde.jetons.vercelToken as string, teamId: garde.jetons.vercelTeamId };
  const admin = getAdminClient();

  try {
    await mettreAJourVariableEnvironnement(garde.site.vercelProjectId, acces, parsed.data.varId, corps.data);

    await journaliserAction(admin, garde.authorization.email, {
      action: "variable_env_modifiee",
      cible: "sites",
      cible_id: parsed.data.siteId,
      avant: { var_id: parsed.data.varId },
      apres: {
        ...(corps.data.key !== undefined ? { cle: corps.data.key } : {}),
        ...(corps.data.target !== undefined ? { cibles: corps.data.target } : {}),
        ...(corps.data.value !== undefined ? { valeur_remplacee: true } : {}),
      },
      detail: { site_name: garde.site.name, var_id: parsed.data.varId },
    });

    return reponse({ ok: true });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, 502);
    }
    console.error("[mgs-env] Mise à jour impossible.", erreur);
    return reponse({ error: "La mise à jour de la variable a échoué." }, 503);
  }
}

/** DELETE — retire la variable du projet (definitif cote hebergeur). */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ siteId: string; varId: string }> },
) {
  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Paramètres invalides." }, 400);

  const garde = await gardeEtSite(request, parsed.data);
  if ("response" in garde) return garde.response;

  const acces = { token: garde.jetons.vercelToken as string, teamId: garde.jetons.vercelTeamId };
  const admin = getAdminClient();

  try {
    await supprimerVariableEnvironnement(garde.site.vercelProjectId, acces, parsed.data.varId);

    await journaliserAction(admin, garde.authorization.email, {
      action: "variable_env_supprimee",
      cible: "sites",
      cible_id: parsed.data.siteId,
      avant: { var_id: parsed.data.varId },
      apres: null,
      detail: { site_name: garde.site.name, var_id: parsed.data.varId },
    });

    return reponse({ ok: true });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, 502);
    }
    console.error("[mgs-env] Suppression impossible.", erreur);
    return reponse({ error: "La suppression de la variable a échoué." }, 503);
  }
}
