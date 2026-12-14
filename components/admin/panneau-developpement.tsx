"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";

import { Badge, Bouton, BoutonCopie, ChargementConsole, Drawer, Pagination } from "@/components/ui";

import { libelleOnglet, surtitreOnglet, type Site } from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { compter, displayDate, nombre } from "./affichage";
import {
  BarreFiltres,
  EnTeteConsole,
  GrilleKpi,
  KpiConsole,
  PanneauConsole,
} from "./console-ui";
import { BaseDeDonneesProduction } from "./base-de-donnees-production";
import { VueSysteme, VueTaches } from "./vue-taches-systeme";
import { CauseFournisseur } from "./cause-fournisseur";
const EditeurCode = dynamic(
  () => import("./editeur-code").then((module) => module.EditeurCode),
  { ssr: false, loading: () => <p className="muted">Chargement de l’éditeur…</p> },
);
/**
 * Comptes, inventaire et provisionnement en chargement a la demande.
 *
 * Chacun n'est rendu que dans sa sous-vue (`afficherComptes...`,
 * `afficherInventaire...`, `creationSiteOuverte` ci-dessous) : en statique,
 * la vue par defaut — la recherche de sites — payait leurs trois modules des
 * l'ouverture de l'onglet Developpement.
 */
const chargementPanneauDeveloppement = () => <p className="muted" role="status">Chargement…</p>;
const ComptesFournisseurs = dynamic(
  () => import("./comptes-fournisseurs").then((module) => module.ComptesFournisseurs),
  { ssr: false, loading: chargementPanneauDeveloppement },
);
const InventaireFournisseurs = dynamic(
  () => import("./inventaire-fournisseurs").then((module) => module.InventaireFournisseurs),
  { ssr: false, loading: chargementPanneauDeveloppement },
);
const ProvisionnerSite = dynamic(
  () => import("./provisionner-site").then((module) => module.ProvisionnerSite),
  { ssr: false, loading: chargementPanneauDeveloppement },
);
import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import { LIBELLES_CI, tonCi } from "@/lib/github-ci";
import {
  dateDeploiement,
  dateIso,
  latence,
  libelleCible,
  libelleSupabase,
  lirePageDeploiementsVercel,
  statutLisible,
  tonDeploiement,
  tonSupabase,
  type Deployment,
  type Integrations,
} from "./integrations";
import styles from "./panneau-developpement.module.css";

const LIBELLE_EVENEMENT_VERCEL: Record<string, string> = {
  "deployment.created": "Déploiement créé",
  "deployment.ready": "Déploiement prêt",
  "deployment.succeeded": "Déploiement réussi",
  "deployment.error": "Déploiement en erreur",
  "deployment.canceled": "Déploiement annulé",
};

const TAILLE_PAGE = 10;
const TAILLES_PAGE = [10, 20, 30];

type PaginationEtat = { page: number; pages: number; total: number };
type VueDeveloppement = "tout" | "github" | "vercel" | "mgs";
type VueFournisseur = "sites" | "comptes" | "plateforme";

type IntegrationRow = {
  site: Site;
  integration: Integrations | null;
  error: string | null;
};

export type CibleLogs = { site: Site; deployment: Deployment };
type LigneLogs = { type: string; created_at: number | null; text: string | null };

function NavigationFournisseur({
  fournisseur,
  vue,
  onChange,
}: {
  fournisseur: "github" | "vercel";
  vue: VueFournisseur;
  onChange: (vue: VueFournisseur) => void;
}) {
  const sections: { id: VueFournisseur; libelle: string }[] = fournisseur === "github"
    ? [
      { id: "sites", libelle: "Sites reliés" },
      { id: "comptes", libelle: "Comptes admin" },
      { id: "plateforme", libelle: "Inventaire MGS" },
    ]
    : [
      { id: "sites", libelle: "Déploiements" },
      { id: "comptes", libelle: "Comptes admin" },
      { id: "plateforme", libelle: "Inventaire MGS" },
    ];

  return (
    <div className={`${styles.vues} ${styles.vuesSecondaires}`} role="group" aria-label={`Sections ${fournisseur === "github" ? "GitHub" : "Vercel"}`}>
      {sections.map((section) => (
        <button
          key={section.id}
          type="button"
          className={vue === section.id ? "active" : ""}
          aria-pressed={vue === section.id}
          onClick={() => onChange(section.id)}>
          {section.libelle}
        </button>
      ))}
    </div>
  );
}

function messageErreur(payload: unknown, fallback: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
    ? payload.error
    : fallback;
}

function dernierDeploiement(row: IntegrationRow): Deployment | null {
  return row.integration?.vercel.deployments[0] ?? null;
}

function dateLog(timestamp: number | null): { iso: string; heure: string } | null {
  if (timestamp === null) return null;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return null;
  return {
    iso: date.toISOString(),
    heure: date.toLocaleTimeString("fr-FR"),
  };
}

export function JournauxDeploiement({ cible, onClose }: { cible: CibleLogs; onClose: () => void }) {
  const [lignes, setLignes] = useState<LigneLogs[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [recherche, setRecherche] = useState("");

  const lignesFiltrees = useMemo(() => {
    const terme = recherche.trim().toLocaleLowerCase("fr-FR");
    if (!terme) return lignes;
    return lignes.filter((ligne) =>
      `${ligne.type} ${ligne.text ?? ""} ${dateLog(ligne.created_at)?.heure ?? ""}`
        .toLocaleLowerCase("fr-FR")
        .includes(terme),
    );
  }, [lignes, recherche]);

  const texteCopie = lignesFiltrees.map((ligne) => {
    const heure = dateLog(ligne.created_at)?.heure;
    return `${heure ? `${heure} ` : ""}[${ligne.type}]${ligne.text ? `\n${ligne.text}` : ""}`;
  }).join("\n");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ site_id: cible.site.id });
    void fetch(
      `/api/admin/sites/deployments/${encodeURIComponent(cible.deployment.id)}/logs?${params}`,
      { cache: "no-store", signal: controller.signal },
    ).then(async (response) => {
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(payload, "Les journaux Vercel sont indisponibles."));
      const contenu = payload as { logs?: unknown } | null;
      if (!Array.isArray(contenu?.logs)) throw new Error("La réponse des journaux Vercel est invalide.");
      setLignes(contenu.logs as LigneLogs[]);
    }).catch((caught: unknown) => {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "Les journaux Vercel sont indisponibles.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [cible.deployment.id, cible.site.id, revision]);

  return (
    <Drawer
      open
      title={`Logs · ${cible.site.name}`}
      description={`Déploiement ${cible.deployment.id} · ${statutLisible(cible.deployment.status)}`}
      onClose={onClose}>
      {loading && (
        <ChargementConsole variante="ligne" titre="Chargement des journaux du build" />
      )}
      {error && (
        <div className={`notice error ${styles.erreurLogs}`} role="alert">
          <p>{error}</p>
          <Bouton
            type="button"
            variante="secondary"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setError(null);
              setRevision((value) => value + 1);
            }}>
            Réessayer les journaux
          </Bouton>
        </div>
      )}
      {!loading && !error && lignes.length === 0 && <p className="muted">Aucune ligne de log disponible.</p>}
      {!loading && !error && lignes.length > 0 && (
        <>
          <div className={styles.logsOutils}>
            <label>
              <span>Rechercher dans les journaux</span>
              <input
                type="search"
                value={recherche}
                onChange={(event) => setRecherche(event.target.value)}
                placeholder="Type, heure ou contenu"
              />
            </label>
            {lignesFiltrees.length > 0
              ? <BoutonCopie texte={texteCopie} libelle="Copier les résultats" />
              : null}
          </div>
          {lignesFiltrees.length === 0 ? (
            <p className="muted">Aucune ligne ne correspond à cette recherche.</p>
          ) : (
            <ol className={styles.logs} aria-label="Journaux de compilation">
              {lignesFiltrees.map((ligne, index) => {
                const date = dateLog(ligne.created_at);
                return (
                  <li key={`${ligne.created_at ?? "sans-date"}-${index}`}>
                    <span>{ligne.type}</span>
                    {date && <time dateTime={date.iso}>{date.heure}</time>}
                    {ligne.text && <pre>{ligne.text}</pre>}
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </Drawer>
  );
}

/** Les metriques d'une page, calculees une seule fois pour l'en-tete. */
function resumeDeveloppement(rows: IntegrationRow[]) {
  const repositories = rows.filter((row) => row.site.deploiement?.github_repository);
  const projetsVercel = rows.filter((row) => row.site.deploiement?.vercel_project_id);
  const deployments = rows.flatMap((row) =>
    (row.integration?.vercel.deployments ?? []).map((deployment) => ({ site: row.site, deployment })),
  ).sort((a, b) => (b.deployment.created_at ?? 0) - (a.deployment.created_at ?? 0));
  const pullRequests = rows.flatMap((row) => row.integration?.github.repository?.pull_requests ?? []);
  const mgs = rows.reduce(
    (resume, row) => {
      const compteurs = row.integration?.supabase?.counts;
      return {
        tickets: resume.tickets + (compteurs?.tickets ?? 0),
        demandes: resume.demandes + (compteurs?.requests ?? 0),
        prospects: resume.prospects + (compteurs?.leads ?? 0),
        deploiements: resume.deploiements + (compteurs?.deployments ?? 0),
      };
    },
    { tickets: 0, demandes: 0, prospects: 0, deploiements: 0 },
  );
  const echecs = deployments.filter(({ deployment }) =>
    ["ERROR", "CANCELED"].includes(deployment.status.toUpperCase()),
  ).length;
  return { repositories, projetsVercel, deployments, pullRequests, mgs, echecs };
}

export function PanneauDeveloppement({
  canEdit,
  canMerge,
  canManageSites,
  canProvisionSites,
  canViewSysteme = false,
  canViewSauvegardes = false,
  canManageOpenRouter = false,
  onChangerArchive,
  confirmer,
}: {
  canEdit: boolean;
  canMerge: boolean;
  canManageSites: boolean;
  canProvisionSites: boolean;
  /** La vue systeme exige `security.view` : le relais garde la meme porte. */
  canViewSysteme?: boolean;
  /** Les sauvegardes exigent `platform_admins.manage` (proprietaire seul). */
  canViewSauvegardes?: boolean;
  /** La cle OpenRouter exige `platform_admins.manage` (proprietaire seul) : sans ce droit, la carte n'existe pas. */
  canManageOpenRouter?: boolean;
  onChangerArchive: (site: Site, action: "archiver" | "restaurer" | "reprendre", motif?: string, commentaire?: string) => Promise<boolean>;
  confirmer: (demande: DemandeConfirmation) => void;
}) {
  const [page, setPage] = useState(1);
  const [taillePage, setTaillePage] = useState(TAILLE_PAGE);
  const [revision, setRevision] = useState(0);
  const [recherche, setRecherche] = useState("");
  const [rechercheAppliquee, setRechercheAppliquee] = useState("");
  const [vue, setVue] = useState<VueDeveloppement>("tout");
  const [vueGitHub, setVueGitHub] = useState<VueFournisseur>("sites");
  const [vueVercel, setVueVercel] = useState<VueFournisseur>("sites");
  const [rows, setRows] = useState<IntegrationRow[]>([]);
  const [cleDernieresDonnees, setCleDernieresDonnees] = useState<string | null>(null);
  const [pagination, setPagination] = useState<PaginationEtat>({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [derniereActualisation, setDerniereActualisation] = useState<Date | null>(null);
  const [editorSite, setEditorSite] = useState<Site | null>(null);
  const [creationSiteOuverte, setCreationSiteOuverte] = useState(false);
  const [modeCreationSite, setModeCreationSite] = useState<"nouveau" | "depot_existant">("nouveau");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [cibleLogs, setCibleLogs] = useState<CibleLogs | null>(null);
  const [actionGitEnCours, setActionGitEnCours] = useState<string | null>(null);
  const [erreurGit, setErreurGit] = useState<string | null>(null);
  const [chargementAnciens, setChargementAnciens] = useState(false);
  const [erreurAnciens, setErreurAnciens] = useState<string | null>(null);

  const charger = useCallback(async (signal: AbortSignal): Promise<{
    rows: IntegrationRow[];
    pagination: PaginationEtat | null;
    error: string | null;
  }> => {
    try {
      const params = new URLSearchParams({
        sections: "sites",
        sites_page: String(page),
        sites_taille: String(taillePage),
        sites_archive: "tous",
      });
      if (rechercheAppliquee) params.set("sites_q", rechercheAppliquee);
      const response = await fetch(`/api/admin?${params}`, { cache: "no-store", signal });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(result, "Impossible de charger les sites."));

      const liste = result?.sites;
      if (!Array.isArray(liste?.lignes) || !liste?.pagination) {
        throw new Error("La liste des sites reçue est invalide.");
      }

      const sites = liste.lignes as Site[];
      const nouvellePagination = {
        page: Number(liste.pagination.page) || page,
        pages: Math.max(1, Number(liste.pagination.pages) || 1),
        total: Number(liste.pagination.total) || 0,
      };

      // Le panneau charge l'etat des trois integrations pour chaque site de la
      // page : un site sans depot ni projet Vercel a quand meme des compteurs
      // MGS a montrer.
      const integrations = await Promise.all(sites.map(async (site): Promise<IntegrationRow> => {
        try {
          const integrationResponse = await fetch(
            `/api/admin/sites/integrations?site_id=${encodeURIComponent(site.id)}`,
            { cache: "no-store", signal },
          );
          const payload = await integrationResponse.json().catch(() => null);
          if (!integrationResponse.ok) {
            return { site, integration: null, error: messageErreur(payload, "Intégrations indisponibles.") };
          }
          return { site, integration: payload as Integrations, error: null };
        } catch (caught) {
          if (signal.aborted) throw caught;
          return {
            site,
            integration: null,
            error: caught instanceof Error ? caught.message : "Intégrations indisponibles.",
          };
        }
      }));
      return { rows: integrations, pagination: nouvellePagination, error: null };
    } catch (caught) {
      return {
        rows: [],
        pagination: null,
        error: caught instanceof Error ? caught.message : "Le tableau de développement est indisponible.",
      };
    }
  }, [page, rechercheAppliquee, taillePage]);

  useEffect(() => {
    const timer = setTimeout(() => {
      // Ne relance pas un chargement quand le texte retape se reduit a la
      // recherche deja appliquee : sinon l'indicateur resterait bloque.
      if (recherche.trim() === rechercheAppliquee) return;
      setLoading(true);
      setPage(1);
      setRechercheAppliquee(recherche.trim());
    }, 300);
    return () => clearTimeout(timer);
    // Seul le texte saisi declenche le debounce ; `rechercheAppliquee` est lu
    // comme la valeur precedente, pas comme une dependance a relancer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recherche]);

  useEffect(() => {
    const controller = new AbortController();
    void charger(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.pagination) {
        setRows(result.rows);
        setPagination(result.pagination);
        setCleDernieresDonnees(`${page}:${taillePage}:${rechercheAppliquee}`);
        setDerniereActualisation(new Date());
      }
      setError(result.error);
      setLoading(false);
    }).catch((cause: unknown) => {
      console.error("[panneau-developpement] Chargement du tableau de développement échoué.", cause instanceof Error ? cause.message : cause);
    });
    return () => controller.abort();
  }, [charger, page, rechercheAppliquee, revision, taillePage]);

  const cleRequete = `${page}:${taillePage}:${rechercheAppliquee}`;
  const donneesCourantes = cleDernieresDonnees === cleRequete;
  const resume = useMemo(() => resumeDeveloppement(rows), [rows]);
  const detailRow = useMemo(
    () => rows.find((row) => row.site.id === detailId) ?? null,
    [rows, detailId],
  );
  const erreursVercel = rows.filter((row) =>
    row.site.deploiement?.vercel_project_id && (row.error || row.integration?.vercel.error),
  );
  const erreursGitHub = resume.repositories.filter((row) =>
    row.error || row.integration?.github.error,
  );
  const erreursMgs = rows.filter((row) =>
    row.error || row.integration?.supabase?.error,
  );

  function actualiser() {
    setLoading(true);
    setError(null);
    setErreurAnciens(null);
    setRevision((value) => value + 1);
  }

  /**
   * Suppression d'une branche ou fermeture d'une PR via la route git.
   * La branche par defaut est refusee cote serveur ; la PR se ferme sans etre
   * fusionnee (la fusion reste subordonnee a `production.deploy`).
   */
  function agirSurGit(
    site: Site,
    demande:
      | { type: "delete_branch"; branch: string }
      | { type: "close_pull_request"; number: number; title: string },
  ) {
    const estSuppressionBranche = demande.type === "delete_branch";
    confirmer({
      titre: estSuppressionBranche
        ? `Supprimer la branche « ${demande.branch} » ?`
        : `Fermer la pull request #${demande.number} ?`,
      description: estSuppressionBranche
        ? "La branche disparaît du dépôt GitHub. Les commits non fusionnés peuvent devenir orphelins ; GitHub les conserve pour une récupération limitée, mais la console ne peut pas les restaurer. La branche par défaut est toujours refusée."
        : `La pull request « ${demande.title} » sera fermée sans être fusionnée. Le code n’est pas publié ; la branche reste sur le dépôt.`,
      libelleConfirmer: estSuppressionBranche ? "Supprimer la branche" : "Fermer la pull request",
      ton: "rouge",
      saisieRequise: estSuppressionBranche
        ? { libelle: `Saisissez le nom exact de la branche : ${demande.branch}`, valeur: demande.branch }
        : { libelle: `Saisissez #${demande.number} pour confirmer`, valeur: `#${demande.number}` },
      action: async () => {
        setErreurGit(null);
        const idAction = estSuppressionBranche ? `branch:${demande.branch}` : `pr:${demande.number}`;
        setActionGitEnCours(idAction);
        try {
          const corps = estSuppressionBranche
            ? { action: "delete_branch", branch: demande.branch }
            : { action: "close_pull_request", number: demande.number };
          const reponse = await fetchAvecReauthentification(
            `/api/admin/sites/${encodeURIComponent(site.id)}/git`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(corps),
            },
          );
          // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
          if (estAnnulationStepUp(reponse)) return;
          const donnees = (await reponse.json().catch(() => null)) as { error?: unknown } | null;
          if (!reponse.ok) {
            throw new Error(donnees && typeof donnees.error === "string" ? donnees.error : "L’action git a échoué.");
          }
          actualiser();
        } catch (cause) {
          setErreurGit(cause instanceof Error ? cause.message : "L’action git a échoué.");
        } finally {
          setActionGitEnCours(null);
        }
      },
    });
  }

  async function chargerPlusDeploiements() {
    const candidats = rows.flatMap((row) => {
      const jusqua = row.integration?.vercel.pagination.next;
      return typeof jusqua === "number" ? [{ row, jusqua }] : [];
    });
    if (candidats.length === 0) return;

    setChargementAnciens(true);
    setErreurAnciens(null);
    try {
      const pages = await Promise.all(candidats.map(async ({ row, jusqua }) => {
        const params = new URLSearchParams({
          site_id: row.site.id,
          deployments_until: String(jusqua),
        });
        const response = await fetch(`/api/admin/sites/integrations?${params}`, { cache: "no-store" });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(`${row.site.name} : ${messageErreur(payload, "historique Vercel indisponible.")}`);
        }
        let vercel: Integrations["vercel"];
        try {
          vercel = lirePageDeploiementsVercel(payload);
        } catch (caught) {
          const message = caught instanceof Error
            ? caught.message
            : "réponse de pagination Vercel invalide.";
          throw new Error(`${row.site.name} : ${message}`);
        }
        return { siteId: row.site.id, vercel };
      }));

      setRows((current) => current.map((row) => {
        const pageVercel = pages.find((page) => page.siteId === row.site.id)?.vercel;
        if (!pageVercel || !row.integration) return row;
        const idsExistants = new Set(row.integration.vercel.deployments.map((deployment) => deployment.id));
        return {
          ...row,
          integration: {
            ...row.integration,
            vercel: {
              ...pageVercel,
              deployments: [
                ...row.integration.vercel.deployments,
                ...pageVercel.deployments.filter((deployment) => !idsExistants.has(deployment.id)),
              ],
            },
          },
        };
      }));
    } catch (caught) {
      setErreurAnciens(caught instanceof Error ? caught.message : "Impossible de charger l’historique Vercel.");
    } finally {
      setChargementAnciens(false);
    }
  }

  function changerVue(suivante: VueDeveloppement) {
    setVue(suivante);
  }

  const afficherGithub = vue === "tout" || (vue === "github" && vueGitHub === "sites");
  const afficherVercel = vue === "tout" || (vue === "vercel" && vueVercel === "sites");
  const afficherMgs = vue === "tout" || vue === "mgs";
  const afficherRechercheSites = afficherGithub || afficherVercel || afficherMgs;
  const afficherComptesGitHub = vue === "github" && vueGitHub === "comptes";
  const afficherComptesVercel = vue === "vercel" && vueVercel === "comptes";
  const afficherInventaireGitHub = vue === "github" && vueGitHub === "plateforme";
  const afficherInventaireVercel = vue === "vercel" && vueVercel === "plateforme";

  return (
    <section className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("development")}
        titre={libelleOnglet("development")}
        compteur={pagination.total}
        description="Le poste de pilotage technique : dépôts GitHub, déploiements Vercel et données de la plateforme, site par site. Les autres administrateurs y accèdent avec leurs permissions."
        actions={
          <>
            {canProvisionSites && (
              <>
                <Bouton
                  variante="primary"
                  type="button"
                  onClick={() => {
                    setModeCreationSite("nouveau");
                    setCreationSiteOuverte(true);
                  }}>
                  Créer un site client
                </Bouton>
                {canEdit && (
                  <Bouton
                    variante="secondary"
                    type="button"
                    onClick={() => {
                      setModeCreationSite("depot_existant");
                      setCreationSiteOuverte(true);
                    }}>
                    Créer un client depuis un dépôt
                  </Bouton>
                )}
              </>
            )}
            {derniereActualisation && (
              <span className={styles.horodatage} title="Dernière lecture des intégrations">
                Relevé à {derniereActualisation.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
              </span>
            )}
            <Bouton variante="ghost" type="button" onClick={actualiser} chargement={loading}>
              {loading ? "Actualisation…" : "Actualiser"}
            </Bouton>
          </>
        }
      />

      <BaseDeDonneesProduction canViewSauvegardes={canViewSauvegardes} canViewSysteme={canViewSysteme} />

      <VueTaches />
      {canViewSysteme ? (
        <VueSysteme
          peutGererOpenRouter={canManageOpenRouter}
          confirmer={confirmer}
          onOuvrirComptesFournisseurs={(fournisseur) => {
            if (fournisseur === "vercel") {
              setVue("vercel");
              setVueVercel("comptes");
            } else {
              setVue("github");
              setVueGitHub("comptes");
            }
            requestAnimationFrame(() => requestAnimationFrame(() => {
              document.getElementById("depots-administrateurs")?.scrollIntoView({ block: "start" });
            }));
          }}
        />
      ) : null}

      {afficherRechercheSites && <GrilleKpi auto={vue !== "tout"}>
        <KpiConsole
          icone="sites"
          ton="bleu"
          libelle="Sites suivis"
          valeur={nombre(donneesCourantes ? pagination.total : null)}
          note={donneesCourantes
            ? `Page ${pagination.page} sur ${pagination.pages}`
            : error ? "lecture indisponible" : "lecture en cours"}
        />
        <KpiConsole
          icone="agence"
          ton="vert"
          libelle="Dépôts liés (page)"
          valeur={nombre(donneesCourantes ? resume.repositories.length : null)}
          note={!donneesCourantes
            ? error ? "lecture indisponible" : "lecture en cours"
            : erreursGitHub.length > 0
              ? compter(erreursGitHub.length, "état GitHub indisponible", "états GitHub indisponibles")
              : `${compter(resume.pullRequests.length, "pull request ouverte", "pull requests ouvertes")} sur cette page`}
        />
        <KpiConsole
          icone="eclair"
          ton={!donneesCourantes || erreursVercel.length > 0
            ? "neutre"
            : resume.echecs > 0 ? "orange" : "vert"}
          libelle="Déploiements récents (page)"
          valeur={nombre(donneesCourantes && erreursVercel.length === 0 ? resume.deployments.length : null)}
          note={!donneesCourantes
            ? error ? "lecture indisponible" : "lecture en cours"
            : erreursVercel.length > 0
              ? compter(erreursVercel.length, "site sans état Vercel lisible", "sites sans état Vercel lisible")
              : resume.echecs > 0
                ? `${compter(resume.echecs, "échec", "échecs")} à examiner`
                : "aucun échec récent"}
        />
        <KpiConsole
          icone="journal"
          ton={!donneesCourantes || erreursMgs.length > 0 ? "neutre" : "orange"}
          libelle="Données MGS (page)"
          valeur={nombre(donneesCourantes && erreursMgs.length === 0
            ? resume.mgs.tickets + resume.mgs.demandes
            : null)}
          note={!donneesCourantes
            ? error ? "lecture indisponible" : "lecture en cours"
            : erreursMgs.length > 0
              ? compter(erreursMgs.length, "site sans compteurs lisibles", "sites sans compteurs lisibles")
              : `${compter(resume.mgs.tickets, "ticket", "tickets")} · ${compter(resume.mgs.demandes, "demande", "demandes")}`}
        />
      </GrilleKpi>}

      <BarreFiltres>
        {afficherRechercheSites && <div className={styles.recherche}>
          <label htmlFor="recherche-developpement">Rechercher un site</label>
          <div className={styles.rechercheLigne}>
            <input
              id="recherche-developpement"
              type="search"
              maxLength={128}
              autoComplete="off"
              value={recherche}
              onChange={(event) => {
                setRecherche(event.target.value);
                setError(null);
              }}
              placeholder="Nom du site ou adresse URL"
              aria-describedby="aide-recherche-developpement"
            />
            {recherche && (
              <button
                type="button"
                className="ui-bouton-fantome"
                onClick={() => {
                  setRecherche("");
                  setError(null);
                }}>
                Effacer
              </button>
            )}
          </div>
          <small id="aide-recherche-developpement">
            La recherche couvre tous les sites, pas seulement la page affichée.
          </small>
        </div>}
        <div className={`${styles.vues} tabs`} role="group" aria-label="Vue du développement">
          {([
            ["tout", "Vue d’ensemble"],
            ["github", "GitHub"],
            ["vercel", "Vercel"],
            ["mgs", "Données MGS"],
          ] as const).map(([identifiant, libelle]) => (
            <button
              key={identifiant}
              type="button"
              className={vue === identifiant ? "active" : ""}
              aria-pressed={vue === identifiant}
              onClick={() => changerVue(identifiant)}>
              {libelle}
            </button>
          ))}
        </div>
      </BarreFiltres>

      {vue === "github" && <NavigationFournisseur fournisseur="github" vue={vueGitHub} onChange={setVueGitHub} />}
      {vue === "vercel" && <NavigationFournisseur fournisseur="vercel" vue={vueVercel} onChange={setVueVercel} />}
      {vue === "github" && (
        <p className={styles.contexteVue}>
          GitHub · {vueGitHub === "sites" ? "sites reliés" : vueGitHub === "comptes" ? "comptes administrateurs" : "inventaire de la plateforme"}
        </p>
      )}
      {vue === "vercel" && (
        <p className={styles.contexteVue}>
          Vercel · {vueVercel === "sites" ? "déploiements" : vueVercel === "comptes" ? "comptes administrateurs" : "inventaire de la plateforme"}
        </p>
      )}

      {afficherRechercheSites && error && (
        <div className={`notice error ${styles.erreurChargement}`} role="alert">
          <div>
            <strong>Actualisation impossible</strong>
            <p>{error}</p>
            {cleDernieresDonnees === cleRequete && rows.length > 0
              ? <span>Les dernières données chargées pour ces filtres restent affichées.</span>
              : null}
          </div>
          <button className="ui-bouton-fantome" type="button" onClick={actualiser} disabled={loading}>
            Réessayer
          </button>
        </div>
      )}
      {afficherRechercheSites && loading && (
        <ChargementConsole
          variante="ligne"
          titre="Chargement des dépôts et déploiements"
          description="Lecture des dépôts, déploiements et compteurs…"
        />
      )}

      {(afficherComptesGitHub || afficherComptesVercel) && (
        <ComptesFournisseurs afficherGithub={afficherComptesGitHub} afficherVercel={afficherComptesVercel} />
      )}

      {(afficherInventaireGitHub || afficherInventaireVercel) && (
        <InventaireFournisseurs
          afficherGithub={afficherInventaireGitHub}
          afficherVercel={afficherInventaireVercel}
        />
      )}

      {afficherRechercheSites && !loading && (!error || (rows.length > 0 && cleDernieresDonnees === cleRequete)) && (
        <>
          <PanneauConsole
            titre="Synthèse par site"
            description="Une ligne par site : l’état GitHub, le dernier déploiement Vercel et les données MGS."
            actions={<span className="muted">{compter(rows.length, "site", "sites")} sur cette page</span>}>
            {rows.length === 0 ? (
              <p className="muted">
                {rechercheAppliquee
                  ? "Aucun site ne correspond à cette recherche."
                  : "Aucun site sur cette page."}
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <caption className="visually-hidden">Intégrations des sites affichés</caption>
                  <thead>
                    <tr>
                      <th scope="col">Site / client</th>
                      <th scope="col">GitHub</th>
                      <th scope="col">Vercel</th>
                      <th scope="col">Données MGS</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const github = row.integration?.github;
                      const dernier = dernierDeploiement(row);
                      const mgs = row.integration?.supabase;
                      const compteurs = mgs?.counts;
                      const depot = github?.repository;
                      return (
                        <tr key={row.site.id}>
                          <td>
                            <strong>{row.site.name}</strong>
                            <small>{row.site.tenant?.name ?? "Espace client inconnu"}</small>
                            {row.site.archived_at && <Badge ton="orange">Suspendu</Badge>}
                          </td>
                          <td>
                            {depot ? (
                              <>
                                <strong>{depot.name}</strong>
                                <small>
                                  {depot.default_branch ?? "branche inconnue"} · {compter(depot.branches.length, "branche", "branches")} · {compter(depot.pull_requests.length, "pull request", "pull requests")}
                                </small>
                              </>
                            ) : row.error || github?.error ? (
                              <CauseFournisseur cause={{ code: null, message: row.error ?? github?.error ?? null }}>
                                <Badge ton="rouge">Indisponible</Badge>
                              </CauseFournisseur>
                            ) : (
                              <Badge>Non configuré</Badge>
                            )}
                          </td>
                          <td>
                            {dernier ? (
                              <>
                                <Badge ton={tonDeploiement(dernier.status)}>{statutLisible(dernier.status)}</Badge>
                                <small>
                                  {compter(row.integration?.vercel.deployments.length ?? 0, "déploiement", "déploiements")} · {dateDeploiement(dernier.created_at)}
                                </small>
                              </>
                            ) : row.site.deploiement?.vercel_project_id && (row.error || row.integration?.vercel.error) ? (
                              <CauseFournisseur cause={{ code: null, message: row.error ?? row.integration?.vercel.error ?? null }}>
                                <Badge ton="orange">Indisponible</Badge>
                              </CauseFournisseur>
                            ) : (
                              <Badge>Non configuré</Badge>
                            )}
                          </td>
                          <td>
                            <Badge ton={tonSupabase(mgs, row.error)}>
                              {libelleSupabase(mgs, row.error)}
                            </Badge>
                            <small>
                              {compter(compteurs?.tickets, "ticket", "tickets")} · {compter(compteurs?.requests, "demande", "demandes")}
                            </small>
                          </td>
                          <td>
                            <div className={styles.actionsLigne}>
                              <button className="ui-bouton-fantome" type="button" onClick={() => setDetailId(row.site.id)}>
                                Détails
                              </button>
                              {depot && (
                                <button className="ui-bouton-fantome" type="button" onClick={() => setEditorSite(row.site)}>
                                  Éditeur
                                </button>
                              )}
                              {canManageSites && (
                                <button
                                  className="ui-bouton-fantome"
                                  type="button"
                                  onClick={() => {
                                    const suspendre = !row.site.archived_at;
                                    confirmer({
                                      titre: suspendre
                                        ? `Archiver « ${row.site.name} » ?`
                                        : `Réactiver « ${row.site.name} » ?`,
                                      description: suspendre
                                        ? row.site.deploiement?.vercel_project_id
                                          ? "La protection Vercel sera appliquée et relue pour le projet, et ses appels aux API de la plateforme seront refusés. Vérifiez ensuite l’URL publique dans une fenêtre privée. Le dépôt, le projet et les données restent conservés."
                                          : row.site.url
                                            ? "Cette adresse publique n’a aucun projet Vercel relié. La demande sera refusée ; reliez le projet avant de suspendre l’accès public."
                                            : "Les appels aux API de la plateforme seront refusés. Aucun projet ou domaine public n’est relié ; les données et le dépôt restent conservés."
                                        : "Le site sortira des archives et, si sa protection Vercel avait été enregistrée, sa configuration précédente sera rétablie. Vérifiez ensuite l’URL publique. Ses données restent conservées.",
                                      libelleConfirmer: suspendre ? "Archiver le site" : "Réactiver le site",
                                      action: async () => {
                                        if (await onChangerArchive(row.site, suspendre ? "archiver" : "restaurer")) {
                                          actualiser();
                                        }
                                      },
                                    });
                                  }}>
                                  {row.site.archived_at ? "Réactiver" : "Archiver"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </PanneauConsole>

          {afficherGithub && (
            <PanneauConsole
              id="depots-github"
              titre="Dépôts GitHub"
              description="Code source, branches, pull requests et dernier commit."
              actions={<span className="muted">{compter(resume.repositories.length, "dépôt", "dépôts")} sur cette page</span>}>
              {resume.repositories.length === 0 ? (
                <p className="muted">
                  {rechercheAppliquee
                    ? "Aucun dépôt GitHub associé aux sites correspondant à cette recherche."
                    : "Aucun dépôt GitHub associé aux sites de cette page."}
                </p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <caption className="visually-hidden">Dépôts GitHub des sites affichés</caption>
                    <thead>
                      <tr>
                        <th scope="col">Site / client</th>
                        <th scope="col">Dépôt</th>
                        <th scope="col">Branche par défaut</th>
                        <th scope="col">Activité</th>
                        <th scope="col">Dernier commit</th>
                        <th scope="col">État</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resume.repositories.map((row) => {
                        const github = row.integration?.github;
                        const depot = github?.repository;
                        const commit = depot?.commits[0] ?? null;
                        return (
                          <tr key={row.site.id}>
                            <td>
                              <strong>{row.site.name}</strong>
                              <small>{row.site.tenant?.name ?? "Espace client inconnu"}</small>
                            </td>
                            <td>
                              {depot ? (
                                <strong>{depot.name}</strong>
                              ) : (
                                <span className="muted">{row.error ?? github?.error ?? row.site.deploiement?.github_repository}</span>
                              )}
                            </td>
                            <td>{depot?.default_branch ?? "—"}</td>
                            <td>
                              {depot ? (
                                <>
                                  <strong>{compter(depot.branches.length, "branche", "branches")}</strong>
                                  <small>{compter(depot.pull_requests.length, "PR ouverte", "PR ouvertes")}</small>
                                </>
                              ) : "—"}
                            </td>
                            <td>
                              {commit ? (
                                <>
                                  <strong>{commit.sha}</strong>
                                  <small>{commit.message}</small>
                                </>
                              ) : "—"}
                            </td>
                            <td>
                              {row.error || github?.error ? (
                                <CauseFournisseur cause={{ code: null, message: row.error ?? github?.error ?? null }}>
                                  <Badge ton="rouge">Indisponible</Badge>
                                </CauseFournisseur>
                              ) : (
                                <Badge ton="vert">Connecté</Badge>
                              )}
                            </td>
                            <td>
                              <div className={styles.actionsLigne}>
                                <button className="ui-bouton-fantome" type="button" onClick={() => setDetailId(row.site.id)}>
                                  Détails
                                </button>
                                <button className="ui-bouton-fantome" type="button" onClick={() => setEditorSite(row.site)}>
                                  Ouvrir l’éditeur
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {erreursGitHub.length > 0 && (
                <p className="notice warning">
                  Certains dépôts GitHub ne sont pas disponibles :{" "}
                  {erreursGitHub
                    .map((row) => `${row.site.name} (${row.error ?? row.integration?.github.error})`)
                    .join(" · ")}
                </p>
              )}
            </PanneauConsole>
          )}

          {afficherVercel && (
            <PanneauConsole
              id="deploiements-vercel"
              titre="Déploiements Vercel"
              description="Historique réel des déploiements Vercel, branche et commit associés, statut de mise en ligne."
              actions={<span className="muted">{compter(resume.deployments.length, "déploiement chargé", "déploiements chargés")}</span>}>
              {resume.deployments.length === 0 ? (
                <p className="muted">
                  {rechercheAppliquee
                    ? "Aucun déploiement récent disponible pour les sites correspondant à cette recherche."
                    : "Aucun déploiement récent disponible pour les sites de cette page."}
                </p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <caption className="visually-hidden">Déploiements Vercel des sites affichés</caption>
                    <thead>
                      <tr>
                        <th scope="col">Site / client</th>
                        <th scope="col">Déploiement</th>
                        <th scope="col">Branche</th>
                        <th scope="col">Commit</th>
                        <th scope="col">Statut</th>
                        <th scope="col">Date</th>
                        <th scope="col">Journaux</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resume.deployments.map(({ site, deployment }) => (
                        <tr key={`${site.id}-${deployment.id}`}>
                          <td>
                            <strong>{site.name}</strong>
                            <small>{site.tenant?.name ?? "Espace client inconnu"}</small>
                          </td>
                          <td>
                            {deployment.url
                              ? <span>{deployment.url.replace(/^https?:\/\//, "")}</span>
                              : <span className="muted">URL pas encore disponible</span>}
                            <small>{libelleCible(deployment.target)}</small>
                          </td>
                          <td>{deployment.branch ?? "—"}</td>
                          <td>{deployment.commit ?? "—"}</td>
                          <td>
                            <Badge ton={tonDeploiement(deployment.status)}>{statutLisible(deployment.status)}</Badge>
                          </td>
                          <td>{dateDeploiement(deployment.created_at)}</td>
                          <td>
                            <button
                              className="ui-bouton-fantome"
                              type="button"
                              aria-haspopup="dialog"
                              onClick={() => setCibleLogs({ site, deployment })}>
                              Lire les logs
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {rows.some((row) => row.integration?.vercel.pagination.next !== null && row.integration?.vercel.pagination.next !== undefined) && (
                <Bouton
                  variante="secondary"
                  desactive={chargementAnciens}
                  onClick={() => void chargerPlusDeploiements()}>
                  {chargementAnciens ? "Chargement de l’historique…" : "Charger plus de déploiements"}
                </Bouton>
              )}
              {erreurAnciens && <p className="notice error" role="alert">{erreurAnciens}</p>}
              {erreursVercel.length > 0 && (
                <p className="notice warning">
                  Certains états Vercel ne sont pas disponibles :{" "}
                  {erreursVercel
                    .map((row) => `${row.site.name} (${row.error ?? row.integration?.vercel.error})`)
                    .join(" · ")}
                </p>
              )}
            </PanneauConsole>
          )}

          {afficherMgs && (
            <PanneauConsole
              id="donnees-mgs"
              titre="Données MGS"
              description="Base MGS partagée par tous les sites : compteurs rattachés à chaque site et état de la base."
              actions={<span className="muted">{compter(rows.length, "site", "sites")} sur cette page</span>}>
              {rows.length === 0 ? (
                <p className="muted">Aucun site à afficher pour cette page.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <caption className="visually-hidden">Données MGS des sites affichés</caption>
                    <thead>
                      <tr>
                        <th scope="col">Site / client</th>
                        <th scope="col">Base MGS partagée</th>
                        <th scope="col">Tickets</th>
                        <th scope="col">Demandes</th>
                        <th scope="col">Prospects</th>
                        <th scope="col">Déploiements</th>
                        <th scope="col">Clés API</th>
                        <th scope="col">État</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const mgs = row.integration?.supabase;
                        const compteurs = mgs?.counts;
                        return (
                          <tr key={row.site.id}>
                            <td>
                              <strong>{row.site.name}</strong>
                              <small>{row.site.tenant?.name ?? "Espace client inconnu"}</small>
                            </td>
                            <td>
                              <span>{mgs?.project?.ref ?? mgs?.project?.url ?? "—"}</span>
                              <small>Partagé · latence {latence(mgs?.latency_ms ?? null)}</small>
                            </td>
                            <td>{nombre(compteurs?.tickets)}</td>
                            <td>{nombre(compteurs?.requests)}</td>
                            <td>{nombre(compteurs?.leads)}</td>
                            <td>{nombre(compteurs?.deployments)}</td>
                            <td>{nombre(compteurs?.credentials)}</td>
                            <td>
                              <Badge ton={tonSupabase(mgs, row.error)}>
                                {libelleSupabase(mgs, row.error)}
                              </Badge>
                              {(row.error || mgs?.error) && (
                                <small>{row.error ?? mgs?.error}</small>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {erreursMgs.length > 0 && (
                <p className="notice warning">
                  Certains compteurs MGS sont indisponibles :{" "}
                  {erreursMgs
                    .map((row) => `${row.site.name} (${row.error ?? row.integration?.supabase?.error})`)
                    .join(" · ")}
                </p>
              )}
            </PanneauConsole>
          )}

          <Pagination
            page={pagination.page}
            pages={pagination.pages}
            total={pagination.total}
            taille={taillePage}
            libelle="sites"
            tailles={TAILLES_PAGE}
            onPage={(suivante) => {
              setLoading(true);
              setError(null);
              setPage(suivante);
            }}
            onTaille={(suivante) => {
              setLoading(true);
              setError(null);
              setTaillePage(suivante);
              setPage(1);
            }}
          />
        </>
      )}

      <Drawer
        open={Boolean(detailRow)}
        title={detailRow?.site.name ?? "Détails du site"}
        description={
          detailRow
            ? `${detailRow.site.tenant?.name ?? "Espace client inconnu"} · vue technique complète`
            : undefined
        }
        onClose={() => setDetailId(null)}>
        {detailRow && (
          <div className={styles.detail}>
            <section className={styles.detailSection} aria-labelledby="detail-github">
              <div className={styles.detailEntete}>
                <h3 id="detail-github">GitHub</h3>
                {detailRow.integration?.github.repository && (
                  <strong>{detailRow.integration.github.repository.name}</strong>
                )}
              </div>
              {detailRow.error || detailRow.integration?.github.error ? (
                <p className="notice warning">
                  {detailRow.error ?? detailRow.integration?.github.error}
                </p>
              ) : detailRow.integration?.github.repository ? (
                <>
                  <p className="muted">
                    Branche par défaut : <strong>{detailRow.integration.github.repository.default_branch ?? "inconnue"}</strong>
                  </p>
                  <h4>Branches ({detailRow.integration.github.repository.branches.length})</h4>
                  {detailRow.integration.github.repository.branches.length === 0 ? (
                    <p className="muted">Aucune branche lisible.</p>
                  ) : (
                    <ul className={styles.detailListe}>
                      {detailRow.integration.github.repository.branches.slice(0, 20).map((branche) => {
                        const estDefault = branche.name === (detailRow.integration?.github.repository?.default_branch ?? null);
                        const idAction = `branch:${branche.name}`;
                        return (
                          <li key={branche.name} className={styles.detailGitLigne}>
                            <span>
                              <strong>{branche.name}</strong>
                              <small>{branche.commit ?? "commit inconnu"}</small>
                            </span>
                            {canEdit && !estDefault ? (
                              <span className={styles.detailGitActions}>
                                <button
                                  type="button"
                                  className={styles.boutonActionDanger}
                                  disabled={actionGitEnCours !== null}
                                  onClick={() => detailRow.integration?.github.repository && agirSurGit(detailRow.site, { type: "delete_branch", branch: branche.name })}>
                                  {actionGitEnCours === idAction ? "Suppression…" : "Supprimer"}
                                </button>
                              </span>
                            ) : estDefault ? <small>défaut</small> : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {erreurGit ? <p className={styles.gitErreur} role="alert">{erreurGit}</p> : null}
                  <h4>Pull requests ouvertes ({detailRow.integration.github.repository.pull_requests.length})</h4>
                  {detailRow.integration.github.repository.pull_requests.length === 0 ? (
                    <p className="muted">Aucune pull request ouverte.</p>
                  ) : (
                    <ul className={styles.detailListe}>
                      {detailRow.integration.github.repository.pull_requests.map((pull) => {
                        const idAction = `pr:${pull.number}`;
                        return (
                          <li key={pull.number} className={styles.detailGitLigne}>
                            <span>
                              <strong>
                                #{pull.number} · {pull.title}
                              </strong>
                              {pull.ci ? (
                                <Badge ton={tonCi(pull.ci)}>{LIBELLES_CI[pull.ci]}</Badge>
                              ) : null}
                              <small>
                                {pull.head_branch} → {pull.base_branch}
                                {pull.draft ? " · brouillon" : ""}
                              </small>
                            </span>
                            {canEdit ? (
                              <span className={styles.detailGitActions}>
                                <button
                                  type="button"
                                  className={styles.boutonActionNeutre}
                                  disabled={actionGitEnCours !== null}
                                  onClick={() => agirSurGit(detailRow.site, { type: "close_pull_request", number: pull.number, title: pull.title })}>
                                  {actionGitEnCours === idAction ? "Fermeture…" : "Fermer la PR"}
                                </button>
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <h4>Derniers commits</h4>
                  {detailRow.integration.github.repository.commits.length === 0 ? (
                    <p className="muted">Aucun commit lisible.</p>
                  ) : (
                    <ul className={styles.detailListe}>
                      {detailRow.integration.github.repository.commits.map((commit) => (
                        <li key={commit.sha}>
                          <strong>{commit.sha} · {commit.message}</strong>
                          <small>{dateIso(commit.committed_at)}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="muted">Aucun dépôt GitHub associé à ce site.</p>
              )}
            </section>

            <section className={styles.detailSection} aria-labelledby="detail-vercel">
              <div className={styles.detailEntete}>
                <h3 id="detail-vercel">Vercel</h3>
              </div>
              {detailRow.integration?.vercel.error && !detailRow.integration.vercel.deployments.length ? (
                <p className="notice warning">{detailRow.integration.vercel.error}</p>
              ) : detailRow.integration?.vercel.deployments.length ? (
                <>
                  <ul className={styles.detailListe}>
                    {detailRow.integration.vercel.deployments.map((deploiement) => (
                      <li key={deploiement.id}>
                        <strong>{deploiement.branch ?? "branche inconnue"} · {deploiement.commit ?? "commit inconnu"}</strong>
                        <small>
                          <Badge ton={tonDeploiement(deploiement.status)}>{statutLisible(deploiement.status)}</Badge>
                          {" · "}{dateDeploiement(deploiement.created_at)}
                          {deploiement.url && <> · {deploiement.url.replace(/^https?:\/\//, "")}</>}
                        </small>
                        <button
                          className="ui-bouton-fantome"
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => setCibleLogs({ site: detailRow.site, deployment: deploiement })}>
                          Lire les logs
                        </button>
                      </li>
                    ))}
                  </ul>
                  {detailRow.integration.vercel.history?.length ? (
                    <>
                      <h4>Événements reçus ({detailRow.integration.vercel.history.length})</h4>
                      <ul className={styles.detailListe}>
                        {detailRow.integration.vercel.history.map((evenement) => (
                          <li key={evenement.event_id}>
                            <strong>{LIBELLE_EVENEMENT_VERCEL[evenement.event_type] ?? evenement.event_type}</strong>
                            <small>
                              {statutLisible(evenement.status)} · {libelleCible(evenement.target)} · {displayDate(evenement.created_at)}
                            </small>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </>
              ) : (
                <p className="muted">Aucun déploiement Vercel récent.</p>
              )}
              {detailRow.integration?.vercel.history_error && (
                <p className="notice warning">{detailRow.integration.vercel.history_error}</p>
              )}
            </section>

            <section className={styles.detailSection} aria-labelledby="detail-mgs">
              <div className={styles.detailEntete}>
                <h3 id="detail-mgs">Données MGS</h3>
              </div>
              {detailRow.error || detailRow.integration?.supabase?.error ? (
                <p className="notice warning">
                  {detailRow.error ?? detailRow.integration?.supabase?.error}
                </p>
              ) : detailRow.integration?.supabase?.configured ? (
                <>
                  <p className="muted">
                    Base MGS partagée dans le Centre : {detailRow.integration.supabase.project?.ref ?? "configurée"} · latence{" "}
                    {latence(detailRow.integration.supabase.latency_ms)}
                  </p>
                  <dl className={styles.detailCompteurs}>
                    <div><dt>Tickets</dt><dd>{nombre(detailRow.integration.supabase.counts?.tickets)}</dd></div>
                    <div><dt>Demandes</dt><dd>{nombre(detailRow.integration.supabase.counts?.requests)}</dd></div>
                    <div><dt>Prospects</dt><dd>{nombre(detailRow.integration.supabase.counts?.leads)}</dd></div>
                    <div><dt>Déploiements</dt><dd>{nombre(detailRow.integration.supabase.counts?.deployments)}</dd></div>
                    <div><dt>Clés API actives</dt><dd>{nombre(detailRow.integration.supabase.counts?.credentials)}</dd></div>
                  </dl>
                </>
              ) : (
                <p className="muted">La base MGS partagée n’est pas configurée.</p>
              )}
            </section>

            <div className={styles.detailActions}>
              {detailRow.integration?.github.repository && (
                <button
                  className="ui-bouton"
                  type="button"
                  onClick={() => {
                    setEditorSite(detailRow.site);
                    setDetailId(null);
                  }}>
                  Ouvrir l’éditeur de code
                </button>
              )}
              <button className="ui-bouton-fantome" type="button" onClick={() => setDetailId(null)}>
                Fermer
              </button>
            </div>
          </div>
        )}
      </Drawer>

      {canProvisionSites && creationSiteOuverte && (
        <ProvisionnerSite
          ouvert={creationSiteOuverte}
          modeInitial={modeCreationSite}
          onFermer={() => setCreationSiteOuverte(false)}
          onProvisioned={actualiser}
          confirmer={confirmer}
        />
      )}

      {editorSite && (
        <EditeurCode
          site={{ id: editorSite.id, name: editorSite.name }}
          canEdit={canEdit}
          canMerge={canMerge}
          onClose={() => setEditorSite(null)}
          onOuvrirSysteme={() => {
            setEditorSite(null);
            requestAnimationFrame(() => requestAnimationFrame(() => {
              document.getElementById("vue-systeme")?.scrollIntoView({ block: "start" });
            }));
          }}
        />
      )}
      {cibleLogs && (
        <JournauxDeploiement
          cible={cibleLogs}
          onClose={() => setCibleLogs(null)}
        />
      )}
    </section>
  );
}
