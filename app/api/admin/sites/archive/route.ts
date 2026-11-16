import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { siteEstProtege } from "@/lib/site-critical";
import {
  creerOperation,
  operationEnCours,
  derniereOperationIncomplete,
  journaliserEtape,
  terminerOperation,
  type OperationSite,
} from "@/lib/site-operations";
import {
  lireProtectionVercel,
  lireCodeErreurVercel,
  protectionVercelIdentique,
  PROTECTION_VERCEL_TOUT,
  type ProtectionVercel,
} from "@/lib/site-public-access";
import {
  listerDeploiementsProjet,
  inventaireUrlsPubliques,
  poserSiteSuspended,
  supprimerSiteSuspended,
  lireSiteSuspended,
  redemarrerDepuisDernierReady,
  attendreDeploiementReady,
  type AccesVercel,
} from "@/lib/vercel-suspension";
import { sitePossedeEspace, transitionArchiveSite } from "@/lib/site-archive-policy";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  verifierUrlPubliqueAccessible,
  verifierUrlsPubliquesBloquees,
  prendreEmpreintes,
} from "@/lib/site-public-verification";

/** Motif ferme : obligatoire pour une suspension, conserve pour information. */
const MOTIFS = {
  impaye: "Impayé",
  demande_client: "Demande du client",
  abus: "Abus",
  maintenance: "Maintenance",
  autre: "Autre",
} as const;
type Motif = keyof typeof MOTIFS;
const MOTIFS_VALIDES = Object.keys(MOTIFS) as [Motif, ...Motif[]];

const schema = z.object({
  site_id: z.string().uuid(),
  action: z.enum(["archiver", "restaurer", "reprendre"]),
  raison: z.enum(MOTIFS_VALIDES).optional(),
  commentaire: z.string().trim().max(300).optional(),
});

export const maxDuration = 300;

const VERCEL_API = "https://api.vercel.com";
const DELAI_VERCEL_MS = 8_000;

type ProjetVercel = { id?: unknown; paused?: unknown; ssoProtection?: unknown };
type EtatProjetVercel = { paused: boolean; protection: ProtectionVercel | null; name: string | null };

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

function estRefusPlan(error: unknown): boolean {
  return error instanceof ErreurVercelApi
    && (error.statut === 402 || error.statut === 403);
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
  const projet = payload as (ProjetVercel & { name?: unknown }) | null;
  if (projet?.id !== projectId || typeof projet.paused !== "boolean") {
    console.error("[mgs-admin-sites] Réponse du projet Vercel non conforme.");
    throw new ErreurVercelApi("Le projet Vercel n’a pas pu être vérifié.");
  }
  const protection = lireProtectionVercel(projet.ssoProtection);
  if (!protection.valide) {
    console.error("[mgs-admin-sites] Protection Vercel illisible.");
    throw new ErreurVercelApi("La configuration de protection Vercel n’a pas pu être sauvegardée.");
  }
  return { paused: projet.paused, protection: protection.protection, name: typeof projet.name === "string" ? projet.name : null };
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

function etiquetteMotif(raison: string | undefined, commentaire: string | undefined): string | null {
  if (!raison) return null;
  const base = MOTIFS[raison as Motif] ?? raison;
  const suffixe = commentaire?.trim();
  return suffixe ? `${base} — ${suffixe}` : base;
}

/**
 * GET — aperçu de l'inventaire public du site avant confirmation.
 * Lecture seule : jetons lus côté serveur, aucune écriture.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const siteId = url.searchParams.get("site_id");
  if (!siteId || !/^[0-9a-f-]{36}$/i.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const { data: site, error } = await admin
    .from("sites")
    .select("id,url,vercel_project_id")
    .eq("id", siteId)
    .maybeSingle();
  if (error || !site) {
    return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
  }

  const projectId = typeof site.vercel_project_id === "string" ? site.vercel_project_id : null;
  const jetons = projectId ? await jetonsSite(siteId) : { vercelToken: undefined, vercelTeamId: undefined };
  const acces: AccesVercel | undefined = jetons.vercelToken
    ? { token: jetons.vercelToken, teamId: jetons.vercelTeamId }
    : undefined;

  if (!projectId || !acces) {
    return NextResponse.json({ urls: site.url ? [{ url: site.url, source: "site" }] : [] });
  }
  let nomProjet: string | null = null;
  try {
    nomProjet = (await lireProjetVercel(projectId, acces)).name;
  } catch {
    nomProjet = null;
  }
  const inventaire = await inventaireUrlsPubliques(
    { url: site.url },
    projectId,
    nomProjet,
    acces,
  ).catch(() => (site.url ? [{ url: site.url, source: "site" as const, hote: new URL(site.url).hostname }] : []));
  return NextResponse.json({ urls: inventaire.map(({ url: u, source }) => ({ url: u, source })) });
}

/**
 * Archive ou restaure un site.
 *
 * Le detail des couches de blocage, dans l'ordre :
 *   A. mise en pause du projet (si le plan Vercel le permet) ;
 *   B. protection SSO du projet sur toutes les URL de deploiements ;
 *   C. SITE_SUSPENDED=true + redeployement depuis le dernier READY, la page
 *      503 du middleware du site prend le relais (projets crees via le
 *      modele : le middleware est injecte a la creation) ;
 *   D. pare-feu Vercel : non implemente (depend du plan), ignore.
 * La verification par requete HTTP reelle de CHAQUE URL de l'inventaire est
 * l'unique arbitre du succes : aucune URL 2xx residuelle ne peut etre
 * declaree "suspendue".
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site ou action invalide." }, { status: 400 });

  const admin = getAdminClient();
  const { data: site, error: lectureErreur } = await admin
    .from("sites")
    .select("id,tenant_id,url,vercel_project_id,archived_at,archive_vercel_sso_protection,archive_vercel_protection_saved,archive_vercel_project_paused_before,archive_vercel_pause_state_saved,archive_suspension_reason,archive_public_access_verified,protected,tenant:tenants!inner(id,status)")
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
  if (action === "archiver" && !parsed.data.raison) {
    return NextResponse.json({ error: "Le motif est obligatoire : impayé, demande du client, abus, maintenance ou autre." }, { status: 400 });
  }

  // Lecture prealable du projet (une seule fois) : nom reel requis pour la
  // liste des projets proteges, etat initial reutilise par la suspension.
  const projectId = typeof site.vercel_project_id === "string" ? site.vercel_project_id : null;
  const jetons = await jetonsSite(site.id);
  const token: AccesVercel | undefined = jetons.vercelToken
    ? { token: jetons.vercelToken, teamId: jetons.vercelTeamId }
    : undefined;
  let etatPreliminaire: Awaited<ReturnType<typeof lireProjetVercel>> | null = null;
  if (action !== "restaurer" && projectId && token) {
    try {
      etatPreliminaire = await lireProjetVercel(projectId, token);
    } catch (error) {
      return NextResponse.json({
        error: `La protection du projet n’a pas pu être vérifiée : ${diagnosticErreurVercel(error)}. Rien n’a été modifié.`,
      }, { status: 503 });
    }
  }

  let protege: boolean;
  try {
    protege = await siteEstProtege(admin, {
      protected: (site as { protected?: boolean | null }).protected ?? null,
      url: site.url,
    }, etatPreliminaire?.name ?? null);
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : "La protection du projet n’a pas pu être vérifiée.",
    }, { status: 503 });
  }
  if (protege && action !== "restaurer") {
    return NextResponse.json({
      error: "Ce projet est protégé (plateforme ou vitrine MindGraphix). Suspension et suppression refusées.",
    }, { status: 409 });
  }
  const enCours = await operationEnCours(admin, site.id);
  if (enCours) {
    return NextResponse.json({
      error: `Une opération est déjà en cours sur ce site (par ${enCours.requested_by}). Patientez ou consultez l’historique.`,
    }, { status: 409 });
  }

  const transition = transitionArchiveSite(action === "reprendre" ? "archiver" : action, site.archived_at ?? null, new Date().toISOString());
  if (!transition.modifie && action === "restaurer") {
    return NextResponse.json({
      ok: true,
      archived_at: transition.archivedAt,
      public_access_disabled: Boolean(site.archive_vercel_protection_saved),
      public_access_verified: Boolean(site.archive_public_access_verified),
    }, { status: 200 });
  }

  if (site.url && !projectId) {
    return NextResponse.json({
      error: "L’action est refusée : aucun projet Vercel n’est relié pour confirmer l’état de l’accès public.",
    }, { status: 409 });
  }
  const modifieProtectionPublique =
    action !== "restaurer" ? Boolean(projectId) : Boolean(site.archive_vercel_protection_saved);
  if (modifieProtectionPublique && !roleAutorisePermission(authorization.role, "vercel.deploy")) {
    return NextResponse.json({ error: "Le rôle actuel ne peut pas modifier la protection publique Vercel." }, { status: 403 });
  }

  const raisonEtiquette = etiquetteMotif(parsed.data.raison, parsed.data.commentaire);
  const snapshotMotif = action === "reprendre" ? site.archive_suspension_reason : raisonEtiquette;

  if (action !== "restaurer" && projectId) {
    // ---------- Couche 0 : état avant, inventaire et secours ---------------
    if (!token) {
      return NextResponse.json({ error: "La protection Vercel n’est pas configurée. Le site n’a pas été désactivé." }, { status: 503 });
    }
    let operation: OperationSite | null = null;
    let protectionAvant: ProtectionVercel | null = null;
    let protectionVercelSauvegardee = false;
    let protectionVercelModifiee = false;
    let pauseAvant: boolean | null = null;
    let pauseStateSauvegarde = false;
    let pauseVercelModifiee = false;
    let coucheCPosee = false;
    let inventaire: { url: string; source: "site" | "domaine" | "deploiement"; hote: string }[] = [];
    let empreintes: Map<string, { hash: string; titre: string | null } | null> = new Map();
    let verification: Awaited<ReturnType<typeof verifierUrlsPubliquesBloquees>>["resultats"] = [];

    try {
      const etatAvant = etatPreliminaire ?? (await lireProjetVercel(projectId, token));
      inventaire = await inventaireUrlsPubliques({ url: site.url }, projectId, etatAvant.name, token);
      empreintes = await prendreEmpreintes(inventaire.map((entry) => entry.url));
      const dernierReady = (await listerDeploiementsProjet(projectId, token, 20)
        .catch(() => [])).find((deploiement) => deploiement.readyState === "READY" && deploiement.target === "production");

      // Reprendre : l'operation precedente porte deja l'intention et le snapshot.
      const operationPrecedente = action === "reprendre" ? await derniereOperationIncomplete(admin, site.id, "archiver") : null;
      const snapshot = {
        paused: etatAvant.paused,
        ssoProtection: etatAvant.protection,
        dernier_deploiement_ready: dernierReady?.uid ?? null,
        raison: snapshotMotif,
        site_suspend_avant: await lireSiteSuspended(projectId, token).catch(() => null),
        inventaire: inventaire.map(({ url, source, hote }) => ({ url, source, hote })),
        reference: Object.fromEntries([...empreintes].map(([cle, valeur]) => [cle, valeur])),
      };

      if (action === "reprendre" && operationPrecedente) {
        operation = operationPrecedente;
        const { error } = await admin
          .from("site_operations")
          .update({ status: "running", started_at: new Date().toISOString() })
          .eq("id", operation.id);
        if (error) throw new Error("L’opération précédente n’a pas pu être reprise.");
      } else {
        operation = await creerOperation(admin, {
          siteId: site.id,
          type: "archiver",
          requestedBy: authorization.email,
          raison: snapshotMotif,
          environnement: "production",
          snapshotBefore: snapshot,
        });
      }
      await journaliserEtape(admin, operation.id, "inventaire", "succeeded", `${inventaire.length} URL publique(s) repertoriee(s)`);

      const protectionExistante = site.archive_vercel_protection_saved
        ? lireProtectionVercel(site.archive_vercel_sso_protection)
        : { valide: true as const, protection: etatAvant.protection };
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

      // ---------- Couche A : pause du projet -------------------------------
      if (!etatAvant.paused) {
        pauseVercelModifiee = true;
        await journaliserEtape(admin, operation.id, "pause_projet", "running");
        try {
          await reglerPauseVercel(projectId, token, true);
          await journaliserEtape(admin, operation.id, "pause_projet", "succeeded");
        } catch (error) {
          // Un refus 402/403 (plan insuffisant) n'empeche pas B et C : il est
          // journalise et affiche, la verification par requete decide du reste.
          await journaliserEtape(
            admin,
            operation.id,
            "pause_projet",
            estRefusPlan(error) ? "failed" : "failed",
            estRefusPlan(error) ? "Plan Vercel insuffisant pour la pause (HTTP 402/403)" : diagnosticErreurVercel(error),
          );
          pauseVercelModifiee = false;
        }
      } else {
        await journaliserEtape(admin, operation.id, "pause_projet", "skipped", "le projet etait deja en pause avant la suspension");
      }

      // ---------- Couche B : protection SSO ---------------------------------
      if (!protectionVercelIdentique(etatAvant.protection, PROTECTION_VERCEL_TOUT)) {
        protectionVercelModifiee = true;
        await journaliserEtape(admin, operation.id, "protection_sso", "running");
        await reglerProtectionVercel(projectId, token, PROTECTION_VERCEL_TOUT);
        await journaliserEtape(admin, operation.id, "protection_sso", "succeeded");
      } else {
        await journaliserEtape(admin, operation.id, "protection_sso", "skipped", "la protection demandee etait deja active");
      }

      // ---------- Verification reelle par URL ------------------------------
      await journaliserEtape(admin, operation.id, "verification_urls", "running", "sonde HTTP sur chaque URL de l'inventaire");
      const resultatVerification = await verifierUrlsPubliquesBloquees(
        inventaire,
        empreintes,
      );
      verification = resultatVerification.resultats;
      const compterBloquees = (resultats: typeof verification) =>
        resultats.filter((resultat) => resultat.bloquee !== "non").length;
      await journaliserEtape(
        admin,
        operation.id,
        "verification_urls",
        resultatVerification.toutesBloquees ? "succeeded" : "failed",
        `${compterBloquees(verification)}/${verification.length} URL bloquee(s)`,
      );

      // ---------- Couche C : SITE_SUSPENDED + redeployement ---------------
      if (!resultatVerification.toutesBloquees) {
        await journaliserEtape(admin, operation.id, "site_suspended", "running", "SITE_SUSPENDED=true + redeployement");
        try {
          await poserSiteSuspended(projectId, token, "true");
          coucheCPosee = true;
          const { deploymentId } = await redemarrerDepuisDernierReady(projectId, token);
          await journaliserEtape(admin, operation.id, "redeployement", "running", deploymentId);
          const attente = await attendreDeploiementReady(deploymentId, token);
          if (attente.etat !== "READY") {
            throw new Error(
              attente.etat === "TIMEOUT"
                ? "Le deploiement de relance n'a pas abouti dans les 5 minutes."
                : `Le deploiement de relance est en echec (${attente.etat}).${attente.detail ? ` ${attente.detail}` : ""}`,
            );
          }
          await journaliserEtape(admin, operation.id, "redeployement", "succeeded", deploymentId);
          await journaliserEtape(admin, operation.id, "verification_urls", "running", "re-sonde apres couche C");
          const reVerification = await verifierUrlsPubliquesBloquees(inventaire, empreintes);
          verification = reVerification.resultats;
          await journaliserEtape(
            admin,
            operation.id,
            "verification_urls",
            reVerification.toutesBloquees ? "succeeded" : "failed",
            `${compterBloquees(reVerification.resultats)}/${reVerification.resultats.length} URL bloquee(s) apres couche C`,
          );
        } catch (error) {
          await journaliserEtape(admin, operation.id, "site_suspended", "failed", diagnosticErreurVercel(error));
          throw error;
        }
      } else {
        await journaliserEtape(admin, operation.id, "site_suspended", "skipped", "toutes les URL etaient deja bloquees par les couches A et B");
      }

      const toutesBloquees = verification.every((resultat) => resultat.bloquee !== "non");
      const dejaHs = verification.every((resultat) => resultat.bloquee === "deja_hs");

      // ---------- Ecriture en base -----------------------------------------
      const valeurs = {
        archived_at: new Date().toISOString(),
        archive_vercel_sso_protection: protectionAvant,
        archive_vercel_protection_saved: protectionVercelSauvegardee,
        archive_vercel_project_paused_before: pauseStateSauvegarde ? pauseAvant : null,
        archive_vercel_pause_state_saved: pauseStateSauvegarde,
        archive_suspension_reason: snapshotMotif || site.archive_suspension_reason || "Suspension administrative depuis le Centre de contrôle.",
        archive_public_access_verified: toutesBloquees && !dejaHs,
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
        await journaliserEtape(admin, operation.id, "base", "failed", miseAJourErreur?.message ?? "ecriture refusee (etat inchange)");
        // Les blocages applicatifs restent en place : les defaire sans que
        // l'administrateur ne le demande rouvrirait le site sans trace.
        // Une seule relance de l'ecriture, ensuite l'operation est marquee
        // echouee et le journal garde la trace pour reprise manuelle.
        const { error: reessaiErreur } = await admin
          .from("sites")
          .update(valeurs)
          .eq("id", site.id)
          .maybeSingle();
        await terminerOperation(admin, operation.id, "failed", { verification });
        if (!reessaiErreur) {
          await journaliserAction(admin, authorization.email, {
            action: "site_archive_echec",
            cible: "sites",
            cible_id: site.id,
            detail: { tenant_id: tenantId, operation_id: operation.id, diagnostic: "base ecrite au second essai", verification },
          });
          return NextResponse.json({
            ok: true,
            status: "partial",
            operation_id: operation.id,
            archived_at: valeurs.archived_at,
            public_access_verified: false,
            verification,
            error: "La base n’avait pas confirmé l’opération au premier essai ; elle a été enregistrée au second. Vérifiez l’affichage dans la fiche du site.",
          }, { status: 503 });
        }
        await journaliserAction(admin, authorization.email, {
          action: "site_archive_echec",
          cible: "sites",
          cible_id: site.id,
          detail: { tenant_id: tenantId, operation_id: operation.id, diagnostic: miseAJourErreur?.message ?? "ecriture refusee", verification },
        });
        return NextResponse.json({
          error: "Vercel a appliqué les blocages mais la base n’a pas pu être mise à jour. L’affichage peut rester « actif » : vérifiez le site dans Vercel AVANT toute nouvelle action. Rien n’a été défait côté Vercel.",
          status: "failed",
          operation_id: operation.id,
          verification,
        }, { status: 503 });
      }

      await journaliserEtape(admin, operation.id, "base", "succeeded");
      await terminerOperation(admin, operation.id, toutesBloquees ? "succeeded" : "partial", verification);

      const nomAction = "site_archive";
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
          archive_suspension_reason: modifie.archive_suspension_reason ?? null,
          archive_public_access_verified: Boolean(modifie.archive_public_access_verified),
        },
        detail: {
          tenant_id: tenantId,
          ressources_externes_supprimees: false,
          raison: snapshotMotif,
          operation_id: operation.id,
          protection_publique_vercel: protectionVercelModifiee ? "archiver" : "configuration Vercel inchangée",
          pause_vercel: pauseVercelModifiee ? "archiver" : "configuration Vercel inchangée ou pause indisponible",
          couche_c: coucheCPosee ? "SITE_SUSPENDED=true + redeployement READY" : "non requise ou non aboutie",
          urls: verification,
        },
      });

      if (!toutesBloquees) {
        const restantes = verification.filter((resultat) => resultat.bloquee === "non").map((r) => r.url);
        return NextResponse.json({
          ok: false,
          status: "partial",
          operation_id: operation.id,
          archived_at: modifie.archived_at,
          public_access_verified: false,
          verification,
          error: `Suspension partielle : ${restantes.length} URL publique${restantes.length > 1 ? "s" : ""} encore accessible${restantes.length > 1 ? "s" : ""} (${restantes.join(", ")}). Réessayez depuis l’historique de l’opération.`,
        }, { status: 503 });
      }
      return NextResponse.json({
        ok: true,
        status: "succeeded",
        operation_id: operation.id,
        archived_at: modifie.archived_at,
        public_access_disabled: Boolean(modifie.archive_vercel_protection_saved),
        public_access_verified: Boolean(modifie.archive_public_access_verified),
        verification,
      });
    } catch (error) {
      const diagnostic = diagnosticErreurVercel(error);
      const aApplique = pauseVercelModifiee || protectionVercelModifiee || coucheCPosee;
      const urlEncoreAccessible = verification.filter((resultat) => resultat.bloquee === "non").map((resultat) => resultat.url);
      const toutBloque = verification.length > 0 && verification.every((resultat) => resultat.bloquee !== "non");
      console.error("[mgs-admin-sites] Suspension partielle ou impossible.", { diagnostic, aApplique, urlEncoreAccessible });
      if (operation) {
        await journaliserEtape(admin, operation.id, "echec", "failed", diagnostic);
        await terminerOperation(admin, operation.id, aApplique ? "partial" : "failed", { verification });
      }
      const partial = aApplique
        ? {
            archived_at: new Date().toISOString(),
            archive_vercel_sso_protection: protectionAvant ?? site.archive_vercel_sso_protection ?? null,
            archive_vercel_protection_saved: protectionVercelSauvegardee,
            archive_vercel_project_paused_before: pauseStateSauvegarde ? pauseAvant : site.archive_vercel_project_paused_before ?? null,
            archive_vercel_pause_state_saved: pauseStateSauvegarde,
            archive_suspension_reason: snapshotMotif || site.archive_suspension_reason || "Suspension administrative depuis le Centre de contrôle.",
            archive_public_access_verified: toutBloque,
          }
        : null;
      if (partial) {
        // Les blocages applicatifs restent en place : les defaire sans que
        // l'administrateur ne le demande rouvrirait le site sans trace. On
        // enregistre l'etat partiel (archive mais non verifie) et la fiche
        // propose « Reprendre la suspension ».
        const { error: erreurPartial } = await admin.from("sites").update(partial).eq("id", site.id).eq("tenant_id", tenantId);
        if (erreurPartial) {
          console.error("[mgs-admin-sites] Écriture de la suspension partielle impossible.", erreurPartial.message);
        }
      }
      await journaliserAction(admin, authorization.email, {
        action: "site_archive_echec",
        cible: "sites",
        cible_id: site.id,
        detail: { tenant_id: tenantId, operation_id: operation?.id ?? null, diagnostic, applique: aApplique, verification },
      });
      if (aApplique) {
        return NextResponse.json({
          ok: false,
          status: "partial",
          operation_id: operation?.id ?? null,
          archived_at: partial?.archived_at ?? null,
          public_access_verified: false,
          verification,
          error: urlEncoreAccessible.length > 0
            ? `Suspension partielle : les blocages appliqués sont conservés, ${urlEncoreAccessible.length} URL publique${urlEncoreAccessible.length > 1 ? "s" : ""} encore accessible${urlEncoreAccessible.length > 1 ? "s" : ""} (${urlEncoreAccessible.join(", ")}). Utilisez « Reprendre la suspension » dans la fiche du site.`
            : `Suspension partielle : les blocages appliqués sont conservés, mais la vérification n’a pas pu être confirmée (${diagnostic}). Vérifiez l’affichage, puis utilisez « Reprendre la suspension ».`,
        }, { status: 503 });
      }
      return NextResponse.json({
        error: `${error instanceof Error ? error.message : "La suspension a échoué."} Rien n’a été appliqué. Diagnostic Vercel : ${diagnostic}.`,
        status: "failed",
        operation_id: operation?.id ?? null,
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
    const protectionAvantRestore = protectionSauvegardee.protection;
    if (site.archive_vercel_pause_state_saved) {
      if (typeof site.archive_vercel_project_paused_before !== "boolean") {
        return NextResponse.json({ error: "L’état de pause Vercel d’origine est illisible. Le site reste désactivé." }, { status: 503 });
      }
      const pauseAvantRestore = site.archive_vercel_project_paused_before;
      if (pauseAvantRestore) {
        return NextResponse.json({
          error: "Le projet était déjà en pause avant cette suspension. Il reste en pause afin de préserver son état antérieur ; vérifiez-le dans Vercel avant de réessayer.",
        }, { status: 409 });
      }
    }
    const operation = await creerOperation(admin, {
      siteId: site.id,
      type: "restaurer",
      requestedBy: authorization.email,
      environnement: "production",
      snapshotBefore: { ssoProtection: protectionAvantRestore },
    });
    try {
      await journaliserEtape(admin, operation.id, "protection_sso", "running", "restauration de la configuration d'origine");
      await reglerProtectionVercel(projectId, token, protectionAvantRestore);
      await journaliserEtape(admin, operation.id, "protection_sso", "succeeded");

      if (site.archive_vercel_pause_state_saved) {
        await journaliserEtape(admin, operation.id, "pause_projet", "running", "retrait de la pause");
        await reglerPauseVercel(projectId, token, false);
        await journaliserEtape(admin, operation.id, "pause_projet", "succeeded");
      } else {
        await journaliserEtape(admin, operation.id, "pause_projet", "skipped", "aucune pause sauvegardee a retirer");
      }

      const siteSuspend = await lireSiteSuspended(projectId, token).catch(() => null);
      if (siteSuspend === "true") {
        await supprimerSiteSuspended(projectId, token);
        await journaliserEtape(admin, operation.id, "site_suspended", "succeeded", "variable SITE_SUSPENDED supprimee");
      } else {
        await journaliserEtape(admin, operation.id, "site_suspended", "skipped", "la variable n'existe pas (jamais posee)");
      }

      if (site.url) {
        await journaliserEtape(admin, operation.id, "verification_urls", "running", site.url);
        const verification = await verifierUrlPubliqueAccessible(site.url);
        if (!verification.verifie) {
          throw new ErreurVercelApi(`La vérification publique a échoué : ${verification.detail}`);
        }
        await journaliserEtape(admin, operation.id, "verification_urls", "succeeded", site.url);
      }
      await journaliserEtape(admin, operation.id, "base", "running");
    } catch (error) {
      const diagnostic = diagnosticErreurVercel(error);
      console.error("[mgs-admin-sites] Restauration publique Vercel impossible.", diagnostic);
      await journaliserEtape(admin, operation.id, "echec", "failed", diagnostic);
      await terminerOperation(admin, operation.id, "failed");
      const diagnosticRetablissement = await retablirProtectionApresEchec(projectId, token, PROTECTION_VERCEL_TOUT);
      let pauseRetablie: string | null = null;
      if (site.archive_vercel_pause_state_saved) {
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

    const valeurs = {
      archived_at: null as string | null,
      archive_vercel_sso_protection: null,
      archive_vercel_protection_saved: false,
      archive_vercel_project_paused_before: null,
      archive_vercel_pause_state_saved: false,
      archive_suspension_reason: null,
      archive_public_access_verified: false,
    };

    const misAJour = admin
      .from("sites")
      .update(valeurs)
      .eq("id", site.id)
      .eq("tenant_id", tenantId)
      .not("archived_at", "is", null)
      .select("id,archived_at,archive_suspension_reason")
      .maybeSingle();
    const { data: modifie, error: miseAJourErreur } = await misAJour;
    if (miseAJourErreur || !modifie) {
      return NextResponse.json({
        error: "Le site a été rétabli côté Vercel mais la base n’a pas pu être mise à jour. Rechargez la liste avant toute nouvelle action.",
      }, { status: 503 });
    }
    await journaliserEtape(admin, operation.id, "base", "succeeded");
    await terminerOperation(admin, operation.id, "succeeded");
    await journaliserAction(admin, authorization.email, {
      action: "site_restaure",
      cible: "sites",
      cible_id: site.id,
      avant: { archived_at: site.archived_at ?? null },
      apres: { archived_at: null },
      detail: { tenant_id: tenantId, operation_id: operation.id },
    });
    return NextResponse.json({
      ok: true,
      status: "succeeded",
      operation_id: operation.id,
      archived_at: null,
      public_access_disabled: false,
      public_access_verified: false,
    });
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
    const misAJour = admin
      .from("sites")
      .update({
        archived_at: null,
        archive_vercel_sso_protection: null,
        archive_vercel_protection_saved: false,
        archive_vercel_project_paused_before: null,
        archive_vercel_pause_state_saved: false,
        archive_suspension_reason: null,
        archive_public_access_verified: false,
      })
      .eq("id", site.id)
      .eq("tenant_id", tenantId)
      .not("archived_at", "is", null)
      .select("id")
      .maybeSingle();
    const { data: modifie, error: miseAJourErreur } = await misAJour;
    if (miseAJourErreur || !modifie) {
      return NextResponse.json({ error: "L’état du site n’a pas pu être modifié." }, { status: 503 });
    }
    await journaliserAction(admin, authorization.email, {
      action: "site_restaure",
      cible: "sites",
      cible_id: site.id,
      avant: { archived_at: site.archived_at ?? null },
      apres: { archived_at: null },
      detail: { tenant_id: tenantId },
    });
    return NextResponse.json({ ok: true, archived_at: null, public_access_disabled: false, public_access_verified: false });
  }

  if (action === "restaurer") {
    // Aucune ressource publique n'etait verrouillee : simple bascule en base.
    const misAJour = admin
      .from("sites")
      .update({
        archived_at: null,
        archive_suspension_reason: null,
        archive_public_access_verified: false,
      })
      .eq("id", site.id)
      .eq("tenant_id", tenantId)
      .not("archived_at", "is", null)
      .select("id")
      .maybeSingle();
    const { data: modifie, error: miseAJourErreur } = await misAJour;
    if (miseAJourErreur || !modifie) {
      return NextResponse.json({ error: "L’état du site n’a pas pu être modifié." }, { status: 503 });
    }
    await journaliserAction(admin, authorization.email, {
      action: "site_restaure",
      cible: "sites",
      cible_id: site.id,
      avant: { archived_at: site.archived_at ?? null },
      apres: { archived_at: null },
      detail: { tenant_id: tenantId },
    });
    return NextResponse.json({ ok: true, archived_at: null, public_access_disabled: false, public_access_verified: false });
  }

  return NextResponse.json({ error: "Action non prise en charge." }, { status: 400 });
}
