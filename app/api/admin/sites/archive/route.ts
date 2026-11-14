import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import {
  lireProtectionVercel,
  lireCodeErreurVercel,
  protectionVercelIdentique,
  PROTECTION_VERCEL_TOUT,
  type ProtectionVercel,
} from "@/lib/site-public-access";
import { sitePossedeEspace, transitionArchiveSite } from "@/lib/site-archive-policy";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  verifierUrlPubliqueAccessible,
  verifierUrlPubliqueSuspendue,
} from "@/lib/site-public-verification";

const schema = z.object({
  site_id: z.string().uuid(),
  action: z.enum(["archiver", "restaurer"]),
  raison: z.string().trim().min(1).max(300).optional(),
});

export const maxDuration = 60;

const VERCEL_API = "https://api.vercel.com";
const DELAI_VERCEL_MS = 8_000;

type ProjetVercel = { id?: unknown; paused?: unknown; ssoProtection?: unknown };
type EtatProjetVercel = { paused: boolean; protection: ProtectionVercel | null };

/** Jeton et equipe du compte qui heberge le projet : personnel ou plateforme. */
type AccesVercel = { token: string; teamId: string | undefined };

class ErreurVercelApi extends Error {
  constructor(
    message: string,
    readonly statut: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "ErreurVercelApi";
  }
}

function diagnosticErreurVercel(error: unknown): string {
  if (error instanceof ErreurVercelApi) {
    if (error.statut === null) return "réponse Vercel non conforme";
    return `HTTP ${error.statut}${error.code ? `, code ${error.code}` : ""}`;
  }
  if (error instanceof Error && error.name === "TimeoutError") return "délai dépassé";
  return "erreur réseau ou réponse illisible";
}

function urlProjetVercel(projectId: string, teamId: string | undefined): URL {
  const url = new URL(`${VERCEL_API}/v9/projects/${encodeURIComponent(projectId)}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

async function lireProjetVercel(projectId: string, acces: AccesVercel): Promise<EtatProjetVercel> {
  const response = await fetch(urlProjetVercel(projectId, acces.teamId), {
    headers: { Authorization: `Bearer ${acces.token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = lireCodeErreurVercel(payload);
    console.error("[mgs-admin-sites] Lecture du projet Vercel impossible.", { status: response.status, code });
    throw new ErreurVercelApi("Le projet Vercel n’a pas pu être vérifié.", response.status, code);
  }
  const projet = payload as ProjetVercel | null;
  if (projet?.id !== projectId || typeof projet.paused !== "boolean") {
    console.error("[mgs-admin-sites] Réponse du projet Vercel non conforme.");
    throw new ErreurVercelApi("Le projet Vercel n’a pas pu être vérifié.");
  }
  const protection = lireProtectionVercel(projet.ssoProtection);
  if (!protection.valide) {
    console.error("[mgs-admin-sites] Protection Vercel illisible.");
    throw new ErreurVercelApi("La configuration de protection Vercel n’a pas pu être sauvegardée.");
  }
  return { paused: projet.paused, protection: protection.protection };
}

async function reglerPauseVercel(
  projectId: string,
  acces: AccesVercel,
  pause: boolean,
): Promise<void> {
  const etatAvant = await lireProjetVercel(projectId, acces);
  if (etatAvant.paused === pause) return;
  const action = pause ? "pause" : "unpause";
  const url = new URL(`${VERCEL_API}/v1/projects/${encodeURIComponent(projectId)}/${action}`);
  if (acces.teamId) url.searchParams.set("teamId", acces.teamId);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${acces.token}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const code = lireCodeErreurVercel(payload);
    console.error("[mgs-admin-sites] Mise en pause Vercel refusée.", { action, status: response.status, code });
    throw new ErreurVercelApi(
      `Vercel a refusé la ${pause ? "mise en pause" : "réactivation"} du projet.`,
      response.status,
      code,
    );
  }
  await response.body?.cancel();
  const etatConfirme = await lireProjetVercel(projectId, acces);
  if (etatConfirme.paused !== pause) {
    console.error("[mgs-admin-sites] État de pause Vercel non confirmé.", { projectId, pause });
    throw new ErreurVercelApi("Vercel n’a pas confirmé le changement d’état du projet.");
  }
}

async function reglerProtectionVercel(
  projectId: string,
  acces: AccesVercel,
  protection: ProtectionVercel | null,
): Promise<void> {
  const response = await fetch(urlProjetVercel(projectId, acces.teamId), {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${acces.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ssoProtection: protection }),
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const code = lireCodeErreurVercel(payload);
    console.error("[mgs-admin-sites] Modification de la protection Vercel impossible.", { status: response.status, code });
    throw new ErreurVercelApi("Vercel n’a pas accepté le changement de protection.", response.status, code);
  }
  try {
    await response.body?.cancel();
  } catch {
    console.warn("[mgs-admin-sites] Réponse Vercel non annulée; la protection sera vérifiée par lecture.");
  }

  const verifiee = await lireProjetVercel(projectId, acces);
  if (!protectionVercelIdentique(verifiee.protection, protection)) {
    console.error("[mgs-admin-sites] Le changement de protection Vercel n’est pas confirmé.", projectId);
    throw new Error("Vercel n’a pas confirmé le changement de protection.");
  }
}

async function retablirProtectionApresEchec(
  projectId: string,
  acces: AccesVercel,
  protection: ProtectionVercel | null,
): Promise<string | null> {
  try {
    await reglerProtectionVercel(projectId, acces, protection);
    return null;
  } catch (error) {
    const diagnostic = diagnosticErreurVercel(error);
    console.error("[mgs-admin-sites] Rétablissement de la protection Vercel impossible.", diagnostic);
    return diagnostic;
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
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site ou action invalide." }, { status: 400 });

  const admin = getAdminClient();
  const { data: site, error: lectureErreur } = await admin
    .from("sites")
    .select("id,tenant_id,url,vercel_project_id,archived_at,archive_vercel_sso_protection,archive_vercel_protection_saved,archive_vercel_project_paused_before,archive_vercel_pause_state_saved,archive_suspension_reason,archive_public_access_verified,tenant:tenants!inner(id,status)")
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
  const tenantStatus = typeof tenantJoint?.status === "string" ? tenantJoint.status : null;
  if (action === "restaurer" && tenantStatus !== "active") {
    return NextResponse.json({
      error: "Le site ne peut pas être restauré tant que son espace client est suspendu.",
    }, { status: 409 });
  }
  const transition = transitionArchiveSite(action, site.archived_at ?? null, new Date().toISOString());
  if (!transition.modifie && action === "restaurer") {
    return NextResponse.json({
      ok: true,
      archived_at: transition.archivedAt,
      public_access_disabled: Boolean(site.archive_vercel_protection_saved),
      public_access_verified: Boolean(site.archive_public_access_verified),
    }, { status: 200 });
  }

  const projectId = typeof site.vercel_project_id === "string" ? site.vercel_project_id : null;
  if (site.url && !projectId) {
    return NextResponse.json({
      error: "L’action est refusée : aucun projet Vercel n’est relié pour confirmer l’état de l’accès public.",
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
  let pauseAvant: boolean | null = null;
  let pauseStateSauvegarde = false;
  let pauseVercelModifiee = false;

  if (action === "archiver" && projectId) {
    if (!token) {
      return NextResponse.json({ error: "La protection Vercel n’est pas configurée. Le site n’a pas été désactivé." }, { status: 503 });
    }
    try {
      const etatAvant = await lireProjetVercel(projectId, token);
      const protectionExistante = site.archive_vercel_protection_saved
        ? lireProtectionVercel(site.archive_vercel_sso_protection)
        : { valide: true, protection: etatAvant.protection };
      if (!protectionExistante.valide) {
        throw new ErreurVercelApi("La protection Vercel d’origine est illisible.");
      }
      protectionAvant = protectionExistante.protection;
      protectionVercelSauvegardee = true;

      if (site.archive_vercel_pause_state_saved) {
        if (typeof site.archive_vercel_project_paused_before !== "boolean") {
          throw new ErreurVercelApi("L’état de pause Vercel d’origine est illisible.");
        }
        pauseAvant = site.archive_vercel_project_paused_before;
      } else {
        pauseAvant = etatAvant.paused;
      }
      pauseStateSauvegarde = true;

      if (!etatAvant.paused) {
        pauseVercelModifiee = true;
        try {
          await reglerPauseVercel(projectId, token, true);
        } catch (error) {
          try {
            const etatApresEchec = await lireProjetVercel(projectId, token);
            pauseVercelModifiee = etatApresEchec.paused !== etatAvant.paused;
            if (!etatApresEchec.paused) {
              console.warn("[mgs-admin-sites] Pause Vercel indisponible; vérification de la protection SSO utilisée.", diagnosticErreurVercel(error));
              pauseStateSauvegarde = false;
            }
          } catch {
            throw error;
          }
        }
      }

      if (!protectionVercelIdentique(etatAvant.protection, PROTECTION_VERCEL_TOUT)) {
        protectionVercelModifiee = true;
        await reglerProtectionVercel(projectId, token, PROTECTION_VERCEL_TOUT);
      }
      if (site.url) {
        const verification = await verifierUrlPubliqueSuspendue(site.url);
        if (!verification.verifie) {
          throw new ErreurVercelApi(`La vérification publique a échoué : ${verification.detail}`);
        }
      } else if (!pauseVercelModifiee && !protectionVercelModifiee && !protectionVercelIdentique(etatAvant.protection, PROTECTION_VERCEL_TOUT)) {
        throw new ErreurVercelApi("Aucune URL publique ne permet de vérifier la désactivation.");
      }
    } catch (error) {
      const diagnostic = diagnosticErreurVercel(error);
      console.error("[mgs-admin-sites] Désactivation publique Vercel impossible.", diagnostic);
      let pauseRetablie: string | null = null;
      if (pauseVercelModifiee && pauseAvant !== null) {
        try {
          await reglerPauseVercel(projectId, token, pauseAvant);
        } catch (erreurPause) {
          pauseRetablie = diagnosticErreurVercel(erreurPause);
        }
      }
      const diagnosticRetablissement = protectionVercelSauvegardee && protectionVercelModifiee
        ? await retablirProtectionApresEchec(projectId, token, protectionAvant)
        : null;
      if (diagnosticRetablissement || pauseRetablie) {
        return NextResponse.json({
          error: `La désactivation n’a pas été confirmée et l’état Vercel est incertain. Échec (${diagnostic}); rétablissement protection (${diagnosticRetablissement ?? "réussie"}), pause (${pauseRetablie ?? "réussie"}). Vérifiez le projet avant de réessayer.`,
        }, { status: 503 });
      }
      return NextResponse.json({
        error: `${error instanceof Error ? error.message : "La désactivation publique a échoué."} Le site n’a pas été archivé. Diagnostic Vercel : ${diagnostic}${pauseRetablie ? `; rétablissement de la pause : ${pauseRetablie}` : ""}.`,
      }, { status: 503 });
    }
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
    if (site.archive_vercel_pause_state_saved) {
      if (typeof site.archive_vercel_project_paused_before !== "boolean") {
        return NextResponse.json({ error: "L’état de pause Vercel d’origine est illisible. Le site reste désactivé." }, { status: 503 });
      }
      pauseAvant = site.archive_vercel_project_paused_before;
      if (pauseAvant) {
        return NextResponse.json({
          error: "Le projet était déjà en pause avant cette suspension. Il reste en pause afin de préserver son état antérieur ; vérifiez-le dans Vercel avant de réessayer.",
        }, { status: 409 });
      }
      pauseStateSauvegarde = true;
    }
    try {
      protectionVercelModifiee = true;
      await reglerProtectionVercel(projectId, token, protectionAvant);
      if (pauseStateSauvegarde) {
        pauseVercelModifiee = true;
        await reglerPauseVercel(projectId, token, false);
      }
      if (site.url) {
        const verification = await verifierUrlPubliqueAccessible(site.url);
        if (!verification.verifie) {
          throw new ErreurVercelApi(`La vérification publique a échoué : ${verification.detail}`);
        }
      }
    } catch (error) {
      const diagnostic = diagnosticErreurVercel(error);
      console.error("[mgs-admin-sites] Restauration publique Vercel impossible.", diagnostic);
      const diagnosticRetablissement = await retablirProtectionApresEchec(projectId, token, PROTECTION_VERCEL_TOUT);
      let pauseRetablie: string | null = null;
      if (pauseStateSauvegarde) {
        try {
          await reglerPauseVercel(projectId, token, true);
        } catch (erreurPause) {
          pauseRetablie = diagnosticErreurVercel(erreurPause);
        }
      }
      return NextResponse.json({
        error: diagnosticRetablissement || pauseRetablie
          ? `La restauration publique a échoué (Vercel : ${diagnostic}) et le rétablissement de l’état suspendu a échoué (protection : ${diagnosticRetablissement ?? "réussie"}; pause : ${pauseRetablie ?? "réussie"}). Vérifiez le projet avant toute nouvelle action.`
          : `${error instanceof Error ? error.message : "La restauration publique a échoué."} Le site reste désactivé. Diagnostic Vercel : ${diagnostic}.`,
      }, { status: 503 });
    }
  }

  if (action === "restaurer" && !site.archive_vercel_protection_saved && site.url) {
    if (!projectId || !token) {
      return NextResponse.json({
        error: "Le projet Vercel ou son jeton est indisponible. L’accès public n’a pas pu être vérifié ; le site reste archivé.",
      }, { status: 503 });
    }
    try {
      const etat = await lireProjetVercel(projectId, token);
      if (etat.paused) {
        return NextResponse.json({
          error: "Le projet Vercel est toujours en pause. Le site reste archivé jusqu’à ce que son accès public soit rétabli.",
        }, { status: 409 });
      }
    } catch (error) {
      return NextResponse.json({
        error: `${error instanceof Error ? error.message : "Le projet Vercel n’a pas pu être vérifié."} Le site reste archivé.`,
      }, { status: 503 });
    }
    const verification = await verifierUrlPubliqueAccessible(site.url);
    if (!verification.verifie) {
      return NextResponse.json({
        error: `${verification.detail} Le site reste archivé.`,
      }, { status: 503 });
    }
  }

  const valeurs = action === "archiver"
    ? {
        archived_at: transition.archivedAt,
        archive_vercel_sso_protection: protectionAvant,
        archive_vercel_protection_saved: protectionVercelSauvegardee,
        archive_vercel_project_paused_before: pauseStateSauvegarde ? pauseAvant : null,
        archive_vercel_pause_state_saved: pauseStateSauvegarde,
        archive_suspension_reason: parsed.data.raison || site.archive_suspension_reason ||
          "Suspension administrative depuis le Centre de contrôle.",
        archive_public_access_verified: Boolean(site.url),
      }
    : {
        archived_at: transition.archivedAt,
        archive_vercel_sso_protection: null,
        archive_vercel_protection_saved: false,
        archive_vercel_project_paused_before: null,
        archive_vercel_pause_state_saved: false,
        archive_suspension_reason: null,
        archive_public_access_verified: false,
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
    .select("id,archived_at,archive_vercel_protection_saved,archive_vercel_project_paused_before,archive_vercel_pause_state_saved,archive_suspension_reason,archive_public_access_verified")
    .maybeSingle();
  if (miseAJourErreur || !modifie) {
    if (miseAJourErreur) {
      console.error("[mgs-admin-sites] Transition d’archivage impossible.", miseAJourErreur.message);
    }
    if (projectId && token && (protectionVercelModifiee || pauseVercelModifiee)) {
      const retablie = protectionVercelModifiee
        ? await retablirProtectionApresEchec(
            projectId,
            token,
            action === "archiver" ? protectionAvant : PROTECTION_VERCEL_TOUT,
          )
        : null;
      let pauseRetablie: string | null = null;
      if (pauseVercelModifiee) {
        try {
          await reglerPauseVercel(projectId, token, action === "archiver" ? pauseAvant === true : true);
        } catch (error) {
          pauseRetablie = diagnosticErreurVercel(error);
        }
      }
      if (retablie || pauseRetablie) {
        return NextResponse.json({
          error: `La base n’a pas confirmé l’opération et Vercel n’a pas pu rétablir l’état précédent (protection : ${retablie ?? "rétablie"}; pause : ${pauseRetablie ?? "rétablie"}). Vérifiez le projet avant toute nouvelle action.`,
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
      archive_vercel_project_paused_before: site.archive_vercel_project_paused_before ?? null,
      archive_vercel_pause_state_saved: Boolean(site.archive_vercel_pause_state_saved),
      archive_public_access_verified: Boolean(site.archive_public_access_verified),
    },
    apres: {
      archived_at: modifie.archived_at ?? null,
      archive_vercel_protection_saved: Boolean(modifie.archive_vercel_protection_saved),
      archive_vercel_project_paused_before: modifie.archive_vercel_project_paused_before ?? null,
      archive_vercel_pause_state_saved: Boolean(modifie.archive_vercel_pause_state_saved),
      archive_public_access_verified: Boolean(modifie.archive_public_access_verified),
    },
    detail: {
      tenant_id: tenantId,
      ressources_externes_supprimees: false,
      raison: action === "archiver" ? valeurs.archive_suspension_reason : null,
      verification_publique: site.url ? "confirmée avant écriture" : "non disponible : aucune URL enregistrée",
      protection_publique_vercel: protectionVercelModifiee
        ? action
        : projectId ? "configuration Vercel inchangée" : "aucun projet Vercel lié",
      pause_vercel: pauseVercelModifiee ? action : "configuration Vercel inchangée ou pause indisponible",
    },
  });

  return NextResponse.json({
    ok: true,
    archived_at: modifie.archived_at ?? null,
    public_access_disabled: Boolean(modifie.archive_vercel_protection_saved),
    public_access_verified: Boolean(modifie.archive_public_access_verified),
  });
}
