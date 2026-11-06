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

      const integrations = await Promise.all(sites.map(async (site): Promise<IntegrationRow> => {
        if (!site.deploiement?.github_repository && !site.deploiement?.vercel_project_id) {
          return { site, integration: null, error: null };
        }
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
  }, [page]);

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

  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Projets connectés</p>
          <h2>Développement</h2>
          <p>Dépôts GitHub, déploiements Vercel et accès direct à l’éditeur.</p>
        </div>
        <button className={styles.refresh} type="button" onClick={() => {
          setLoading(true);
          setError(null);
          setRevision((value) => value + 1);
        }} disabled={loading}>
          {loading ? "Actualisation…" : "Actualiser"}
        </button>
      </header>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {loading && <p className={styles.message} role="status">Chargement des dépôts et déploiements…</p>}

      {!loading && !error && (
        <>
          <section className={styles.section} aria-labelledby="depots-github">
            <div className={styles.sectionTitle}>
              <h3 id="depots-github">Dépôts GitHub</h3>
              <span>{repositories.length} sur cette page · {pagination.total} sites au total</span>
            </div>
            {repositories.length === 0 ? (
              <p className={styles.message}>Aucun dépôt GitHub associé aux sites de cette page.</p>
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
          </section>

          <section className={styles.section} aria-labelledby="deploiements-vercel">
            <div className={styles.sectionTitle}>
              <h3 id="deploiements-vercel">Déploiements Vercel</h3>
              <span>{deployments.length} déploiement{deployments.length === 1 ? "" : "s"} récents</span>
            </div>
            {deployments.length === 0 ? (
              <p className={styles.message}>Aucun déploiement récent disponible pour les sites de cette page.</p>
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
            {rows.some((row) => row.error || row.integration?.vercel.error) && (
              <p className={styles.warning}>
                Certains états Vercel ne sont pas disponibles :{" "}
                {rows
                  .filter((row) => row.error || row.integration?.vercel.error)
                  .map((row) => `${row.site.name} (${row.error ?? row.integration?.vercel.error})`)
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
