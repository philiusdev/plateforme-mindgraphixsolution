import { z } from "zod";
import {
  lireProtectionVercel,
  protectionVercelIdentique,
  PROTECTION_VERCEL_TOUT,
  type ProtectionVercel,
} from "@/lib/site-public-access";
import {
  lireProtectionProjetVercel,
  reglerProtectionProjetVercel,
  retablirProtectionProjetVercel,
  type AccesVercel,
} from "@/lib/vercel-protection";
import {
  verifierUrlPubliqueAccessible,
  verifierUrlPubliqueSuspendue,
} from "@/lib/site-public-verification";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { appliquerParLots } from "@/lib/parallele-borne";
import { getAdminClient } from "@/lib/supabase-admin";

type StatutTenant = "active" | "suspended";
type SiteTenant = {
  id: string;
  url: string | null;
  vercel_project_id: string | null;
  archived_at: string | null;
  archive_vercel_protection_saved: boolean;
  tenant_suspension_vercel_sso_protection: unknown;
  tenant_suspension_vercel_protection_saved: boolean;
};
const COLONNES_SITES = "id,url,vercel_project_id,archived_at,archive_vercel_protection_saved,tenant_suspension_vercel_sso_protection,tenant_suspension_vercel_protection_saved";
const siteTenantSchema = z.object({
  id: z.string().uuid(),
  url: z.string().nullable(),
  vercel_project_id: z.string().nullable(),
  archived_at: z.string().nullable(),
  archive_vercel_protection_saved: z.boolean(),
  tenant_suspension_vercel_sso_protection: z.unknown(),
  tenant_suspension_vercel_protection_saved: z.boolean(),
});
type GroupeProjet = {
  projectId: string;
  acces: AccesVercel;
  sites: SiteTenant[];
  protectionAvant: ProtectionVercel | null;
  protectionCible: ProtectionVercel | null;
  modifie: boolean;
};

const CONCURRENCE_PROJETS_VERCEL = 8;
const TAILLE_LOT_PROJETS_VERCEL = 100;

export type ResultatStatutTenant =
  | { ok: true; changed: boolean; before: StatutTenant; after: StatutTenant; publicSites: number }
  | { ok: false; status: 404 | 409 | 503; error: string };

function erreur(status: 404 | 409 | 503, error: string): ResultatStatutTenant {
  return { ok: false, status, error };
}

function protectionSauvegardee(site: SiteTenant): ProtectionVercel | null | undefined {
  const protection = lireProtectionVercel(site.tenant_suspension_vercel_sso_protection);
  return protection.valide ? protection.protection : undefined;
}

async function preparerGroupes(
  sites: SiteTenant[],
): Promise<{ groupes: GroupeProjet[] } | { erreur: ResultatStatutTenant }> {
  const sansProjet = sites.find((site) => !site.vercel_project_id);
  if (sansProjet) {
    return {
      erreur: erreur(
        409,
        `Le site ${sansProjet.id} doit être relié à un projet Vercel avant de pouvoir suspendre ou réactiver son accès public.`,
      ),
    };
  }
  const sitesAvecProjet = sites.filter(
    (site): site is SiteTenant & { vercel_project_id: string } => Boolean(site.vercel_project_id),
  );
  const accesSites = await appliquerParLots(sitesAvecProjet, CONCURRENCE_PROJETS_VERCEL, async (site) => ({
    site,
    jetons: await jetonsSite(site.id),
  }));
  const groupes = new Map<string, GroupeProjet>();
  for (const resultat of accesSites) {
    if (resultat.status === "rejected") {
      console.error("[mgs-admin-tenant] Lecture des identifiants Vercel impossible.", resultat.reason);
      return { erreur: erreur(503, "Les identifiants Vercel des sites sont indisponibles.") };
    }
    const { site, jetons } = resultat.value;
    if (!jetons.vercelToken) {
      return {
        erreur: erreur(
          503,
          jetons.erreur ?? `Les identifiants Vercel du site ${site.id} sont indisponibles.`,
        ),
      };
    }
    const acces = { token: jetons.vercelToken, teamId: jetons.vercelTeamId };
    const cle = JSON.stringify([site.vercel_project_id, acces.teamId ?? ""]);
    const groupe = groupes.get(cle);
    if (groupe) {
      groupe.sites.push(site);
    } else {
      groupes.set(cle, {
        projectId: site.vercel_project_id,
        acces,
        sites: [site],
        protectionAvant: null,
        protectionCible: null,
        modifie: false,
      });
    }
  }
  return { groupes: [...groupes.values()] };
}

async function verifierProjetsVercelIsoles(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
  groupes: GroupeProjet[],
): Promise<ResultatStatutTenant | null> {
  const projets = [...new Set(groupes.map((groupe) => groupe.projectId))];
  for (let debut = 0; debut < projets.length; debut += TAILLE_LOT_PROJETS_VERCEL) {
    const lot = projets.slice(debut, debut + TAILLE_LOT_PROJETS_VERCEL);
    const [autreEspace, sansEspace] = await Promise.all([
      admin
        .from("sites")
        .select("id")
        .neq("tenant_id", tenantId)
        .in("vercel_project_id", lot)
        .limit(1),
      admin
        .from("sites")
        .select("id")
        .is("tenant_id", null)
        .in("vercel_project_id", lot)
        .limit(1),
    ]);
    if (autreEspace.error || sansEspace.error) {
      console.error("[mgs-admin-tenant] Partage des projets Vercel illisible.", {
        autreEspace: autreEspace.error?.message,
        sansEspace: sansEspace.error?.message,
      });
      return erreur(503, "Le rattachement des projets Vercel ne peut pas être vérifié. Aucun accès public n’a été modifié.");
    }
    if (autreEspace.data?.length || sansEspace.data?.length) {
      return erreur(409, "Un projet Vercel est rattaché à un autre espace ou sans espace client. Séparez les projets avant de modifier l’accès public.");
    }
  }
  return null;
}

function protectionInitialeGroupe(groupe: GroupeProjet): ProtectionVercel | null | undefined {
  const enregistrees = groupe.sites
    .filter((site) => site.tenant_suspension_vercel_protection_saved)
    .map(protectionSauvegardee);
  if (enregistrees.some((protection) => protection === undefined)) return undefined;
  const premiere = enregistrees[0];
  if (enregistrees.some((protection) => !protectionVercelIdentique(protection ?? null, premiere ?? null))) {
    return undefined;
  }
  return premiere;
}

async function lireSitesTenant(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
): Promise<{ sites: unknown[] } | { error: string }> {
  const taille = 200;
  const sites: unknown[] = [];
  let total: number | null = null;
  for (let debut = 0; total === null || sites.length < total; debut += taille) {
    const { data, error: lectureErreur, count } = await admin
      .from("sites")
      .select(COLONNES_SITES, { count: "exact" })
      .eq("tenant_id", tenantId)
      .order("id", { ascending: true })
      .range(debut, debut + taille - 1);
    if (lectureErreur || !data || count === null) {
      console.error("[mgs-admin-tenant] Sites de l’espace illisibles.", lectureErreur?.message);
      return { error: "Les sites et leur protection publique ne peuvent pas être vérifiés. Vérifiez que la migration de suspension est appliquée." };
    }
    total = count;
    sites.push(...data);
    if (data.length === 0 && sites.length < total) {
      console.error("[mgs-admin-tenant] La pagination des sites est incomplète.", { tenantId, count: total, lus: sites.length });
      return { error: "La liste complète des sites n’a pas pu être vérifiée." };
    }
  }
  return { sites };
}

async function enregistrerProtections(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
  groupes: GroupeProjet[],
): Promise<{ enregistres: SiteTenant[]; erreur: string | null }> {
  const enregistres: SiteTenant[] = [];
  for (const groupe of groupes) {
    for (const site of groupe.sites) {
      if (site.tenant_suspension_vercel_protection_saved) continue;
      const { data, error: updateError } = await admin
        .from("sites")
        .update({
          tenant_suspension_vercel_sso_protection: groupe.protectionAvant,
          tenant_suspension_vercel_protection_saved: true,
        })
        .eq("id", site.id)
        .eq("tenant_id", tenantId)
        .eq("tenant_suspension_vercel_protection_saved", false)
        .select("id")
        .maybeSingle();
      if (updateError || !data) {
        console.error("[mgs-admin-tenant] Sauvegarde de la protection publique impossible.", updateError?.message);
        return { enregistres, erreur: "L’état Vercel n’a pas pu être sauvegardé. Aucun changement de suspension n’a été confirmé." };
      }
      enregistres.push(site);
    }
  }
  return { enregistres, erreur: null };
}

async function effacerProtections(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
  sites: SiteTenant[],
): Promise<boolean> {
  let reussi = true;
  for (const site of sites) {
    const { data, error: updateError } = await admin
      .from("sites")
      .update({
        tenant_suspension_vercel_sso_protection: null,
        tenant_suspension_vercel_protection_saved: false,
      })
      .eq("id", site.id)
      .eq("tenant_id", tenantId)
      .eq("tenant_suspension_vercel_protection_saved", true)
      .select("id")
      .maybeSingle();
    if (updateError || !data) {
      console.error("[mgs-admin-tenant] Suppression de l’état Vercel sauvegardé impossible.", updateError?.message);
      reussi = false;
    }
  }
  return reussi;
}

async function remettreProtectionsSauvegardees(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
  groupes: GroupeProjet[],
): Promise<string | null> {
  let reussi = true;
  for (const groupe of groupes) {
    for (const site of groupe.sites) {
      const { error: updateError } = await admin
        .from("sites")
        .update({
          tenant_suspension_vercel_sso_protection: groupe.sites.some(
            (ligne) => ligne.tenant_suspension_vercel_protection_saved,
          )
            ? protectionInitialeGroupe(groupe)
            : groupe.protectionCible,
          tenant_suspension_vercel_protection_saved: true,
        })
        .eq("id", site.id)
        .eq("tenant_id", tenantId);
      if (updateError) {
        console.error("[mgs-admin-tenant] Restauration de l’état Vercel sauvegardé impossible.", updateError.message);
        reussi = false;
      }
    }
  }
  return reussi ? null : "Impossible de rétablir toutes les protections sauvegardées en base.";
}

async function protegerOuRestaurer(groupes: GroupeProjet[], cible: ProtectionVercel): Promise<string | null> {
  const resultats = await appliquerParLots(groupes, CONCURRENCE_PROJETS_VERCEL, async (groupe) => {
    const actuelle = await lireProtectionProjetVercel(groupe.projectId, groupe.acces);
    if (protectionVercelIdentique(actuelle, cible)) return;
    groupe.modifie = true;
    await reglerProtectionProjetVercel(groupe.projectId, groupe.acces, cible);
  });
  let premiereErreur: string | null = null;
  for (const resultat of resultats) {
    if (resultat.status === "rejected") {
      console.error("[mgs-admin-tenant] Changement de protection publique impossible.", resultat.reason);
      premiereErreur ??= resultat.reason instanceof Error
        ? resultat.reason.message
        : "Le changement de protection publique a échoué.";
    }
  }
  return premiereErreur;
}

async function annulerModifications(
  groupes: GroupeProjet[],
  cible: ProtectionVercel | null | ((groupe: GroupeProjet) => ProtectionVercel | null),
): Promise<boolean> {
  const aRetablir = [...groupes].reverse().filter((groupe) => groupe.modifie);
  const resultats = await appliquerParLots(aRetablir, CONCURRENCE_PROJETS_VERCEL, async (groupe) => {
    const reussi = await retablirProtectionProjetVercel(
      groupe.projectId,
      groupe.acces,
      typeof cible === "function" ? cible(groupe) : cible,
    );
    groupe.modifie = false;
    if (!reussi) throw new Error("Le rétablissement Vercel a échoué.");
  });
  return resultats.every((resultat) => resultat.status === "fulfilled");
}

async function changerStatutEnBase(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
  avant: StatutTenant,
  apres: StatutTenant,
): Promise<{ ok: true } | { ok: false; conflict: boolean }> {
  const { data, error: updateError } = await admin
    .from("tenants")
    .update({ status: apres })
    .eq("id", tenantId)
    .eq("status", avant)
    .select("id")
    .maybeSingle();
  if (updateError) {
    console.error("[mgs-admin-tenant] Écriture du statut de l’espace impossible.", updateError.message);
    return { ok: false, conflict: false };
  }
  return data ? { ok: true } : { ok: false, conflict: true };
}

export async function changerStatutTenantPublic(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
  statut: StatutTenant,
): Promise<ResultatStatutTenant> {
  const { data: tenant, error: erreurTenant } = await admin
    .from("tenants")
    .select("id,status")
    .eq("id", tenantId)
    .maybeSingle();
  if (erreurTenant) {
    console.error("[mgs-admin-tenant] Lecture de l’espace impossible.", erreurTenant.message);
    return erreur(503, "L’espace ne peut pas être vérifié.");
  }
  if (!tenant) return erreur(404, "Espace client introuvable.");
  if (tenant.status !== "active" && tenant.status !== "suspended") {
    return erreur(503, "Le statut actuel de l’espace est invalide.");
  }
  const statutAvant = tenant.status;
  if (statutAvant === statut && statut === "active") {
    return { ok: true, changed: false, before: statutAvant, after: statut, publicSites: 0 };
  }

  const resultatLectureSites = await lireSitesTenant(admin, tenantId);
  if ("error" in resultatLectureSites) {
    return erreur(503, resultatLectureSites.error);
  }
  const sitesValides = z.array(siteTenantSchema).safeParse(resultatLectureSites.sites);
  if (!sitesValides.success) {
    console.error("[mgs-admin-tenant] Les données de site ont une forme invalide.", sitesValides.error.issues);
    return erreur(503, "Les sites et leur protection publique ne peuvent pas être vérifiés.");
  }
  const sites: SiteTenant[] = sitesValides.data;
  const cibles = statut === "suspended"
    ? sites.filter((site) =>
        Boolean(site.url?.trim())
        || Boolean(site.vercel_project_id)
        || site.tenant_suspension_vercel_protection_saved
      )
    : sites.filter((site) => site.tenant_suspension_vercel_protection_saved);
  if (
    statut === "active"
    && sites.some((site) =>
      Boolean(site.url?.trim())
      && !site.tenant_suspension_vercel_protection_saved
      && !(site.archived_at && site.archive_vercel_protection_saved)
    )
  ) {
    return erreur(409, "Cette suspension n’a pas encore sécurisé tous les liens publics. Cliquez d’abord sur « Sécuriser les liens » ; la réactivation a été refusée.");
  }
  const preparation = await preparerGroupes(cibles);
  if ("erreur" in preparation) return preparation.erreur;
  const groupes = preparation.groupes;
  const projetPartage = await verifierProjetsVercelIsoles(admin, tenantId, groupes);
  if (projetPartage) return projetPartage;

  for (const groupe of groupes) {
    const sauvegardee = protectionInitialeGroupe(groupe);
    if (groupe.sites.some((site) => site.tenant_suspension_vercel_protection_saved) && sauvegardee === undefined) {
      return erreur(503, "L’état Vercel sauvegardé est illisible ou contradictoire. L’espace n’a pas changé d’état.");
    }
    if (statut === "suspended") {
      if (sauvegardee === undefined) {
        try {
          groupe.protectionAvant = await lireProtectionProjetVercel(groupe.projectId, groupe.acces);
        } catch (error) {
          console.error("[mgs-admin-tenant] Lecture de la protection Vercel impossible.", error);
          return erreur(503, error instanceof Error ? error.message : "La protection Vercel n’a pas pu être vérifiée.");
        }
      } else {
        groupe.protectionAvant = sauvegardee;
      }
      groupe.protectionCible = PROTECTION_VERCEL_TOUT;
    } else {
      if (sauvegardee === undefined) {
        return erreur(503, "La protection Vercel d’origine est illisible. L’espace reste suspendu.");
      }
      groupe.protectionAvant = PROTECTION_VERCEL_TOUT;
      groupe.protectionCible = groupe.sites.some((site) => site.archived_at !== null)
        ? PROTECTION_VERCEL_TOUT
        : sauvegardee;
    }
  }

  if (statut === "suspended") {
    const sauvegarde = await enregistrerProtections(admin, tenantId, groupes);
    if (sauvegarde.erreur) {
      let nettoyageReussi = true;
      if (sauvegarde.enregistres.length > 0) {
        nettoyageReussi = await effacerProtections(admin, tenantId, sauvegarde.enregistres);
      }
      return erreur(503, nettoyageReussi
        ? sauvegarde.erreur
        : `${sauvegarde.erreur} Un état de reprise est conservé ; réessayez après vérification.`);
    }
    // Ne nettoyer que les protections nouvellement enregistrées. Les sites
    // déjà suspendus conservent leur snapshot d'origine pour la réactivation.
    const enregistres = sauvegarde.enregistres;

    const changement = await protegerOuRestaurer(groupes, PROTECTION_VERCEL_TOUT);
    if (changement) {
      const rollback = await annulerModifications(
        groupes,
        (groupe) => groupe.protectionAvant,
      );
      const nettoyage = rollback && enregistres.length > 0
        ? await effacerProtections(admin, tenantId, enregistres)
        : rollback;
      return erreur(503, rollback
        ? nettoyage
          ? `${changement} L’espace reste actif et les protections précédentes ont été rétablies.`
          : `${changement} L’espace reste actif, mais l’état sauvegardé doit être réconcilié avant une nouvelle action.`
        : `${changement} L’état Vercel est incertain ; les protections sauvegardées sont conservées pour permettre une nouvelle tentative.`);
    }

    const verifications = await appliquerParLots(cibles, CONCURRENCE_PROJETS_VERCEL, async (site) =>
      site.url?.trim() ? verifierUrlPubliqueSuspendue(site.url) : null,
    );
    const echecVerification = verifications.find((resultat) =>
      resultat.status === "rejected" || (resultat.value !== null && !resultat.value.verifie),
    );
    if (echecVerification) {
      const rollback = await annulerModifications(groupes, (groupe) => groupe.protectionAvant);
      const nettoyage = rollback && enregistres.length > 0
        ? await effacerProtections(admin, tenantId, enregistres)
        : rollback;
      const detail = echecVerification.status === "rejected"
        ? "La vérification publique a échoué."
        : echecVerification.value?.detail ?? "La vérification publique a échoué.";
      return erreur(503, rollback && nettoyage
        ? `${detail} L’espace reste actif et les protections précédentes ont été rétablies.`
        : `${detail} L’état Vercel ou les protections sauvegardées doivent être vérifiés avant une nouvelle action.`);
    }

    if (statutAvant === "active") {
      const miseAJour = await changerStatutEnBase(admin, tenantId, "active", "suspended");
      if (!miseAJour.ok) {
        const rollback = await annulerModifications(
          groupes,
          (groupe) => groupe.protectionAvant,
        );
        const nettoyage = rollback && enregistres.length > 0
          ? await effacerProtections(admin, tenantId, enregistres)
          : rollback;
        return erreur(miseAJour.conflict ? 409 : 503, rollback
          ? nettoyage
            ? "Le statut de l’espace a changé entre-temps. Les protections précédentes ont été rétablies."
            : "Le statut de l’espace a changé et l’état sauvegardé doit être réconcilié."
          : "Le statut n’a pas été confirmé et l’état Vercel est incertain. Les protections sauvegardées sont conservées.");
      }
    }
    return { ok: true, changed: true, before: statutAvant, after: "suspended", publicSites: cibles.length };
  }

  const changement = await protegerOuRestaurer(groupes, PROTECTION_VERCEL_TOUT);
  if (changement) {
    const rollback = await annulerModifications(groupes, PROTECTION_VERCEL_TOUT);
    return erreur(503, rollback
      ? `${changement} L’espace reste suspendu ; vérifiez la protection Vercel du site signalé avant de réessayer.`
      : `${changement} L’état Vercel est incertain ; vérifiez tous les projets avant de réessayer.`);
  }
  for (const groupe of groupes) {
    groupe.modifie = false;
  }
  const erreursRestauration: string[] = [];
  for (const groupe of groupes) {
    const cible = groupe.protectionCible;
    if (protectionVercelIdentique(cible, PROTECTION_VERCEL_TOUT)) continue;
    try {
      groupe.modifie = true;
      await reglerProtectionProjetVercel(groupe.projectId, groupe.acces, cible);
    } catch (error) {
      erreursRestauration.push(error instanceof Error ? error.message : "La restauration Vercel a échoué.");
      break;
    }
  }
  if (erreursRestauration.length > 0) {
    const rollback = await annulerModifications(groupes, PROTECTION_VERCEL_TOUT);
    return erreur(503, rollback
      ? `${erreursRestauration[0]} L’espace reste suspendu et les protections publiques ont été rétablies.`
      : `${erreursRestauration[0]} L’état Vercel est incertain ; vérifiez les projets avant de réessayer.`);
  }
  const sitesPublicsAVerifier = cibles.filter(
    (site): site is SiteTenant & { url: string } => !site.archived_at && Boolean(site.url?.trim()),
  );
  const verifications = await appliquerParLots(
    sitesPublicsAVerifier,
    CONCURRENCE_PROJETS_VERCEL,
    async (site) => verifierUrlPubliqueAccessible(site.url),
  );
  const echecVerification = verifications.find((resultat) =>
    resultat.status === "rejected" || !resultat.value.verifie,
  );
  if (echecVerification) {
    const rollback = await annulerModifications(groupes, PROTECTION_VERCEL_TOUT);
    const detail = echecVerification.status === "rejected"
      ? "La vérification publique a échoué."
      : echecVerification.value.detail;
    return erreur(503, rollback
      ? `${detail} L’espace reste suspendu et les protections publiques ont été rétablies.`
      : `${detail} L’état Vercel est incertain ; vérifiez les projets avant de réessayer.`);
  }
  const miseAJour = await changerStatutEnBase(admin, tenantId, "suspended", "active");
  if (!miseAJour.ok) {
    const rollback = await annulerModifications(groupes, PROTECTION_VERCEL_TOUT);
    return erreur(miseAJour.conflict ? 409 : 503, rollback
      ? "Le statut de l’espace a changé entre-temps. La suspension publique a été rétablie."
      : "Le statut n’a pas été confirmé et l’état Vercel est incertain. L’espace reste suspendu.");
  }

  if (!await effacerProtections(admin, tenantId, cibles)) {
    const protegerErreur = await protegerOuRestaurer(groupes, PROTECTION_VERCEL_TOUT);
    const snapshotsRestaures = await remettreProtectionsSauvegardees(admin, tenantId, groupes);
    const statutRevenu = await changerStatutEnBase(admin, tenantId, "active", "suspended");
    if (protegerErreur || snapshotsRestaures || !statutRevenu.ok) {
      console.error("[mgs-admin-tenant] Annulation de la réactivation incomplète.", {
        protegerErreur,
        snapshotsRestaures,
        statutRevenu,
      });
      return erreur(503, "La réactivation n’a pas pu être annulée proprement. Vérifiez le statut et les protections Vercel avant toute nouvelle action.");
    }
    return erreur(503, "La réactivation a été annulée ; l’espace reste suspendu et les protections publiques sont rétablies.");
  }
  return { ok: true, changed: true, before: "suspended", after: "active", publicSites: cibles.length };
}
