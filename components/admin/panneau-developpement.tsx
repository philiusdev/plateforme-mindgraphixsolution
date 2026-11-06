"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { Site } from "./contrat";
import { EditeurCode } from "./editeur-code";
import styles from "./panneau-developpement.module.css";

const TAILLE_PAGE = 10;

type Pagination = { page: number; pages: number; total: number };
type Deployment = {
  id: string;
  url: string;
  status: string;
  target: string | null;
  created_at: number | null;
  commit: string | null;
  branch: string | null;
};
type SupabaseCounts = {
  tickets: number | null;
  requests: number | null;
  leads: number | null;
  deployments: number | null;
  credentials: number | null;
};
type SupabaseEtat = {
  configured: boolean;
  shared: boolean;
  project: { url: string; ref: string | null } | null;
  latency_ms: number | null;
  error: string | null;
  counts: SupabaseCounts | null;
};
type Integrations = {
  site: { id: string; name: string };
  github: {
    repository: {
      name: string;
      url: string;
      default_branch: string | null;
    } | null;
    error: string | null;
  };
  vercel: {
    deployments: Deployment[];
    error: string | null;
  };
  supabase: SupabaseEtat;
};
type IntegrationRow = {
  site: Site;
  integration: Integrations | null;
  error: string | null;
};

function messageErreur(payload: unknown, fallback: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
    ? payload.error
    : fallback;
}

function dateDeployment(timestamp: number | null): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "Date inconnue";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(timestamp);
}

function nombre(valeur: number | null | undefined): string {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return "—";
  return new Intl.NumberFormat("fr-FR").format(valeur);
}

function latence(valeur: number | null): string {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return "—";
  return `${new Intl.NumberFormat("fr-FR").format(valeur)} ms`;
}

function statutLisible(status: string): string {
  const statuts: Record<string, string> = {
    BUILDING: "En cours",
    QUEUED: "En attente",
    INITIALIZING: "Initialisation",
    READY: "Prêt",
    ERROR: "Échec",
    CANCELED: "Annulé",
  };
  return statuts[status.toUpperCase()] ?? status;
}

export function PanneauDeveloppement({
  canEdit,
  canMerge,
}: {
  canEdit: boolean;
  canMerge: boolean;
}) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [recherche, setRecherche] = useState("");
  const [rechercheAppliquee, setRechercheAppliquee] = useState("");
  const [rows, setRows] = useState<IntegrationRow[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorSite, setEditorSite] = useState<Site | null>(null);

  const charger = useCallback(async (signal: AbortSignal): Promise<{
    rows: IntegrationRow[];
    pagination: Pagination | null;
    error: string | null;
  }> => {
    try {
      const params = new URLSearchParams({
        sections: "sites",
        sites_page: String(page),
        sites_taille: String(TAILLE_PAGE),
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
      // Supabase a montrer.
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
  }, [page, rechercheAppliquee]);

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
      setRows(result.rows);
      if (result.pagination) setPagination(result.pagination);
      setError(result.error);
      setLoading(false);
    });
    return () => controller.abort();
  }, [charger, revision]);

  const repositories = useMemo(
    () => rows.filter((row) => row.site.deploiement?.github_repository),
    [rows],
  );
  const deployments = useMemo(
    () => rows.flatMap((row) => (row.integration?.vercel.deployments ?? []).map((deployment) => ({ site: row.site, deployment }))),
    [rows],
  );
  const projetsVercel = useMemo(
    () => rows.filter((row) => row.site.deploiement?.vercel_project_id),
    [rows],
  );
  const resumeSupabase = useMemo(() => rows.reduce(
    (resume, row) => {
      const compteurs = row.integration?.supabase.counts;
      return {
        tickets: resume.tickets + (compteurs?.tickets ?? 0),
        demandes: resume.demandes + (compteurs?.requests ?? 0),
        prospects: resume.prospects + (compteurs?.leads ?? 0),
        deploiements: resume.deploiements + (compteurs?.deployments ?? 0),
      };
    },
    { tickets: 0, demandes: 0, prospects: 0, deploiements: 0 },
  ), [rows]);
  const erreursVercel = rows.filter((row) =>
    row.site.deploiement?.vercel_project_id && (row.error || row.integration?.vercel.error),
  );
  const erreursGitHub = repositories.filter((row) =>
    row.error || row.integration?.github.error,
  );
  const erreursSupabase = rows.filter((row) =>
    row.error || row.integration?.supabase.error,
  );

  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Projets connectés</p>
          <h2>Développement</h2>
          <p>Dépôts GitHub, déploiements Vercel et données Supabase, site par site.</p>
        </div>
        <button className={styles.refresh} type="button" onClick={() => {
          setLoading(true);
          setError(null);
          setRevision((value) => value + 1);
        }} disabled={loading}>
          {loading ? "Actualisation…" : "Actualiser"}
        </button>
      </header>

      <div className={styles.kpiGrid} aria-label="Résumé du développement">
        <article className={styles.kpi}>
          <span className={styles.kpiLabel}>Sites suivis</span>
          <strong className={styles.kpiValue}>{nombre(pagination.total)}</strong>
          <span className={styles.kpiHint}>
            {pagination.total === 1 ? "Site correspondant" : "Sites correspondants"} · page {pagination.page} sur {pagination.pages}
          </span>
        </article>
        <article className={styles.kpi}>
          <span className={styles.kpiLabel}>Dépôts GitHub</span>
          <strong className={styles.kpiValue}>{nombre(repositories.length)}</strong>
          <span className={styles.kpiHint}>Sur cette page · {nombre(rows.length)} site{rows.length === 1 ? "" : "s"} inspecté{rows.length === 1 ? "" : "s"}</span>
        </article>
        <article className={styles.kpi}>
          <span className={styles.kpiLabel}>Déploiements Vercel</span>
          <strong className={styles.kpiValue}>{nombre(deployments.length)}</strong>
          <span className={styles.kpiHint}>{nombre(projetsVercel.length)} projet{projetsVercel.length === 1 ? "" : "s"} Vercel sur cette page</span>
        </article>
        <article className={styles.kpi}>
          <span className={styles.kpiLabel}>Données Supabase</span>
          <strong className={styles.kpiValue}>{nombre(resumeSupabase.tickets + resumeSupabase.demandes)}</strong>
          <span className={styles.kpiHint}>
            {nombre(resumeSupabase.tickets)} ticket{resumeSupabase.tickets === 1 ? "" : "s"} · {nombre(resumeSupabase.demandes)} demande{resumeSupabase.demandes === 1 ? "" : "s"} liés à ces sites
          </span>
        </article>
      </div>

      <div className={styles.search}>
        <label htmlFor="recherche-developpement">Rechercher un site</label>
        <div className={styles.searchInput}>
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
      </div>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {loading && <p className={styles.message} role="status">Chargement des dépôts et déploiements…</p>}

      {!loading && !error && (
        <>
          <section className={styles.section} aria-labelledby="depots-github">
            <div className={styles.sectionTitle}>
              <div>
                <h3 id="depots-github">Dépôts GitHub</h3>
                <p className={styles.sectionLead}>Code source, branche par défaut et accès à l’éditeur.</p>
              </div>
              <span className={styles.countPill}>{repositories.length} dépôt{repositories.length === 1 ? "" : "s"} sur cette page</span>
            </div>
            {repositories.length === 0 ? (
              <p className={styles.message}>
                {rechercheAppliquee
                  ? "Aucun dépôt GitHub associé aux sites correspondant à cette recherche."
                  : "Aucun dépôt GitHub associé aux sites de cette page."}
              </p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead><tr><th>Site / client</th><th>Dépôt</th><th>Branche par défaut</th><th>État</th><th>Action</th></tr></thead>
                  <tbody>
                    {repositories.map(({ site, integration, error: integrationError }) => {
                      const github = integration?.github;
                      return (
                        <tr key={site.id}>
                          <td><strong>{site.name}</strong><small>{site.tenant?.name ?? "Client non renseigné"}</small></td>
                          <td>
                            {github?.repository ? (
                              <a href={github.repository.url} target="_blank" rel="noreferrer">{github.repository.name}</a>
                            ) : <span className={styles.muted}>{integrationError ?? github?.error ?? site.deploiement?.github_repository}</span>}
                          </td>
                          <td>{github?.repository?.default_branch ?? "—"}</td>
                          <td><span className={integrationError || github?.error ? styles.badgeError : styles.badgeOk}>
                            {integrationError || github?.error ? "Indisponible" : "Connecté"}
                          </span></td>
                          <td><button className={styles.editorButton} type="button" onClick={() => setEditorSite(site)}>Ouvrir l’éditeur</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {erreursGitHub.length > 0 && (
              <p className={styles.warning}>
                Certains dépôts GitHub ne sont pas disponibles :{" "}
                {erreursGitHub
                  .map((row) => `${row.site.name} (${row.error ?? row.integration?.github.error})`)
                  .join(" · ")}
              </p>
            )}
          </section>

          <section className={styles.section} aria-labelledby="deploiements-vercel">
            <div className={styles.sectionTitle}>
              <div>
                <h3 id="deploiements-vercel">Déploiements Vercel</h3>
                <p className={styles.sectionLead}>Derniers déploiements et statut de mise en ligne.</p>
              </div>
              <span className={styles.countPill}>{deployments.length} déploiement{deployments.length === 1 ? "" : "s"} récent{deployments.length === 1 ? "" : "s"}</span>
            </div>
            {deployments.length === 0 ? (
              <p className={styles.message}>
                {rechercheAppliquee
                  ? "Aucun déploiement récent disponible pour les sites correspondant à cette recherche."
                  : "Aucun déploiement récent disponible pour les sites de cette page."}
              </p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead><tr><th>Site / client</th><th>Déploiement</th><th>Branche</th><th>Statut</th><th>Date</th></tr></thead>
                  <tbody>
                    {deployments.map(({ site, deployment }) => (
                      <tr key={`${site.id}-${deployment.id}`}>
                        <td><strong>{site.name}</strong><small>{site.tenant?.name ?? "Client non renseigné"}</small></td>
                        <td><a href={deployment.url} target="_blank" rel="noreferrer">Ouvrir le site déployé</a></td>
                        <td>{deployment.branch ?? "—"}</td>
                        <td><span className={deployment.status.toUpperCase() === "READY" ? styles.badgeOk : deployment.status.toUpperCase() === "ERROR" ? styles.badgeError : styles.badgePending}>
                          {statutLisible(deployment.status)}
                        </span></td>
                        <td>{dateDeployment(deployment.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {erreursVercel.length > 0 && (
              <p className={styles.warning}>
                Certains états Vercel ne sont pas disponibles :{" "}
                {erreursVercel
                  .map((row) => `${row.site.name} (${row.error ?? row.integration?.vercel.error})`)
                  .join(" · ")}
              </p>
            )}
          </section>

          <section className={styles.section} aria-labelledby="donnees-supabase">
            <div className={styles.sectionTitle}>
              <div>
                <h3 id="donnees-supabase">Données Supabase</h3>
                <p className={styles.sectionLead}>
                  Projet partagé par tous les sites : compteurs rattachés à chaque site.
                </p>
              </div>
              <span className={styles.countPill}>{rows.length} site{rows.length === 1 ? "" : "s"} sur cette page</span>
            </div>
            {rows.length === 0 ? (
              <p className={styles.message}>Aucun site à afficher pour cette page.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Site / client</th>
                      <th>Projet partagé</th>
                      <th>Tickets</th>
                      <th>Demandes</th>
                      <th>Prospects</th>
                      <th>Déploiements</th>
                      <th>Clés API</th>
                      <th>État</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ site, integration, error: integrationError }) => {
                      const supabase = integration?.supabase;
                      const compteurs = supabase?.counts;
                      const etat = integrationError
                        ? { classe: styles.badgeError, libelle: "Indisponible" }
                        : supabase?.error
                          ? { classe: styles.badgePending, libelle: "Partiel" }
                          : supabase?.configured
                            ? { classe: styles.badgeOk, libelle: "Connecté" }
                            : { classe: styles.badgePending, libelle: "Non configuré" };
                      const tableauDeBord = supabase?.project?.ref
                        ? `https://supabase.com/dashboard/project/${supabase.project.ref}`
                        : null;
                      return (
                        <tr key={site.id}>
                          <td><strong>{site.name}</strong><small>{site.tenant?.name ?? "Client non renseigné"}</small></td>
                          <td>
                            {tableauDeBord ? (
                              <a href={tableauDeBord} target="_blank" rel="noreferrer">
                                {supabase?.project?.ref ?? "Projet Supabase"}
                              </a>
                            ) : <span className={styles.muted}>{supabase?.project?.url ?? "—"}</span>}
                            <small>Partagé · latence {latence(supabase?.latency_ms ?? null)}</small>
                          </td>
                          <td>{nombre(compteurs?.tickets)}</td>
                          <td>{nombre(compteurs?.requests)}</td>
                          <td>{nombre(compteurs?.leads)}</td>
                          <td>{nombre(compteurs?.deployments)}</td>
                          <td>{nombre(compteurs?.credentials)}</td>
                          <td>
                            <span className={etat.classe}>{etat.libelle}</span>
                            {(integrationError || supabase?.error) && (
                              <small>{integrationError ?? supabase?.error}</small>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {erreursSupabase.length > 0 && (
              <p className={styles.warning}>
                Certains compteurs Supabase sont indisponibles :{" "}
                {erreursSupabase
                  .map((row) => `${row.site.name} (${row.error ?? row.integration?.supabase.error})`)
                  .join(" · ")}
              </p>
            )}
          </section>

          <nav className={styles.pagination} aria-label="Pagination des projets">
            <span>{pagination.total} sites · page {pagination.page} sur {pagination.pages}</span>
            <div>
              <button type="button" onClick={() => {
                setLoading(true);
                setError(null);
                setPage((value) => Math.max(1, value - 1));
              }} disabled={loading || page <= 1}>Précédent</button>
              <button type="button" onClick={() => {
                setLoading(true);
                setError(null);
                setPage((value) => Math.min(pagination.pages, value + 1));
              }} disabled={loading || page >= pagination.pages}>Suivant</button>
            </div>
          </nav>
        </>
      )}

      {editorSite && (
        <EditeurCode
          site={{ id: editorSite.id, name: editorSite.name }}
          canEdit={canEdit}
          canMerge={canMerge}
          onClose={() => setEditorSite(null)}
        />
      )}
    </section>
  );
}
