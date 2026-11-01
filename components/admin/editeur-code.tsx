"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { html } from "@codemirror/lang-html";
import { oneDark } from "@codemirror/theme-one-dark";
import type { Extension } from "@codemirror/state";

import { urlHttpExterne } from "@/lib/http-url";

import styles from "./editeur-code.module.css";
import { fetchAvecReauthentification } from "./reauthentification";

/**
 * Editeur de source integre a la fiche d'un site.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CET ECRAN MONTRE, ET CE QU'IL CACHE
 * ---------------------------------------------------------------------------
 * Le depot d'un site client est prive et vit sur GitHub. Cet ecran en donne une
 * vue de travail : parcourir les fichiers, ouvrir un fichier texte, le modifier
 * et pousser un commit sur une branche de developpement dediee. Il ne remplace
 * pas un environnement local — il n'y a ni terminal, ni execution de code, ni
 * fusion automatique. C'est volontaire : la console ne doit pas pouvoir casser
 * la production d'un client en un clic.
 *
 * La branche principale reste lisible mais jamais modifiable ici. La pull
 * request est le seul passage vers la production, et elle est ouverte, pas
 * fusionnee.
 *
 * Les fichiers sensibles (`.env`, cles, credentials) ne remontent jamais du
 * serveur : la route les refuse avant de repondre. Le bandeau de secret n'est
 * donc pas une politesse, c'est la trace d'un masquage cote serveur.
 */

type Entree = { name: string; path: string; type: "file" | "dir"; size: number | null };

type ContenuDepot =
  | {
      kind: "directory";
      path: string;
      branch: string;
      default_branch: string;
      entries: Entree[];
      truncated: boolean;
    }
  | {
      kind: "file";
      path: string;
      branch: string;
      default_branch: string;
      content: string;
      secrets_masked: number;
      sha: string | null;
      read_only: boolean;
    };

type Integrations = {
  github: {
    repository: {
      name: string;
      default_branch: string | null;
      branches: { name: string }[];
      pull_requests: { number: number; title: string; url: string; draft: boolean }[];
    } | null;
    error: string | null;
  };
  vercel: {
    deployments: { id: string; url: string; status: string; branch: string | null }[];
    error: string | null;
  };
};

type ReponseErreur = { error?: string };

/**
 * Racine du projet Vercel d'un site client.
 *
 * Les depots sont generes depuis `mgs-agency-connector`, mais le projet Vercel
 * deploie `templates/next-generic` (voir `rootDirectory` dans la route de
 * deploiement). Ouvrir la racine du depot montrerait du code qui n'est jamais
 * servi : l'editeur ouvre donc directement le dossier deploye, et retombe sur
 * la racine si un depot plus ancien ne le contient pas.
 */
const RACINE_DEPLOYEE = "templates/next-generic";

const LANGAGES: Record<string, () => Extension> = {
  js: () => javascript(),
  jsx: () => javascript({ jsx: true }),
  mjs: () => javascript(),
  cjs: () => javascript(),
  ts: () => javascript({ typescript: true }),
  tsx: () => javascript({ typescript: true, jsx: true }),
  css: () => css(),
  json: () => json(),
  md: () => markdown(),
  mdx: () => markdown(),
  html: () => html(),
};

function extensionDe(path: string): Extension | null {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return LANGAGES[extension]?.() ?? null;
}

function parentDe(path: string): string {
  const morceaux = path.split("/");
  morceaux.pop();
  return morceaux.join("/");
}

function nomCourt(path: string): string {
  return path.split("/").pop() ?? path;
}

async function lireJson<T>(response: Response): Promise<T | ReponseErreur> {
  return await response.json().catch(() => ({})) as T | ReponseErreur;
}

function messageErreur(payload: unknown, defaut: string): string {
  return payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
    ? payload.error
    : defaut;
}

export function EditeurCode({
  site,
  canEdit,
  onClose,
}: {
  site: { id: string; name: string };
  canEdit: boolean;
  onClose: () => void;
}) {
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const [branche, setBranche] = useState<string | null>(null);
  const [chemin, setChemin] = useState(RACINE_DEPLOYEE);
  const [contenu, setContenu] = useState<ContenuDepot | null>(null);
  const [nouveau, setNouveau] = useState<string | null>(null);
  const [brouillon, setBrouillon] = useState("");
  const [messageCommit, setMessageCommit] = useState("");
  const [chargement, setChargement] = useState(false);
  const [enregistrement, setEnregistrement] = useState(false);
  const [creationBranche, setCreationBranche] = useState(false);
  const [creationPr, setCreationPr] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [sombre] = useState(() =>
    typeof document === "undefined" ? true : document.documentElement.dataset.theme !== "light",
  );
  const [version, setVersion] = useState(0);
  // Vrai quand le depot n'a pas le dossier deploye et que l'editeur est revenu
  // a sa racine. L'entete l'affiche pour ne pas laisser croire a un dossier
  // `templates/next-generic` qui n'existe pas.
  const [repliRacine, setRepliRacine] = useState(false);
  const boite = useRef<HTMLDivElement>(null);

  /**
   * Fichier affiche dans l'editeur : soit le fichier charge depuis GitHub, soit
   * un fichier neuf qui n'existe pas encore et dont le SHA vaut null.
   */
  const fichierOuvert = useMemo(() => {
    if (nouveau) {
      return { path: nouveau, content: "", sha: null as string | null, branch: branche ?? "" };
    }
    return contenu?.kind === "file"
      ? { path: contenu.path, content: contenu.content, sha: contenu.sha, branch: contenu.branch }
      : null;
  }, [branche, contenu, nouveau]);

  const modifie = Boolean(
    fichierOuvert && (nouveau ? true : brouillon !== fichierOuvert.content),
  );
  const modifieRef = useRef(modifie);

  useEffect(() => {
    modifieRef.current = modifie;
  }, [modifie]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    boite.current?.focus();
    function surTouche(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (modifieRef.current && !window.confirm("Fermer l’éditeur et perdre les modifications non enregistrées ?")) return;
        onClose();
      }
    }
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("keydown", surTouche);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const chargerIntegrations = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(
      `/api/admin/sites/integrations?site_id=${encodeURIComponent(site.id)}`,
      { cache: "no-store", credentials: "same-origin", signal },
    );
    const payload = await lireJson<Integrations>(response);
    if (!response.ok) {
      throw new Error(messageErreur(payload, "Les intégrations du site sont indisponibles."));
    }
    return payload as Integrations;
  }, [site.id]);

  useEffect(() => {
    const controleur = new AbortController();
    void (async () => {
      setChargement(true);
      setErreur(null);
      try {
        const donnees = await chargerIntegrations(controleur.signal);
        if (controleur.signal.aborted) return;
        setIntegrations(donnees);
        const defaut = donnees.github.repository?.default_branch ?? null;
        const developpement = (donnees.github.repository?.branches ?? [])
          .map((item) => item.name)
          .filter((nom) => nom.startsWith(`mgs/development/${site.id}/`));
        setBranche(developpement[0] ?? defaut);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "Les intégrations du site sont indisponibles.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    })();
    return () => controleur.abort();
  }, [chargerIntegrations, site.id]);

  useEffect(() => {
    if (!branche) return;
    const controleur = new AbortController();
    void (async () => {
      setChargement(true);
      setErreur(null);
      try {
        const url = new URL(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, window.location.origin);
        url.searchParams.set("branch", branche);
        if (chemin) url.searchParams.set("path", chemin);
        const response = await fetch(url, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controleur.signal,
        });
        const payload = await lireJson<ContenuDepot>(response);
        if (!response.ok) throw new Error(messageErreur(payload, "Ce chemin du dépôt est indisponible."));
        if (controleur.signal.aborted) return;
        const donnees = payload as ContenuDepot;
        setContenu(donnees);
        if (donnees.kind === "file") {
          setBrouillon(donnees.content);
          setMessageCommit(`MGS · mise à jour de ${nomCourt(donnees.path)}`);
        } else {
          setBrouillon("");
          setMessageCommit("");
        }
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        if (chemin === RACINE_DEPLOYEE && !repliRacine) {
          // Un depot sans `templates/next-generic` : on revient a la racine.
          setRepliRacine(true);
          setChemin("");
          return;
        }
        setErreur(cause instanceof Error ? cause.message : "Ce chemin du dépôt est indisponible.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    })();
    return () => controleur.abort();
  }, [branche, chemin, repliRacine, site.id, version]);

  const branches = useMemo(() => {
    const defaut = integrations?.github.repository?.default_branch ?? null;
    const developpement = (integrations?.github.repository?.branches ?? [])
      .map((item) => item.name)
      .filter((nom) => nom.startsWith(`mgs/development/${site.id}/`));
    return [
      ...(defaut ? [{ nom: defaut, lectureSeule: true }] : []),
      ...developpement.map((nom) => ({ nom, lectureSeule: false })),
    ];
  }, [integrations, site.id]);

  const surBranchePrincipale = Boolean(
    branche && branche === integrations?.github.repository?.default_branch,
  );
  const peutModifier = canEdit && Boolean(branche) && !surBranchePrincipale;
  const apercu = useMemo(() => {
    if (!branche) return null;
    const deploiement = (integrations?.vercel.deployments ?? [])
      .find((item) => item.branch === branche);
    return urlHttpExterne(deploiement?.url ?? null);
  }, [branche, integrations]);
  const depot = useMemo(() => {
    const nom = integrations?.github.repository?.name;
    return nom ? urlHttpExterne(`https://github.com/${nom}`) : null;
  }, [integrations]);

  function changerDeChemin(cible: string) {
    if (modifie && !window.confirm("Les modifications non enregistrées seront perdues. Continuer ?")) return;
    setNouveau(null);
    setSucces(null);
    setChemin(cible);
  }

  function changerDeBranche(nouvelle: string) {
    if (nouvelle === branche) return;
    if (modifie && !window.confirm("Les modifications non enregistrées seront perdues. Continuer ?")) return;
    setNouveau(null);
    setRepliRacine(false);
    setChemin(RACINE_DEPLOYEE);
    setContenu(null);
    setSucces(null);
    setBranche(nouvelle);
  }

  /**
   * Prepare un fichier qui n'existe pas encore. Le commit reel se fait par le
   * meme bouton que pour un fichier existant : la route recoit `sha: null` et
   * refuse si le fichier est apparu entre-temps.
   */
  function creerFichier() {
    if (!peutModifier) return;
    const prefixe = chemin ? `${chemin}/` : "";
    const saisie = window.prompt(
      "Chemin du nouveau fichier, relatif à la racine du dépôt",
      `${prefixe}nouveau-fichier.tsx`,
    );
    if (saisie === null) return;
    const cible = saisie.trim().replace(/^\/+/, "");
    const segments = cible.split("/");
    if (
      !cible ||
      cible.length > 1_500 ||
      segments.some((segment) => !segment || segment === "." || segment === "..") ||
      !/^[\w./@-]+$/.test(cible)
    ) {
      setErreur("Ce chemin de fichier n’est pas valide.");
      return;
    }
    if (modifie && !window.confirm("Les modifications non enregistrées seront perdues. Continuer ?")) return;
    setErreur(null);
    setSucces(null);
    setNouveau(cible);
    setBrouillon("");
    setMessageCommit(`MGS · création de ${nomCourt(cible)}`);
  }

  async function creerBranche() {
    if (!canEdit || creationBranche) return;
    setCreationBranche(true);
    setErreur(null);
    setSucces(null);
    try {
      const response = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_branch" }),
      });
      const payload = await lireJson<{ branch?: string }>(response);
      if (!response.ok || !payload || !("branch" in payload) || typeof payload.branch !== "string") {
        throw new Error(messageErreur(payload, "La branche de développement n’a pas pu être créée."));
      }
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
      setNouveau(null);
      setRepliRacine(false);
      setChemin(RACINE_DEPLOYEE);
      setContenu(null);
      setBranche(payload.branch);
      setSucces(`Branche ${payload.branch} créée. Les modifications partiront ici, jamais sur la production.`);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La branche de développement n’a pas pu être créée.");
    } finally {
      setCreationBranche(false);
    }
  }

  async function enregistrer() {
    if (!fichierOuvert || !branche || enregistrement) return;
    if (!messageCommit.trim()) {
      setErreur("Le message de commit est obligatoire.");
      return;
    }
    setEnregistrement(true);
    setErreur(null);
    setSucces(null);
    try {
      const creation = nouveau;
      const response = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: fichierOuvert.path,
          branch: branche,
          content: brouillon,
          sha: fichierOuvert.sha,
          message: messageCommit.trim(),
        }),
      });
      const payload = await lireJson<{ commit_url?: string | null }>(response);
      if (!response.ok) throw new Error(messageErreur(payload, "Le commit de développement n’a pas pu être créé."));
      const lien = payload && "commit_url" in payload && typeof payload.commit_url === "string"
        ? payload.commit_url
        : null;
      setSucces(
        lien
          ? `Commit créé sur ${branche}. Vercel va déployer un aperçu de cette branche.`
          : `Commit créé sur ${branche}.`,
      );
      if (creation) {
        setNouveau(null);
        setChemin(creation);
      }
      setVersion((valeur) => valeur + 1);
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le commit de développement n’a pas pu être créé.");
    } finally {
      setEnregistrement(false);
    }
  }

  async function creerPullRequest() {
    if (!branche || creationPr || surBranchePrincipale) return;
    const titre = window.prompt(
      "Titre de la pull request",
      `MGS · ${site.name} · ${branche.split("/").pop() ?? "développement"}`,
    );
    if (!titre || titre.trim().length < 3) return;
    setCreationPr(true);
    setErreur(null);
    setSucces(null);
    try {
      const response = await fetchAvecReauthentification(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_pull_request",
          branch: branche,
          title: titre.trim(),
          body: "Proposition créée depuis le centre de contrôle MindGraphixSolution. La fusion reste une décision humaine.",
        }),
      });
      const payload = await lireJson<{ url?: string; number?: number }>(response);
      if (!response.ok) throw new Error(messageErreur(payload, "La pull request n’a pas pu être créée."));
      setSucces(
        payload && "url" in payload && typeof payload.url === "string"
          ? `Pull request ouverte : ${payload.url}`
          : "Pull request ouverte. La fusion reste manuelle.",
      );
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La pull request n’a pas pu être créée.");
    } finally {
      setCreationPr(false);
    }
  }

  const extensions = useMemo(() => {
    if (!fichierOuvert) return [];
    const extension = extensionDe(fichierOuvert.path);
    return extension ? [extension] : [];
  }, [fichierOuvert]);

  const filAriane = chemin ? chemin.split("/") : [];

  return (
    <div className={styles.voile} role="dialog" aria-modal="true" aria-labelledby="editeur-code-titre">
      <div className={styles.boite} ref={boite} tabIndex={-1}>
        <header className={styles.entete}>
          <div className={styles.titre}>
            <h2 id="editeur-code-titre">Développement · {site.name}</h2>
            <p>
              {branche ?? "Aucune branche"}
              {surBranchePrincipale ? " · lecture seule, branche principale" : ""}
              {repliRacine
                ? " · racine du dépôt (dossier déployé absent)"
                : ` · dossier déployé : ${RACINE_DEPLOYEE}`}
            </p>
          </div>
          <div className={styles.actionsEntete}>
            {depot && <a href={depot} target="_blank" rel="noreferrer noopener">Dépôt GitHub</a>}
            {apercu && <a href={apercu} target="_blank" rel="noreferrer noopener">Aperçu Vercel</a>}
            <button type="button" className={styles.fermer} onClick={onClose} aria-label="Fermer l’éditeur">
              ✕
            </button>
          </div>
        </header>

        <div className={styles.barre}>
          <label className={styles.champ}>
            <span>Branche</span>
            <select
              value={branche ?? ""}
              onChange={(event) => changerDeBranche(event.target.value)}
              disabled={chargement || branches.length === 0}>
              {branches.length === 0 && <option value="">Aucune branche</option>}
              {branches.map((item) => (
                <option key={item.nom} value={item.nom}>
                  {item.nom}{item.lectureSeule ? " (production)" : ""}
                </option>
              ))}
            </select>
          </label>
          {canEdit && (
            <button type="button" onClick={() => void creerBranche()} disabled={creationBranche}>
              {creationBranche ? "Création…" : "Nouvelle branche"}
            </button>
          )}
          {canEdit && !surBranchePrincipale && branche && (
            <button type="button" onClick={() => void creerPullRequest()} disabled={creationPr}>
              {creationPr ? "Ouverture…" : "Pull request"}
            </button>
          )}
          <span className={styles.info}>
            {surBranchePrincipale
              ? "La branche principale est protégée : créez une branche pour modifier."
              : "Les commits restent sur la branche de développement ; la production n’est jamais modifiée ici."}
          </span>
        </div>

        {(erreur || succes) && (
          <div className={styles.messages}>
            {erreur && <p className="notice warning" role="alert">{erreur}</p>}
            {succes && <p className="notice success">{succes}</p>}
          </div>
        )}

        <div className={styles.corps}>
          <aside className={styles.explorateur} aria-label="Fichiers du dépôt">
            <nav className={styles.fil} aria-label="Chemin du dossier">
              <button type="button" onClick={() => changerDeChemin("")}>racine</button>
              {filAriane.map((segment, index) => (
                <button
                  key={`${segment}-${index}`}
                  type="button"
                  onClick={() => changerDeChemin(filAriane.slice(0, index + 1).join("/"))}>
                  {segment}
                </button>
              ))}
            </nav>
            {chargement && !contenu && <p className={styles.vide}>Chargement…</p>}
            {contenu?.kind === "directory" && (
              <ul className={styles.liste}>
                {chemin && (
                  <li>
                    <button type="button" className={styles.entree} onClick={() => changerDeChemin(parentDe(chemin))}>
                      <span aria-hidden="true">↰</span> ..
                    </button>
                  </li>
                )}
                {contenu.entries.map((entree) => (
                  <li key={entree.path}>
                    <button
                      type="button"
                      className={styles.entree}
                      data-actif={entree.path === chemin ? "true" : undefined}
                      onClick={() => changerDeChemin(entree.path)}>
                      <span aria-hidden="true">{entree.type === "dir" ? "▸" : "·"}</span>
                      {entree.name}
                    </button>
                  </li>
                ))}
                {contenu.entries.length === 0 && <li className={styles.vide}>Dossier vide.</li>}
              </ul>
            )}
            {contenu?.kind === "file" && !nouveau && (
              <p className={styles.vide}>
                Fichier ouvert : <strong>{contenu.path}</strong>
              </p>
            )}
            {nouveau && (
              <p className={styles.vide}>
                Nouveau fichier : <strong>{nouveau}</strong>
              </p>
            )}
            {peutModifier && (
              <button type="button" className={styles.nouveauFichier} onClick={creerFichier}>
                + Nouveau fichier
              </button>
            )}
          </aside>

          <section className={styles.editeur} aria-label="Éditeur de fichier">
            {fichierOuvert ? (
              <>
                <div className={styles.bandeauFichier}>
                  <code>{fichierOuvert.path}</code>
                  <span className={styles.etat}>
                    {nouveau ? "Nouveau fichier" : modifie ? "Modifié" : "À jour"}
                    {contenu?.kind === "file" && contenu.secrets_masked > 0
                      ? ` · ${contenu.secrets_masked} secret(s) masqué(s)`
                      : ""}
                  </span>
                </div>
                <div className={styles.zoneEditeur}>
                  <CodeMirror
                    value={brouillon}
                    height="100%"
                    theme={sombre ? oneDark : "light"}
                    extensions={extensions}
                    editable={peutModifier}
                    onChange={setBrouillon}
                    basicSetup={{
                      lineNumbers: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      autocompletion: true,
                    }}
                  />
                </div>
                <div className={styles.piedEditeur}>
                  <label className={styles.champMessage}>
                    <span>Message de commit</span>
                    <input
                      type="text"
                      value={messageCommit}
                      onChange={(event) => setMessageCommit(event.target.value)}
                      maxLength={120}
                      disabled={!peutModifier || enregistrement}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void enregistrer()}
                    disabled={!peutModifier || !modifie || enregistrement}>
                    {enregistrement ? "Enregistrement…" : "Enregistrer sur la branche"}
                  </button>
                </div>
              </>
            ) : (
              <p className={styles.vide}>
                {contenu?.kind === "directory"
                  ? "Choisissez un fichier dans l’explorateur pour l’ouvrir."
                  : "Aucun fichier ouvert."}
              </p>
            )}
          </section>
        </div>

        <footer className={styles.pied}>
          <span>
            {integrations?.github.error ?? integrations?.vercel.error ?? ""}
          </span>
          <span>
            {integrations?.github.repository?.pull_requests.length
              ? `${integrations.github.repository.pull_requests.length} pull request(s) ouverte(s)`
              : "Aucune pull request ouverte"}
          </span>
        </footer>
      </div>
    </div>
  );
}
