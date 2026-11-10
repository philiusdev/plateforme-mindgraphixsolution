import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import {
  lireProtectionVercel,
  PROTECTION_VERCEL_TOUT,
  type ProtectionVercel,
} from "@/lib/site-public-access";
import { sitePossedeEspace, transitionArchiveSite } from "@/lib/site-archive-policy";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import {
  lireProtectionProjetVercel,
  reglerProtectionProjetVercel,
  retablirProtectionProjetVercel,
  type AccesVercel,
} from "@/lib/vercel-protection";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  site_id: z.string().uuid(),
  action: z.enum(["archiver", "restaurer"]),
});

/**
 * Désactive ou restaure un site sans supprimer son historique ni ses ressources.
 *
 * L’archivage coupe les appels à la plateforme et active la protection Vercel
 * pour toutes les URL du projet, y compris les URL de déploiement. La politique
 * SSO précédente est enregistrée en base et rétablie à la restauration.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;
  // Archiver bloque les API et peut modifier la protection Vercel :
  // authentifier l'administrateur avec son facteur TOTP recent.
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site ou action invalide." }, { status: 400 });

  const admin = getAdminClient();
  const { data: site, error: lectureErreur } = await admin
    .from("sites")
    .select("id,tenant_id,url,vercel_project_id,archived_at,archive_vercel_sso_protection,archive_vercel_protection_saved,tenant:tenants!inner(id,status)")
    .eq("id", parsed.data.site_id)
    .maybeSingle();

  if (lectureErreur) {
    console.error("[mgs-admin-sites] Lecture du rattachement du site impossible.", lectureErreur.message);
    return NextResponse.json({ error: "Le site ne peut pas être vérifié. Vérifiez aussi que la migration de désactivation est appliquée." }, { status: 503 });
  }

  const tenantJoint = Array.isArray(site?.tenant) ? site.tenant[0] : site?.tenant;
  const tenantStatus = typeof tenantJoint?.status === "string" ? tenantJoint.status : null;
  const tenantId = typeof site?.tenant_id === "string" ? site.tenant_id : null;
  const tenantJointId = typeof tenantJoint?.id === "string" ? tenantJoint.id : null;
  if (!site || !sitePossedeEspace(tenantId, tenantJointId)) {
    return NextResponse.json({ error: "Site introuvable ou sans espace client valide." }, { status: 404 });
  }

  const action = parsed.data.action;
  if (action === "restaurer" && tenantStatus !== "active") {
    return NextResponse.json({
      error: tenantStatus === "suspended"
        ? "Réactivez d’abord l’espace client ; sa suspension bloque les liens publics de tous ses sites."
        : "Le statut de l’espace client ne peut pas être vérifié. Le site reste protégé.",
    }, { status: tenantStatus === "suspended" ? 409 : 503 });
  }
  const transition = transitionArchiveSite(action, site.archived_at ?? null, new Date().toISOString());
  if (!transition.modifie) {
    return NextResponse.json({
      ok: true,
      archived_at: transition.archivedAt,
      public_access_disabled: Boolean(site.archive_vercel_protection_saved),
    }, { status: 200 });
  }

  const projectId = typeof site.vercel_project_id === "string" ? site.vercel_project_id : null;
  if (action === "archiver" && site.url && !projectId) {
    return NextResponse.json({
      error: "Le site a une adresse publique mais aucun projet Vercel n’est relié. Il n’a pas été archivé ; reliez son projet avant de suspendre son accès public.",
    }, { status: 409 });
  }

  const jetons = await jetonsSite(site.id);
  const token: AccesVercel | undefined = jetons.vercelToken
    ? { token: jetons.vercelToken, teamId: jetons.vercelTeamId }
    : undefined;
  const modifieProtectionPublique =
    action === "archiver" ? Boolean(projectId) : Boolean(site.archive_vercel_protection_saved);
  if (modifieProtectionPublique && !roleAutorisePermission(authorization.role, "vercel.deploy")) {
    return NextResponse.json({ error: "Le rôle actuel ne peut pas modifier la protection publique Vercel." }, { status: 403 });
  }
  let protectionAvant: ProtectionVercel | null = null;
  let protectionVercelSauvegardee = false;
  let protectionVercelModifiee = false;

  if (action === "archiver" && projectId) {
    if (!token) {
      return NextResponse.json({ error: "La protection Vercel n’est pas configurée. L’archivage a été annulé." }, { status: 503 });
    }
    try {
      protectionAvant = await lireProtectionProjetVercel(projectId, token);
      protectionVercelSauvegardee = true;
      if (protectionAvant?.deploymentType !== PROTECTION_VERCEL_TOUT.deploymentType) {
        protectionVercelModifiee = true;
        await reglerProtectionProjetVercel(projectId, token, PROTECTION_VERCEL_TOUT);
      }
    } catch (error) {
      console.error("[mgs-admin-sites] Désactivation publique Vercel impossible.", error);
      if (protectionVercelSauvegardee && protectionVercelModifiee) {
        const retablie = await retablirProtectionProjetVercel(projectId, token, protectionAvant);
        if (!retablie) {
          return NextResponse.json({
            error: "La désactivation n’a pas été confirmée et l’état de protection Vercel est incertain. Vérifiez le projet avant de réessayer.",
          }, { status: 503 });
        }
      }
      return NextResponse.json({
        error: error instanceof Error ? `${error.message} Le site n’a pas été archivé.` : "La désactivation publique a échoué. Le site n’a pas été archivé.",
      }, { status: 503 });
    }
  }

  if (action === "restaurer" && site.archive_vercel_protection_saved) {
    if (!projectId || !token) {
      return NextResponse.json({
        error: "La protection Vercel d’origine est sauvegardée, mais le projet ou le jeton est indisponible. Le site reste archivé.",
      }, { status: 503 });
    }
    const protectionSauvegardee = lireProtectionVercel(site.archive_vercel_sso_protection);
    if (!protectionSauvegardee.valide) {
      return NextResponse.json({ error: "La protection Vercel d’origine est illisible. Le site reste archivé." }, { status: 503 });
    }
    protectionAvant = protectionSauvegardee.protection;
    protectionVercelSauvegardee = true;
    try {
      protectionVercelModifiee = true;
      await reglerProtectionProjetVercel(projectId, token, protectionAvant);
    } catch (error) {
      console.error("[mgs-admin-sites] Restauration publique Vercel impossible.", error);
      const retabli = await retablirProtectionProjetVercel(projectId, token, PROTECTION_VERCEL_TOUT);
      return NextResponse.json({
        error: retabli
          ? error instanceof Error ? `${error.message} Le site reste archivé.` : "La restauration de la protection Vercel a échoué. Le site reste archivé."
          : "La restauration publique a échoué et l’état de protection est incertain. Vérifiez le projet Vercel avant toute nouvelle action.",
      }, { status: 503 });
    }
  }

  const valeurs = action === "archiver"
    ? {
        archived_at: transition.archivedAt,
        archive_vercel_sso_protection: protectionAvant,
        archive_vercel_protection_saved: protectionVercelSauvegardee,
      }
    : {
        archived_at: transition.archivedAt,
        archive_vercel_sso_protection: null,
        archive_vercel_protection_saved: false,
      };

  let miseAJour = admin
    .from("sites")
    .update(valeurs)
    .eq("id", site.id)
    .eq("tenant_id", tenantId);
  miseAJour = site.archived_at
    ? miseAJour.not("archived_at", "is", null)
    : miseAJour.is("archived_at", null);

  const { data: modifie, error: miseAJourErreur } = await miseAJour
    .select("id,archived_at,archive_vercel_protection_saved")
    .maybeSingle();
  if (miseAJourErreur || !modifie) {
    if (miseAJourErreur) {
      console.error("[mgs-admin-sites] Transition d’archivage impossible.", miseAJourErreur.message);
    }
    if (projectId && token && protectionVercelModifiee) {
      const retablie = await retablirProtectionProjetVercel(
        projectId,
        token,
        action === "archiver" ? protectionAvant : PROTECTION_VERCEL_TOUT,
      );
      if (!retablie) {
        return NextResponse.json({
          error: "La base n’a pas confirmé l’opération et Vercel n’a pas pu rétablir l’état précédent. Vérifiez le site avant de réessayer.",
        }, { status: 503 });
      }
    }
    return NextResponse.json({
      error: miseAJourErreur
        ? "L’état du site n’a pas pu être modifié."
        : "L’état du site a changé. Actualisez la liste puis réessayez.",
    }, { status: miseAJourErreur ? 503 : 409 });
  }

  const nomAction = action === "archiver" ? "site_archive" : "site_restaure";
  await journaliserAction(admin, authorization.email, {
    action: nomAction,
    cible: "sites",
    cible_id: site.id,
    avant: {
      archived_at: site.archived_at ?? null,
      archive_vercel_protection_saved: Boolean(site.archive_vercel_protection_saved),
    },
    apres: {
      archived_at: modifie.archived_at ?? null,
      archive_vercel_protection_saved: Boolean(modifie.archive_vercel_protection_saved),
    },
    detail: {
      tenant_id: tenantId,
      ressources_externes_supprimees: false,
      protection_publique_vercel: protectionVercelModifiee
        ? action
        : projectId ? "configuration Vercel inchangée" : "aucun projet Vercel lié",
    },
  });

  return NextResponse.json({
    ok: true,
    archived_at: modifie.archived_at ?? null,
    public_access_disabled: Boolean(modifie.archive_vercel_protection_saved),
  });
}
