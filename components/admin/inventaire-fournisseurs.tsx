"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { PanneauConsole } from "./console-ui";
import styles from "./inventaire-fournisseurs.module.css";

type DepotGitHub = {
  id: number;
  name: string;
  full_name: string;
  url: string;
  private: boolean;
  archived: boolean;
  default_branch: string | null;
  pushed_at: string | null;
};

type ProjetVercel = {
  id: string;
  name: string;
  url: string;
  framework: string | null;
  updated_at: string | null;
  github_repository: string | null;
};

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
    void chargerGithub(1, false, controller.signal);
    void chargerVercel(undefined, false, controller.signal);
    return () => controller.abort();
  }, [chargerGithub, chargerVercel, revision]);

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
        description="Tous les dépôts accessibles au jeton GitHub configuré, y compris ceux qui ne sont pas encore associés à un site client."
        actions={
          <div className={styles.actions}>
            <span className="muted">{github.items.length} chargé(s)</span>
            <button type="button" className="ui-bouton-fantome" onClick={() => setRevision((value) => value + 1)}>
              Actualiser
            </button>
          </div>
        }>
        {github.error && <p className="notice warning" role="status">{github.error}</p>}
        {github.loading && <p className="notice" role="status">Lecture des dépôts accessibles…</p>}
        {!github.loading && !github.error && depotsFiltres.length === 0 && (
          <p className="muted">{recherche ? "Aucun dépôt chargé ne correspond." : "Aucun dépôt accessible."}</p>
        )}
        {depotsFiltres.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Dépôt</th>
                  <th>Accès</th>
                  <th>Branche par défaut</th>
                  <th>Dernière activité</th>
                  <th>Actions GitHub</th>
                </tr>
              </thead>
              <tbody>
                {depotsFiltres.map((repo) => (
                  <tr key={repo.id}>
                    <td>
                      <strong>{repo.full_name}</strong>
                      {repo.archived && <small>Archive</small>}
                    </td>
                    <td>{repo.private ? "Privé" : "Public"}</td>
                    <td>{repo.default_branch ?? "—"}</td>
                    <td>{datePoussee(repo.pushed_at)}</td>
                    <td>
                      <div className={styles.actions}>
                        <a href={repo.url} target="_blank" rel="noreferrer">Dépôt</a>
                        <a href={`${repo.url}/branches`} target="_blank" rel="noreferrer">Branches</a>
                        <a href={`${repo.url}/pulls`} target="_blank" rel="noreferrer">Pull requests</a>
                        <a href={`${repo.url}/issues`} target="_blank" rel="noreferrer">Issues</a>
                        <a href={`${repo.url}/settings`} target="_blank" rel="noreferrer">Paramètres</a>
                        {repo.default_branch && (
                          <a href={`${repo.url}/tree/${encodeURIComponent(repo.default_branch)}`} target="_blank" rel="noreferrer">
                            Code
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {github.next && (
          <button
            type="button"
            className="button-secondary"
            disabled={github.loading}
            onClick={() => void chargerGithub(github.next!, true)}>
            {github.loading ? "Chargement…" : "Charger plus de dépôts"}
          </button>
        )}
      </PanneauConsole>
      )}

      {afficherVercel && (
      <PanneauConsole
        titre="Projets Vercel"
        description="Projets accessibles dans l’équipe configurée, avec un accès direct à leur tableau de bord et à leurs paramètres."
        actions={
          <div className={styles.actions}>
            <span className="muted">{vercel.items.length} chargé(s)</span>
            <button type="button" className="ui-bouton-fantome" onClick={() => setRevision((value) => value + 1)}>
              Actualiser
            </button>
          </div>
        }>
        {vercel.error && <p className="notice warning" role="status">{vercel.error}</p>}
        {vercel.loading && <p className="notice" role="status">Lecture des projets accessibles…</p>}
        {!vercel.loading && !vercel.error && projetsFiltres.length === 0 && (
          <p className="muted">{recherche ? "Aucun projet chargé ne correspond." : "Aucun projet accessible."}</p>
        )}
        {projetsFiltres.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Projet</th>
                  <th>Framework</th>
                  <th>Dépôt lié</th>
                  <th>Dernière mise à jour</th>
                  <th>Actions Vercel</th>
                </tr>
              </thead>
              <tbody>
                {projetsFiltres.map((projet) => (
                  <tr key={projet.id}>
                    <td><strong>{projet.name}</strong></td>
                    <td>{projet.framework ?? "Non renseigné"}</td>
                    <td>{projet.github_repository ?? "—"}</td>
                    <td>{datePoussee(projet.updated_at)}</td>
                    <td>
                      <div className={styles.actions}>
                        <a href={projet.url} target="_blank" rel="noreferrer">Projet</a>
                        <a href={`${projet.url}/settings`} target="_blank" rel="noreferrer">Paramètres</a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {vercel.next && (
          <button
            type="button"
            className="button-secondary"
            disabled={vercel.loading}
            onClick={() => void chargerVercel(vercel.next!, true)}>
            {vercel.loading ? "Chargement…" : "Charger plus de projets"}
          </button>
        )}
      </PanneauConsole>
      )}
      <p className={styles.note}>
        Les boutons ouvrent les consoles officielles : toutes les modifications avancées restent soumises aux droits GitHub/Vercel du compte connecté. MGS ne lit ni n’affiche les valeurs des secrets.
      </p>
    </section>
  );
}
