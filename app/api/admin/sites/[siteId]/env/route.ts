import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { chargerSiteVercel, estErreurChargement } from "@/lib/hebergement-site";
import {
  CIBLES_ENV,
  CLE_ENV_ECART,
  ErreurVercel,
  creerVariableEnvironnement,
  estConflitVercel,
  lireVariablesEnvironnement,
} from "@/lib/vercel-operations";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Variables d'environnement d'un site client, depuis la console.
 *
 * La valeur d'une variable ne quitte JAMAIS ce serveur : la liste renvoie
 * uniquement la cle, les cibles, le type et les horodatages. La creation
 * transmet la valeur a Vercel une seule fois, en `encrypted` — Vercel la
 * chiffre ; aucune reponse ne la redonne.
 *
 * La lecture est ouverte a `vercel.view`. L'ecriture (creation) est double
 * gatee sur `sites.credentials.manage` + `secrets.manage` — comme la
 * rotation des identifiants du site — plus le code personnel de securite.
 */

export const maxDuration = 60;

const paramsSchema = z.object({ siteId: z.string().uuid() });

const creationSchema = z.object({
  key: z.string().trim().regex(CLE_ENV_ECART, "Clé invalide (lettres, chiffres, _ . -, commence par une lettre ou _)."),
  value: z.string().min(1).max(32_768),
  target: z.array(z.enum(CIBLES_ENV)).min(1).max(3),
}).strict();

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

async function accesVercel(siteId: string) {
  const chargement = await chargerSiteVercel(siteId);
  if (estErreurChargement(chargement)) return chargement;
  return {
    site: chargement.site,
    jetons: chargement.jetons,
    acces: { token: chargement.jetons.vercelToken as string, teamId: chargement.jetons.vercelTeamId },
  };
}

/** GET — liste des variables (jamais les valeurs). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.view");
  if ("response" in authorization) return authorization.response;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Site invalide." }, 400);

  const chargement = await accesVercel(parsed.data.siteId);
  if ("response" in chargement) return chargement.response;

  try {
    const variables = await lireVariablesEnvironnement(chargement.site.vercelProjectId, chargement.acces);
    return reponse({ variables });
  } catch (erreur) {
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, erreur.statut === 404 ? 404 : 502);
    }
    console.error("[mgs-env] Lecture des variables impossible.", erreur);
    return reponse({ error: "La lecture des variables Vercel a échoué." }, 503);
  }
}

/** POST — cree une variable chiffree. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.credentials.manage");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return reponse({ error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" }, 403);
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsed.success) return reponse({ error: "Site invalide." }, 400);

  const corpsBrut = await request.json().catch(() => null);
  const corps = creationSchema.safeParse(corpsBrut);
  if (!corps.success) {
    const message = corps.error.issues[0]?.message ?? "Variable invalide.";
    return reponse({ error: message }, 400);
  }

  const chargement = await accesVercel(parsed.data.siteId);
  if ("response" in chargement) return chargement.response;
  const admin = getAdminClient();

  try {
    const variable = await creerVariableEnvironnement(chargement.site.vercelProjectId, chargement.acces, corps.data);

    await journaliserAction(admin, authorization.email, {
      action: "variable_env_creee",
      cible: "sites",
      cible_id: parsed.data.siteId,
      avant: null,
      apres: { cle: variable.key, cibles: variable.target, type: variable.type },
      detail: { site_name: chargement.site.name, projet: chargement.site.vercelProjectId },
    });

    return reponse({ variable }, 201);
  } catch (erreur) {
    if (estConflitVercel(erreur)) {
      return reponse(
        { error: `La variable « ${corps.data.key} » existe déjà pour une de ces cibles. Utilisez « Remplacer ».` },
        409,
      );
    }
    if (erreur instanceof ErreurVercel) {
      return reponse({ error: erreur.message }, 502);
    }
    console.error("[mgs-env] Création de la variable impossible.", erreur);
    return reponse({ error: "La création de la variable Vercel a échoué." }, 503);
  }
}
