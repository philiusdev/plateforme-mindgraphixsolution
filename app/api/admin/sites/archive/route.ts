import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import {
  lireProtectionVercel,
  protectionVercelIdentique,
  PROTECTION_VERCEL_TOUT,
  type ProtectionVercel,
} from "@/lib/site-public-access";
import { sitePossedeEspace, transitionArchiveSite } from "@/lib/site-archive-policy";
import { getAdminClient } from "@/lib/supabase-admin";
import { lireIdentifiantsFournisseurSite } from "@/lib/admin-provider-connections";

const schema = z.object({
  site_id: z.string().uuid(),
  action: z.enum(["archiver", "restaurer"]),
});

const VERCEL_API = "https://api.vercel.com";
const DELAI_VERCEL_MS = 8_000;

type ProjetVercel = { id?: unknown; ssoProtection?: unknown };

function urlProjetVercel(projectId: string, teamId: string | null): URL {
  const url = new URL(`${VERCEL_API}/v9/projects/${encodeURIComponent(projectId)}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

async function lireProjetVercel(
  projectId: string,
  token: string,
  teamId: string | null,
): Promise<ProtectionVercel | null> {
  const response = await fetch(urlProjetVercel(projectId, teamId), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  const projet = await response.json().catch(() => null) as ProjetVercel | null;
  if (!response.ok || projet?.id !== projectId) {
    console.error("[mgs-admin-sites] Lecture du projet Vercel impossible.", response.status);
    throw new Error("Le projet Vercel n’a pas pu être vérifié.");
  }
  const protection = lireProtectionVercel(projet.ssoProtection);
  if (!protection.valide) {
    console.error("[mgs-admin-sites] Protection Vercel illisible.", projectId);
    throw new Error("La configuration de protection Vercel n’a pas pu être sauvegardée.");
  }
  return protection.protection;
}

async function reglerProtectionVercel(
  projectId: string,
  token: string,
  protection: ProtectionVercel | null,
  teamId: string | null,
): Promise<void> {
  const response = await fetch(urlProjetVercel(projectId, teamId), {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ssoProtection: protection }),
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  await response.body?.cancel();
  if (!response.ok) {
    console.error("[mgs-admin-sites] Modification de la protection Vercel impossible.", response.status);
    throw new Error("Vercel n’a pas accepté le changement de protection.");
  }

  const verifiee = await lireProjetVercel(projectId, token, teamId);
  if (!protectionVercelIdentique(verifiee, protection)) {
    console.error("[mgs-admin-sites] Le changement de protection Vercel n’est pas confirmé.", projectId);
    throw new Error("Vercel n’a pas confirmé le changement de protection.");
  }
}

async function retablirProtectionApresEchec(
  projectId: string,
  token: string,
  protection: ProtectionVercel | null,
  teamId: string | null,
): Promise<boolean> {
  try {
    await reglerProtectionVercel(projectId, token, protection, teamId);
    return true;
  } catch (error) {
    console.error("[mgs-admin-sites] Rétablissement de la protection Vercel impossible.", error);
    return false;
  }
}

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
  // Desactiver un site coupe l'acces public d'un client et touche la protection
  // Vercel : cette bascule demande la meme confirmation qu'un secret.
  const reauthentification = await exigerCodePersonnel(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site ou action invalide." }, { status: 400 });

  const admin = getAdminClient();
  const { data: site, error: lectureErreur } = await admin
    .from("sites")
    .select("id,tenant_id,url,vercel_project_id,archived_at,archive_vercel_sso_protection,archive_vercel_protection_saved,tenant:tenants!inner(id)")
    .eq("id", parsed.data.site_id)
    .maybeSingle();

  if (lectureErreur) {
    console.error("[mgs-admin-sites] Lecture du rattachement du site impossible.", lectureErreur.message);
    return NextResponse.json({ error: "Le site ne peut pas être vérifié. Vérifiez aussi que la migration de désactivation est appliquée." }, { status: 503 });
  }

  const tenantJoint = Array.isArray(site?.tenant) ? site.tenant[0] : site?.tenant;
  const tenantId = typeof site?.tenant_id === "string" ? site.tenant_id : null;
  const tenantJointId = typeof tenantJoint?.id === "string" ? tenantJoint.id : null;
  if (!site || !sitePossedeEspace(tenantId, tenantJointId)) {
    return NextResponse.json({ error: "Site introuvable ou sans espace client valide." }, { status: 404 });
  }

  const action = parsed.data.action;
  const transition = transitionArchiveSite(action, site.archived_at ?? null, new Date().toISOString());
  if (!transition.modifie) {
    return NextResponse.json({
      ok: true,
      archived_at: transition.archivedAt,
      public_access_disabled: Boolean(site.archive_vercel_protection_saved),
    }, { status: 200 });
  }

  const projectId = typeof site.vercel_project_id === "string" ? site.vercel_project_id : null;
  let connexion: Awaited<ReturnType<typeof lireIdentifiantsFournisseurSite>>;
  try {
    connexion = await lireIdentifiantsFournisseurSite(site.id, "vercel");
  } catch (error) {
    console.error("[mgs-admin-sites] Connexion Vercel illisible.", error);
    return NextResponse.json({ error: "La connexion Vercel du site est indisponible." }, { status: 503 });
  }
  const token = connexion?.token ?? null;
  const teamId = connexion?.teamId ?? null;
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
      return NextResponse.json({ error: "La protection Vercel n’est pas configurée. Le site n’a pas été désactivé." }, { status: 503 });
    }
    try {
      protectionAvant = await lireProjetVercel(projectId, token, teamId);
      protectionVercelSauvegardee = true;
      if (!protectionVercelIdentique(protectionAvant, PROTECTION_VERCEL_TOUT)) {
        protectionVercelModifiee = true;
        await reglerProtectionVercel(projectId, token, PROTECTION_VERCEL_TOUT, teamId);
      }
    } catch (error) {
      console.error("[mgs-admin-sites] Désactivation publique Vercel impossible.", error);
      if (protectionVercelSauvegardee && protectionVercelModifiee) {
        const retablie = await retablirProtectionApresEchec(projectId, token, protectionAvant, teamId);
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
  } else if (action === "archiver" && site.url) {
    // Un site ancien peut avoir une adresse publique sans projet Vercel relié.
    // On l'archive tout de même : il quitte les sites actifs et la plateforme
    // cesse de le servir. La protection de l'hébergement externe, elle, ne peut
    // pas être confirmée ici, et `public_access_disabled` restera faux.
    console.warn("[mgs-admin-sites] Archivage sans projet Vercel relié.", site.id);
  }

  if (action === "restaurer" && site.archive_vercel_protection_saved) {
    if (!projectId || !token) {
      return NextResponse.json({
        error: "La protection publique d’origine est sauvegardée, mais le projet ou le jeton Vercel est indisponible. Le site reste désactivé.",
      }, { status: 503 });
    }
    const protectionSauvegardee = lireProtectionVercel(site.archive_vercel_sso_protection);
    if (!protectionSauvegardee.valide) {
      return NextResponse.json({ error: "La protection d’origine est illisible. Le site reste désactivé." }, { status: 503 });
    }
    protectionAvant = protectionSauvegardee.protection;
    protectionVercelSauvegardee = true;
    try {
      protectionVercelModifiee = true;
      await reglerProtectionVercel(projectId, token, protectionAvant, teamId);
    } catch (error) {
      console.error("[mgs-admin-sites] Restauration publique Vercel impossible.", error);
      const retabli = await retablirProtectionApresEchec(projectId, token, PROTECTION_VERCEL_TOUT, teamId);
      return NextResponse.json({
        error: retabli
          ? error instanceof Error ? `${error.message} Le site reste désactivé.` : "La restauration publique a échoué. Le site reste désactivé."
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
      const retablie = await retablirProtectionApresEchec(
        projectId,
        token,
        action === "archiver" ? protectionAvant : PROTECTION_VERCEL_TOUT,
        teamId,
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
