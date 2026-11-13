import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  lireProjetVercelPause,
  mettreProjetVercelEnPause,
  reactiverProjetVercel,
  type AccesVercel,
} from "@/lib/vercel-protection";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("suspendre"),
    site_id: z.string().uuid(),
    raison: z.string().trim().max(500).optional(),
  }),
  z.object({
    action: z.literal("reactiver"),
    site_id: z.string().uuid(),
  }),
]);

type SiteSuspension = {
  id: string;
  name: string;
  url: string | null;
  vercel_project_id: string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  suspension_method: string | null;
  suspension_verified_at: string | null;
  suspension_verification_detail: unknown;
  suspension_vercel_paused: boolean;
  archived_at: string | null;
};

async function verifierAccesPublic(urlBrute: string | null): Promise<{
  ok: boolean;
  detail: { url: string | null; status: number | null; blocked: boolean; message: string };
}> {
  if (!urlBrute) {
    return {
      ok: false,
      detail: { url: null, status: null, blocked: false, message: "Aucune URL publique n’est configurée pour ce site." },
    };
  }
  let url: URL;
  try {
    url = new URL(urlBrute);
  } catch {
    return {
      ok: false,
      detail: { url: urlBrute, status: null, blocked: false, message: "L’URL publique du site est invalide." },
    };
  }
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      headers: { "user-agent": "MGS-Suspension-Verifier/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    await response.body?.cancel();
    const blocked = response.status === 401 || response.status === 403 || response.status === 503;
    return {
      ok: blocked,
      detail: {
        url: url.toString(),
        status: response.status,
        blocked,
        message: blocked
          ? `L’URL publique répond ${response.status} ; le site n’est pas servi normalement.`
          : `L’URL publique répond encore ${response.status} ; le blocage n’est pas confirmé.`,
      },
    };
  } catch (error) {
    // Une URL inaccessible peut signifier un blocage réseau/DNS, mais ce n'est pas
    // une preuve suffisante que Vercel bloque le site comme demandé.
    return {
      ok: false,
      detail: {
        url: url.toString(),
        status: null,
        blocked: false,
        message: error instanceof Error ? `Vérification impossible : ${error.message}` : "Vérification de l’URL publique impossible.",
      },
    };
  }
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const corps = schema.safeParse(await request.json().catch(() => null));
  if (!corps.success) {
    return NextResponse.json({ error: "Demande de suspension invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const { data: site, error: erreurLecture } = await admin
    .from("sites")
    .select("id,name,url,vercel_project_id,suspended_at,suspension_reason,suspension_method,suspension_verified_at,suspension_verification_detail,suspension_vercel_paused,archived_at")
    .eq("id", corps.data.site_id)
    .maybeSingle<SiteSuspension>();

  if (erreurLecture) {
    console.error("[mgs-sites-suspension] Lecture du site impossible.", erreurLecture.message);
    return NextResponse.json({ error: "Le site ne peut pas être vérifié. Vérifiez que la migration de suspension réelle est appliquée." }, { status: 503 });
  }
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });

  const modifierVercel = Boolean(site.vercel_project_id);
  if (modifierVercel && !roleAutorisePermission(authorization.role, "vercel.deploy")) {
    return NextResponse.json({ error: "Le rôle actuel ne peut pas modifier le déploiement Vercel." }, { status: 403 });
  }

  if (corps.data.action === "reactiver") {
    if (!site.suspended_at) {
      return NextResponse.json({ ok: true, suspended_at: null, verified: false, already: true });
    }
    if (!site.vercel_project_id) {
      return NextResponse.json({ error: "Aucun projet Vercel n’est relié à ce site. La réactivation automatique est impossible." }, { status: 409 });
    }
    const jetons = await jetonsSite(site.id);
    if (!jetons.vercelToken) {
      return NextResponse.json({ error: jetons.erreur ?? "Les identifiants Vercel du site sont indisponibles." }, { status: 503 });
    }
    const acces: AccesVercel = { token: jetons.vercelToken, teamId: jetons.vercelTeamId };
    try {
      if (site.suspension_vercel_paused || await lireProjetVercelPause(site.vercel_project_id, acces)) {
        await reactiverProjetVercel(site.vercel_project_id, acces);
      }
    } catch (error) {
      console.error("[mgs-sites-suspension] Réactivation Vercel impossible.", error);
      return NextResponse.json({
        error: error instanceof Error ? `${error.message} Le site reste suspendu.` : "La réactivation Vercel a échoué. Le site reste suspendu.",
      }, { status: 503 });
    }

    const verification = await verifierAccesPublic(site.url);
    const maintenant = new Date().toISOString();
    const { data: modifie, error: erreurMaj } = await admin
      .from("sites")
      .update({
        suspended_at: null,
        suspension_reason: null,
        suspension_method: null,
        suspension_verified_at: verification.ok ? null : site.suspension_verified_at,
        suspension_verification_detail: verification.detail,
        suspension_vercel_paused: false,
      })
      .eq("id", site.id)
      .select("id,suspended_at")
      .maybeSingle();
    if (erreurMaj || !modifie) {
      console.error("[mgs-sites-suspension] Confirmation de réactivation impossible.", erreurMaj?.message);
      return NextResponse.json({ error: "Vercel a réactivé le projet, mais la base n’a pas confirmé la réactivation. Réessayez." }, { status: 503 });
    }

    await journaliserAction(admin, authorization.email, {
      action: "site_reactive_suspension",
      cible: "sites",
      cible_id: site.id,
      avant: { suspended_at: site.suspended_at, suspension_method: site.suspension_method, raison: site.suspension_reason },
      apres: { suspended_at: null },
      detail: { verification, reactivation_a: maintenant },
    });

    return NextResponse.json({
      ok: true,
      suspended_at: null,
      verified: verification.ok ? false : true,
      verification: verification.detail,
      message: "Le projet Vercel a été réactivé.",
    });
  }

  if (site.suspended_at && site.suspension_verified_at) {
    return NextResponse.json({
      ok: true,
      suspended_at: site.suspended_at,
      verified: true,
      already: true,
      method: site.suspension_method,
      verification: site.suspension_verification_detail,
    });
  }
  if (!site.url) {
    return NextResponse.json({ error: "Aucune URL publique n’est configurée. Ajoutez une adresse publique avant de suspendre le site." }, { status: 409 });
  }
  if (!site.vercel_project_id) {
    return NextResponse.json({
      error: "Aucun projet Vercel n’est relié à ce site. Reliez le projet pour appliquer la suspension réelle (pause Vercel).",
      fallback: "Ajoutez un middleware de suspension dans le site client et définissez SITE_SUSPENDED=true si vous ne pouvez pas utiliser Vercel.",
    }, { status: 409 });
  }

  const jetons = await jetonsSite(site.id);
  if (!jetons.vercelToken) {
    return NextResponse.json({ error: jetons.erreur ?? "Les identifiants Vercel du site sont indisponibles." }, { status: 503 });
  }
  const acces: AccesVercel = { token: jetons.vercelToken, teamId: jetons.vercelTeamId };

  const etaitEnPause = await lireProjetVercelPause(site.vercel_project_id, acces).catch((error) => {
    console.error("[mgs-sites-suspension] Lecture de pause impossible.", error);
    return null;
  });
  if (etaitEnPause === null) {
    return NextResponse.json({ error: "L’état du projet Vercel n’a pas pu être vérifié. Aucune modification n’a été enregistrée." }, { status: 503 });
  }

  try {
    if (!etaitEnPause) {
      await mettreProjetVercelEnPause(site.vercel_project_id, acces);
    }
  } catch (error) {
    console.error("[mgs-sites-suspension] Mise en pause impossible.", error);
    return NextResponse.json({
      error: error instanceof Error ? `${error.message} Aucune modification n’a été enregistrée.` : "La mise en pause Vercel a échoué. Aucune modification n’a été enregistrée.",
      fallback: "Si la pause n’est pas disponible, utilisez la méthode de secours : SITE_SUSPENDED=true, middleware 503, redéploiement.",
    }, { status: 503 });
  }

  const verification = await verifierAccesPublic(site.url);
  if (!verification.ok) {
    // Rollback : ne pas laisser le projet en pause si la vérification échoue et
    // qu'il ne l'était pas avant notre action.
    if (!etaitEnPause) {
      try {
        await reactiverProjetVercel(site.vercel_project_id, acces);
      } catch (rollbackError) {
        console.error("[mgs-sites-suspension] Rollback de pause impossible.", rollbackError);
        return NextResponse.json({
          error: `${verification.detail.message} Le projet Vercel a été mis en pause mais la vérification a échoué, et le retour arrière automatique a échoué. Vérifiez le projet Vercel manuellement.`,
          verification: verification.detail,
        }, { status: 503 });
      }
    }
    return NextResponse.json({
      error: `${verification.detail.message} Aucune modification n’a été enregistrée.`,
      verification: verification.detail,
    }, { status: 503 });
  }

  const maintenant = new Date().toISOString();
  const raison = corps.data.raison?.trim() || null;
  const { data: modifie, error: erreurMaj } = await admin
    .from("sites")
    .update({
      suspended_at: maintenant,
      suspension_reason: raison,
      suspension_method: "pause",
      suspension_verified_at: maintenant,
      suspension_verification_detail: verification.detail,
      suspension_vercel_paused: true,
    })
    .eq("id", site.id)
    .select("id,suspended_at")
    .maybeSingle();

  if (erreurMaj || !modifie) {
    console.error("[mgs-sites-suspension] Confirmation base impossible.", erreurMaj?.message);
    // La suspension est effective côté Vercel et vérifiée : on le signale clairement.
    return NextResponse.json({
      error: "Le site est bloqué sur Vercel et la vérification a réussi, mais la base n’a pas confirmé l’enregistrement. Relancez l’action pour synchroniser l’état.",
      verification: verification.detail,
      blocked: true,
    }, { status: 503 });
  }

  await journaliserAction(admin, authorization.email, {
    action: "site_suspendu",
    cible: "sites",
    cible_id: site.id,
    avant: {
      suspended_at: site.suspended_at,
      suspension_method: site.suspension_method,
      suspension_vercel_paused: site.suspension_vercel_paused,
    },
    apres: {
      suspended_at: maintenant,
      suspension_method: "pause",
      suspension_vercel_paused: true,
      raison,
    },
    detail: { verification: verification.detail },
  });

  return NextResponse.json({
    ok: true,
    suspended_at: maintenant,
    verified: true,
    method: "pause",
    verification: verification.detail,
    message: "Suspendu et vérifié",
  });
}
