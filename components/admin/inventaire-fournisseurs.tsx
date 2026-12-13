"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge, Bouton, ChargementConsole, Drawer } from "@/components/ui";

import { compter } from "./affichage";
import { libelleCible, statutLisible } from "./integrations";
import { PanneauConsole } from "./console-ui";
import styles from "./inventaire-fournisseurs.module.css";

type DepotGitHub = {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  archived: boolean;
  default_branch: string | null;
  pushed_at: string | null;
};

type DepotDetail = {
  repository: {
    full_name: string;
    description: string | null;
    default_branch: string | null;
    visibility: "private" | "public";
    archived: boolean;
    pushed_at: string | null;
  };
  branches: { items: { name: string; commit: string | null }[]; error: string | null };
  pull_requests: {
    items: {
      number: number;
      title: string;
      body: string | null;
      state: "open" | "closed" | "merged";
      draft: boolean;
      updated_at: string | null;
      author: string | null;
      head_branch: string | null;
      base_branch: string | null;
      head_sha: string | null;
      comments: number | null;
      commits: number | null;
      additions: number | null;
      deletions: number | null;
      changed_files: number | null;
      labels: string[];
    }[];
    error: string | null;
  };
  issues: {
    items: {
      number: number;
      title: string;
      body: string | null;
      state: "open" | "closed";
      updated_at: string | null;
      author: string | null;
      comments: number | null;
      labels: string[];
    }[];
    error: string | null;
  };
  commits: {
    items: { sha: string; message: string | null; author: string | null; committed_at: string | null }[];
    error: string | null;
  };
};

export type ProjetVercel = {
  id: string;
  name: string;
  url: string;
  framework: string | null;
  updated_at: string | null;
  github_repository: string | null;
};

type DeploiementVercel = {
  id: string;
  name: string;
  url: string | null;
  state: string;
  target: "production" | "preview";
  created_at: string | null;
  branch: string | null;
  commit: string | null;
};

type LigneLogBuild = { type: string; created_at: number | null; text: string | null };

type EtatInventaire<T, Curseur> = {
  allowed: boolean;
  configured: boolean;
  items: T[];
  next: Curseur | null;
  error: string | null;
  loading: boolean;
};

type ReponseInventaire = {
  github: {
    allowed: boolean;
    configured: boolean;
    items: DepotGitHub[];
    next_page: number | null;
    error: string | null;
  };
  vercel: {
    allowed: boolean;
    configured: boolean;
    items: ProjetVercel[];
    next: string | null;
    error: string | null;
  };
};

function messageErreur(payload: unknown, fallback: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
    ? payload.error
    : fallback;
}

async function demanderInventaire(params: URLSearchParams, signal?: AbortSignal): Promise<ReponseInventaire> {
  const response = await fetch(`/api/admin/development/providers?${params}`, {
    cache: "no-store",
    signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || typeof payload !== "object" || !("github" in payload) || !("vercel" in payload)) {
    throw new Error(messageErreur(payload, "L’inventaire GitHub/Vercel est indisponible."));
  }
  return payload as ReponseInventaire;
}

function datePoussee(value: string | null): string {
  if (!value) return "Activité inconnue";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Activité inconnue";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function dateHeureLog(timestamp: number | null): string | null {
  if (timestamp === null) return null;
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? date.toLocaleTimeString("fr-FR") : null;
}

function dateHeureIso(value: string | null): string {
  return value ? datePoussee(value) : "Date inconnue";
}

export function ExplorateurDepotGitHub({ repository, compteId, onClose, afficherEntete = true }: {
  repository: string;
  /** Compte personnel qui porte le depot ; absent : jeton de la plateforme. */
  compteId?: string;
  onClose: () => void;
  afficherEntete?: boolean;
}) {
  const [detail, setDetail] = useState<DepotDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [vue, setVue] = useState<"pulls" | "issues" | "branches" | "commits">("pulls");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ repository });
    if (compteId) params.set("compte_id", compteId);
    void fetch(`/api/admin/development/providers/github/repository?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(payload, "Le dépôt GitHub est indisponible."));
      if (
        !payload ||
        typeof payload !== "object" ||
        !("repository" in payload) ||
        !("pull_requests" in payload) ||
        !("issues" in payload) ||
        !("branches" in payload) ||
        !("commits" in payload)
      ) throw new Error("La réponse du dépôt GitHub est invalide.");
      setDetail(payload as DepotDetail);
    }).catch((caught: unknown) => {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "Le dépôt GitHub est indisponible.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [compteId, repository]);

  const onglets = [
    ["pulls", `Pull requests (${detail?.pull_requests.items.length ?? 0})`],
    ["issues", `Issues (${detail?.issues.items.length ?? 0})`],
    ["branches", `Branches (${detail?.branches.items.length ?? 0})`],
    ["commits", `Commits (${detail?.commits.items.length ?? 0})`],
  ] as const;

  return (
    <section className={styles.explorateurGitHub} aria-label={`Dépôt ${repository} dans le Centre de contrôle`}>
      {afficherEntete && (
        <header className={styles.historiqueEntete}>
          <div>
            <strong>{detail?.repository.full_name ?? repository}</strong>
            {detail?.repository.description && <p className="muted">{detail.repository.description}</p>}
            {detail && (
              <p className="muted">
                {detail.repository.visibility === "private" ? "Privé" : "Public"}
                {" · Branche par défaut : "}{detail.repository.default_branch ?? "inconnue"}
                {detail.repository.archived ? " · Dépôt archivé" : ""}
                {" · Dernière activité : "}{dateHeureIso(detail.repository.pushed_at)}
              </p>
            )}
          </div>
          <button type="button" className="ui-bouton-fantome" onClick={onClose}>Fermer</button>
        </header>
      )}
      {loading && <p className="notice" role="status">Lecture du dépôt GitHub…</p>}
      {error && <p className="notice warning" role="alert">{error}</p>}
      {detail && (
        <>
          <div className={styles.explorateurOnglets} role="group" aria-label="Contenu du dépôt">
            {onglets.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={vue === id}
                className={vue === id ? styles.explorateurOngletActif : ""}
                onClick={() => setVue(id)}>
                {label}
              </button>
            ))}
          </div>
          {vue === "pulls" && (
            <div className={styles.explorateurListe}>
              {detail.pull_requests.error && <p className="notice warning">{detail.pull_requests.error}</p>}
              {!detail.pull_requests.error && detail.pull_requests.items.length === 0 && <p className="muted">Aucune pull request.</p>}
              {detail.pull_requests.items.map((pull) => (
                <details key={pull.number} className={styles.explorateurEntree}>
                  <summary>
                    <strong>#{pull.number} · {pull.title}</strong>
                    <span>
                      {pull.state === "merged" ? "Fusionnée" : pull.state === "closed" ? "Fermée" : pull.draft ? "Brouillon" : "Ouverte"}
                      {" · "}{pull.head_branch ?? "branche inconnue"} → {pull.base_branch ?? "branche inconnue"}
                    </span>
                  </summary>
                  <div className={styles.explorateurCorps}>
                    <p>{pull.author ? `Par ${pull.author}` : "Auteur inconnu"} · mise à jour {dateHeureIso(pull.updated_at)}</p>
                    <p>
                      {compter(pull.commits, "commit", "commits")} · {compter(pull.changed_files, "fichier", "fichiers")} ·
                      {" +"}{pull.additions ?? "—"} / -{pull.deletions ?? "—"} lignes ·
                      {" "}{compter(pull.comments ?? 0, "commentaire", "commentaires")}
                    </p>
                    {pull.head_sha && <code>{pull.head_sha}</code>}
                    {pull.labels.length > 0 && <p>Labels : {pull.labels.join(", ")}</p>}
                    <pre>{pull.body || "Aucune description fournie."}</pre>
                  </div>
                </details>
              ))}
            </div>
          )}
          {vue === "issues" && (
            <div className={styles.explorateurListe}>
              {detail.issues.error && <p className="notice warning">{detail.issues.error}</p>}
              {!detail.issues.error && detail.issues.items.length === 0 && <p className="muted">Aucune issue.</p>}
              {detail.issues.items.map((issue) => (
                <details key={issue.number} className={styles.explorateurEntree}>
                  <summary>
                    <strong>#{issue.number} · {issue.title}</strong>
                    <span>{issue.state === "open" ? "Ouverte" : "Fermée"} · {issue.author ?? "Auteur inconnu"} · {compter(issue.comments ?? 0, "commentaire", "commentaires")}</span>
                  </summary>
                  <div className={styles.explorateurCorps}>
                    <p>Mise à jour {dateHeureIso(issue.updated_at)}{issue.labels.length ? ` · ${issue.labels.join(", ")}` : ""}</p>
                    <pre>{issue.body || "Aucune description fournie."}</pre>
                  </div>
                </details>
              ))}
            </div>
          )}
          {vue === "branches" && (
            <div className={styles.explorateurListe}>
              {detail.branches.error && <p className="notice warning">{detail.branches.error}</p>}
              {!detail.branches.error && detail.branches.items.length === 0 && <p className="muted">Aucune branche lisible.</p>}
              {detail.branches.items.map((branch) => (
                <div key={branch.name} className={styles.explorateurEntree}>
                  <strong>{branch.name}</strong>
                  {branch.commit && <code>{branch.commit}</code>}
                </div>
              ))}
            </div>
          )}
          {vue === "commits" && (
            <div className={styles.explorateurListe}>
              {detail.commits.error && <p className="notice warning">{detail.commits.error}</p>}
              {!detail.commits.error && detail.commits.items.length === 0 && <p className="muted">Aucun commit lisible.</p>}
              {detail.commits.items.map((commit) => (
                <div key={commit.sha} className={styles.explorateurEntree}>
                  <strong>{commit.sha.slice(0, 12)} · {commit.message ?? "Message absent"}</strong>
                  <span>{commit.author ?? "Auteur inconnu"} · {dateHeureIso(commit.committed_at)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function JournauxDeploiementVercel({ projet, deploiement, compteId }: {
  projet: ProjetVercel;
  deploiement: DeploiementVercel;
  compteId?: string;
}) {
  const [lignes, setLignes] = useState<LigneLogBuild[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ project_id: projet.id });
    if (compteId) params.set("compte_id", compteId);
    void fetch(
      `/api/admin/development/providers/deployments/${encodeURIComponent(deploiement.id)}/logs?${params}`,
      { cache: "no-store", signal: controller.signal },
    ).then(async (response) => {
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(messageErreur(payload, "Les logs Vercel sont indisponibles."));
      if (!payload || typeof payload !== "object" || !("logs" in payload) || !Array.isArray(payload.logs)) {
        throw new Error("La réponse des logs Vercel est invalide.");
      }
      setLignes(payload.logs as LigneLogBuild[]);
    }).catch((caught: unknown) => {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "Les logs Vercel sont indisponibles.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [compteId, deploiement.id, projet.id]);

  return (
    <div className={styles.deploiementLogs} aria-label={`Logs du déploiement ${deploiement.name}`}>
      {loading && (
        <ChargementConsole variante="ligne" titre="Chargement des logs du build" />
      )}
      {error && <p className="notice warning" role="alert">{error}</p>}
      {!loading && !error && lignes.length === 0 && <p className="muted">Aucune ligne de log disponible.</p>}
      {!loading && !error && lignes.length > 0 && (
        <ol>
          {lignes.map((ligne, index) => (
            <li key={`${ligne.created_at ?? "sans-date"}-${index}`}>
              <span>{ligne.type}</span>
              {dateHeureLog(ligne.created_at) && <time>{dateHeureLog(ligne.created_at)}</time>}
              {ligne.text && <pre>{ligne.text}</pre>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function HistoriqueDeploiementsVercel({
  projet,
  compteId,
  onClose,
  afficherEntete = true,
}: {
  projet: ProjetVercel;
  compteId?: string;
  onClose: () => void;
  afficherEntete?: boolean;
}) {
  const [deploiements, setDeploiements] = useState<DeploiementVercel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deploiementLogs, setDeploiementLogs] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ project_id: projet.id });
    if (compteId) params.set("compte_id", compteId);
    void fetch(`/api/admin/development/providers/deployments?${params}`, {
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(messageErreur(payload, "Les déploiements Vercel sont indisponibles."));
      }
      if (!payload || typeof payload !== "object" || !("deployments" in payload) || !Array.isArray(payload.deployments)) {
        throw new Error("La réponse des déploiements Vercel est invalide.");
      }
      setDeploiements(payload.deployments as DeploiementVercel[]);
    }).catch((caught: unknown) => {
      if (controller.signal.aborted) return;
      setError(caught instanceof Error ? caught.message : "Les déploiements Vercel sont indisponibles.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [compteId, projet.id]);

  return (
    <div className={styles.historique} aria-label={`Déploiements Vercel de ${projet.name}`}>
      {afficherEntete && (
        <div className={styles.historiqueEntete}>
          <div>
            <strong>Déploiements · {projet.name}</strong>
            <p className="muted">Les 20 déploiements les plus récents accessibles.</p>
          </div>
          <button type="button" className="ui-bouton-fantome" onClick={onClose}>Fermer</button>
        </div>
      )}
      {loading && (
        <ChargementConsole
          variante="ligne"
          titre="Lecture des déploiements"
          description="Lecture des déploiements Vercel du projet…"
        />
      )}
      {error && <p className="notice warning" role="alert">{error}</p>}
      {!loading && !error && deploiements.length === 0 && (
        <p className="muted">Aucun déploiement accessible pour ce projet.</p>
      )}
      {!loading && !error && deploiements.length > 0 && (
        <ul className={styles.listeDeploiements}>
          {deploiements.map((deploiement) => (
            <li key={deploiement.id}>
              <div>
                <strong>{deploiement.name}</strong>
                <span>{libelleCible(deploiement.target)} · {statutLisible(deploiement.state)}</span>
                {deploiement.branch && <span>Branche : {deploiement.branch}</span>}
                {deploiement.commit && <code>{deploiement.commit}</code>}
                {deploiement.url && <span>URL de prévisualisation : {deploiement.url.replace(/^https?:\/\//, "")}</span>}
              </div>
              <div className={styles.actions}>
                <time>{datePoussee(deploiement.created_at)}</time>
                <button
                  type="button"
                  className="ui-bouton-fantome"
                  aria-haspopup="dialog"
                  onClick={() => setDeploiementLogs(deploiement.id)}>
                  Voir les logs
                </button>
              </div>
              {deploiementLogs === deploiement.id && (
                <Drawer
                  open
                  title={`Logs · ${projet.name}`}
                  description={`Déploiement ${deploiement.id} · ${statutLisible(deploiement.state)}`}
                  onClose={() => setDeploiementLogs(null)}>
                  <JournauxDeploiementVercel projet={projet} deploiement={deploiement} compteId={compteId} />
                </Drawer>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function InventaireFournisseurs({
  afficherGithub = true,
  afficherVercel = true,
}: {
  afficherGithub?: boolean;
  afficherVercel?: boolean;
}) {
  const [github, setGithub] = useState<EtatInventaire<DepotGitHub, number>>({
    allowed: true,
    configured: false,
    items: [],
    next: null,
    error: null,
    loading: true,
  });
  const [vercel, setVercel] = useState<EtatInventaire<ProjetVercel, string>>({
    allowed: true,
    configured: false,
    items: [],
    next: null,
    error: null,
    loading: true,
  });
  const [recherche, setRecherche] = useState("");
  const [revision, setRevision] = useState(0);
  const [projetHistorique, setProjetHistorique] = useState<ProjetVercel | null>(null);
  const [depotOuvert, setDepotOuvert] = useState<string | null>(null);

  const chargerGithub = useCallback(async (page: number, ajouter: boolean, signal?: AbortSignal) => {
    setGithub((etat) => ({ ...etat, loading: true, error: null }));
    try {
      const params = new URLSearchParams({ provider: "github", github_page: String(page) });
      const resultat = await demanderInventaire(params, signal);
      setGithub((etat) => ({
        allowed: resultat.github.allowed,
        configured: resultat.github.configured,
        items: ajouter
          ? [...etat.items, ...resultat.github.items.filter((repo) => !etat.items.some((existant) => existant.id === repo.id))]
          : resultat.github.items,
        next: resultat.github.next_page,
        error: resultat.github.error,
        loading: false,
      }));
    } catch (error) {
      if (signal?.aborted) return;
      setGithub((etat) => ({
        ...etat,
        loading: false,
        error: error instanceof Error ? error.message : "GitHub est indisponible.",
      }));
    }
  }, []);

  const chargerVercel = useCallback(async (from: string | undefined, ajouter: boolean, signal?: AbortSignal) => {
    setVercel((etat) => ({ ...etat, loading: true, error: null }));
    try {
      const params = new URLSearchParams();
      params.set("provider", "vercel");
      if (from) params.set("vercel_from", from);
      const resultat = await demanderInventaire(params, signal);
      setVercel((etat) => ({
        allowed: resultat.vercel.allowed,
        configured: resultat.vercel.configured,
        items: ajouter
          ? [...etat.items, ...resultat.vercel.items.filter((projet) => !etat.items.some((existant) => existant.id === projet.id))]
          : resultat.vercel.items,
        next: resultat.vercel.next,
        error: resultat.vercel.error,
        loading: false,
      }));
    } catch (error) {
      if (signal?.aborted) return;
      setVercel((etat) => ({
        ...etat,
        loading: false,
        error: error instanceof Error ? error.message : "Vercel est indisponible.",
      }));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (afficherGithub) void chargerGithub(1, false, controller.signal);
    if (afficherVercel) void chargerVercel(undefined, false, controller.signal);
    return () => controller.abort();
  }, [afficherGithub, afficherVercel, chargerGithub, chargerVercel, revision]);

  const terme = recherche.trim().toLocaleLowerCase("fr");
  const depotsFiltres = useMemo(
    () => github.items.filter((repo) => `${repo.full_name} ${repo.default_branch ?? ""}`.toLocaleLowerCase("fr").includes(terme)),
    [github.items, terme],
  );
  const projetsFiltres = useMemo(
    () => vercel.items.filter((projet) => `${projet.name} ${projet.github_repository ?? ""} ${projet.framework ?? ""}`.toLocaleLowerCase("fr").includes(terme)),
    [vercel.items, terme],
  );

  return (
    <section className={styles.inventaire} aria-label="Inventaire complet des fournisseurs">
      {(afficherGithub || afficherVercel) && (
        <div className={styles.commandes}>
          <label htmlFor="recherche-depots-fournisseurs">Filtrer les ressources chargées</label>
          <input
            id="recherche-depots-fournisseurs"
            type="search"
            maxLength={128}
            autoComplete="off"
            value={recherche}
            onChange={(event) => setRecherche(event.target.value)}
            placeholder="Nom du dépôt, branche ou projet…"
          />
        </div>
      )}
      {afficherGithub && (
      <PanneauConsole
        titre="Inventaire GitHub"
        description="Uniquement les dépôts GitHub associés aux sites enregistrés dans le Centre de contrôle."
        actions={
          <div className={styles.actions}>
            <span className="muted">{compter(github.items.length, "chargé", "chargés")}</span>
            <button type="button" className="ui-bouton-fantome" onClick={() => setRevision((value) => value + 1)}>
              Actualiser
            </button>
          </div>
        }>
        {github.error && <p className="notice warning" role="status">{github.error}</p>}
        {github.loading && (
          <ChargementConsole
            variante="ligne"
            titre="Lecture des dépôts liés aux sites"
            description="Lecture des dépôts GitHub associés aux sites…"
          />
        )}
        {!github.loading && !github.error && depotsFiltres.length === 0 && (
          <p className="muted">
            {recherche
              ? "Aucun dépôt chargé ne correspond."
              : github.next
                ? "Aucun dépôt lié dans les dépôts chargés. Chargez la page suivante pour continuer."
                : "Aucun dépôt lié à un site client."}
          </p>
        )}
        {depotsFiltres.length > 0 && (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Dépôts GitHub accessibles à la plateforme</caption>
              <thead>
                <tr>
                  <th scope="col">Dépôt</th>
                  <th scope="col">Accès</th>
                  <th scope="col">Branche par défaut</th>
                  <th scope="col">Dernière activité</th>
                  <th scope="col">Centre de contrôle</th>
                </tr>
              </thead>
              <tbody>
                {depotsFiltres.map((repo) => (
                  <tr key={repo.id}>
                    <td className={styles.originePlateforme}>
                      <strong>{repo.full_name}</strong>
                      <Badge ton="bleu">Plateforme MGS</Badge>
                      {repo.archived && <small>Archive</small>}
                    </td>
                    <td>{repo.private ? "Privé" : "Public"}</td>
                    <td>{repo.default_branch ?? "—"}</td>
                    <td>{datePoussee(repo.pushed_at)}</td>
                    <td>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className="ui-bouton-fantome"
                          aria-expanded={depotOuvert === repo.full_name}
                          onClick={() => setDepotOuvert((actuel) => actuel === repo.full_name ? null : repo.full_name)}>
                          Explorer le dépôt
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {depotOuvert && (
          <Drawer
            open
            title={`Dépôt GitHub · ${depotOuvert}`}
            description="Pull requests, issues, branches et commits."
            onClose={() => setDepotOuvert(null)}>
          <ExplorateurDepotGitHub
            key={depotOuvert}
            repository={depotOuvert}
            onClose={() => setDepotOuvert(null)}
            afficherEntete={false}
          />
          </Drawer>
        )}
        {github.next && (
          <Bouton
            variante="secondary"
            chargement={github.loading}
            onClick={() => void chargerGithub(github.next!, true)}>
            {github.loading ? "Chargement…" : "Charger plus de dépôts"}
          </Bouton>
        )}
      </PanneauConsole>
      )}

      {afficherVercel && (
      <PanneauConsole
        titre="Projets Vercel"
        description="Projets accessibles dans l’équipe configurée et leurs déploiements consultables dans le Centre de contrôle."
        actions={
          <div className={styles.actions}>
            <span className="muted">{compter(vercel.items.length, "chargé", "chargés")}</span>
            <button type="button" className="ui-bouton-fantome" onClick={() => setRevision((value) => value + 1)}>
              Actualiser
            </button>
          </div>
        }>
        {vercel.error && <p className="notice warning" role="status">{vercel.error}</p>}
        {vercel.loading && (
          <ChargementConsole
            variante="ligne"
            titre="Lecture des projets accessibles"
            description="Lecture des projets Vercel de l’équipe…"
          />
        )}
        {!vercel.loading && !vercel.error && projetsFiltres.length === 0 && (
          <p className="muted">{recherche ? "Aucun projet chargé ne correspond." : "Aucun projet accessible."}</p>
        )}
        {projetsFiltres.length > 0 && (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Projets Vercel accessibles à la plateforme</caption>
              <thead>
                <tr>
                  <th scope="col">Projet</th>
                  <th scope="col">Framework</th>
                  <th scope="col">Dépôt lié</th>
                  <th scope="col">Dernière mise à jour</th>
                  <th scope="col">Actions Vercel</th>
                </tr>
              </thead>
              <tbody>
                {projetsFiltres.map((projet) => (
                  <tr key={projet.id}>
                    <td className={styles.originePlateforme}>
                      <strong>{projet.name}</strong>
                      <Badge ton="bleu">Plateforme MGS</Badge>
                    </td>
                    <td>{projet.framework ?? "Non renseigné"}</td>
                    <td>{projet.github_repository ?? "—"}</td>
                    <td>{datePoussee(projet.updated_at)}</td>
                    <td>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className="ui-bouton-fantome"
                          aria-label={`Voir les déploiements de ${projet.name}`}
                          onClick={() => setProjetHistorique(projet)}>
                          Déploiements
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {vercel.next && (
          <Bouton
            variante="secondary"
            chargement={vercel.loading}
            onClick={() => void chargerVercel(vercel.next!, true)}>
            {vercel.loading ? "Chargement…" : "Charger plus de projets"}
          </Bouton>
        )}
        {projetHistorique && (
          <Drawer
            open
            title={`Déploiements · ${projetHistorique.name}`}
            description="Historique et journaux des déploiements de ce projet."
            onClose={() => setProjetHistorique(null)}>
          <HistoriqueDeploiementsVercel
            key={projetHistorique.id}
            projet={projetHistorique}
            onClose={() => setProjetHistorique(null)}
            afficherEntete={false}
          />
          </Drawer>
        )}
      </PanneauConsole>
      )}
      <p className={styles.note}>
        Dépôts, pull requests, issues, branches, commits et journaux de déploiement se consultent ici. Les jetons et secrets restent côté serveur.
      </p>
    </section>
  );
}
