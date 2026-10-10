/**
 * Onglet « Clients & sites ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * C'etait le plus long des sept panneaux : la barre de filtres, le tableau des
 * boutiques, la pagination et la liste des espaces qui les portent — donc deux
 * jeux de filtres et deux paginations dans un seul composant de neuf onglets.
 * Une colonne aussi longue, qui ne detient aucun etat propre et ne s'ecrit
 * nulle part ailleurs, rend le reste de l'ecran difficile a relire.
 *
 * Le panneau ne fait qu'assembler : la recherche, le tri et les bornes viennent
 * du parent, il ne connait pas l'API. Les deux seules ecritures qu'il declenche
 * passent donc par lui aussi — le renouvellement des cles et la creation d'un
 * projet. C'etait la seule exception, et elle coutait cher : un `fetch` dans le
 * panneau ignorait l'expiration de session et la relecture des sections, donc
 * une session morte y affichait un echec la ou elle aurait du proposer de se
 * reconnecter.
 *
 * Le provisionnement, lui, n'est pas dans ce fichier : c'est un panneau frere,
 * monte par l'ecran. Il etait ici, entre le tableau et sa propre pagination.
 */

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChampRecherche, EtatVide, Pagination, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";

import styles from "../admin-dashboard.module.css";
import { displayDate, etatSiteBadge } from "./affichage";
import {
  bornerRecherche,
  ETATS_SITE,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type FiltresSites,
  type Page,
  type Site,
  type Tenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { ListeEspaces } from "./liste-espaces";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

/** Une paire cle/secret fraiche, et le site auquel elle appartient. */
export type IdentifiantsRenouveles = { nom: string; key: string; secret: string };

/** Ce que la route de deploiement rend une fois le projet cree. */
export type ProjetCree = {
  github_repository: string;
  vercel_project: string;
  website_url: string;
};

type EtatIntegrations = {
  site: { id: string; name: string; url: string | null; deployment_status: string | null };
  github: {
    configured: boolean;
    repository: null | {
      name: string;
      url: string;
      default_branch: string | null;
      branches: { name: string; commit: string | null }[];
      commits: { sha: string; message: string; url: string; committed_at: string | null }[];
      pull_requests: { number: number; title: string; url: string; draft: boolean }[];
    };
    error: string | null;
  };
  vercel: {
    configured: boolean;
    project_id: string | null;
    deployments: {
      id: string;
      url: string;
      status: string;
      target: string | null;
      created_at: number | null;
      commit: string | null;
      branch: string | null;
    }[];
    error: string | null;
    history: {
      event_id: string;
      event_type: string;
      deployment_id: string;
      status: string;
      target: string | null;
      created_at: string;
    }[];
    history_error: string | null;
  };
  limitations: { source_editing: false; terminal: false; production_deploy: false; message: string };
};

type EntreeDepot = { name: string; path: string; type: "file" | "dir"; size: number | null };
type ReponseDepot =
  | { kind: "directory"; path: string; branch: string; default_branch: string; entries: EntreeDepot[]; truncated: boolean }
  | { kind: "file"; path: string; branch: string; default_branch: string; content: string; secrets_masked: number; sha: string | null; read_only: boolean };

type BrouillonDepot = { branch: string; path: string; base: string; content: string; sha: string | null };
type LogsDeploiement = {
  deployment_id: string;
  logs: { type: string; created_at: number | null; text: string | null }[];
  limit: number;
};
type ResultatTerminal = {
  status: number;
  stdout: string;
  stderr: string;
  timed_out: boolean;
  output_truncated: boolean;
  files_loaded: number;
  network: "disabled";
  secrets_injected: false;
};
type FichierContexteAssistant = {
  path: string;
  content: string;
  sha: string | null;
  siteId: string;
  branch: string;
};
type ChangementAssistant = { path: string; content: string; base: string; sha: string | null };
type PropositionAssistant = { summary: string; changes: ChangementAssistant[]; branch: string };
type ConfigurationAssistant = { key: string; enabled: boolean; provider: string | null; error: boolean };

export type PropsPanneauSites = {
  sites: Site[];
  pagination: Page;
  filtres: FiltresSites;
  onFiltres: (patch: Partial<FiltresSites>) => void;
  espaces: Tenant[];
  paginationEspaces: Page;
  filtresEspaces: FiltresEspaces;
  onFiltresEspaces: (patch: Partial<FiltresEspaces>) => void;
  busy: boolean;
  role: "lecture" | "admin" | "superadmin";
  /** Premiere lecture des sections de cet onglet : le tableau est un squelette. */
  chargement: boolean;
  /** Vue autonome de sélection des sites pour ouvrir l'éditeur. */
  editeurSeulement?: boolean;
  onRenommer: (site: Site, name: string) => Promise<boolean>;
  onAdresse: (site: Site, url: string) => Promise<boolean>;
  onTypeSite: (site: Site, type: Site["site_type"]) => void;
  /** Renouvellement des cles : la paire rendue n'est_plus disponible apres. */
  onRenouvelerCles: (site: Site) => Promise<IdentifiantsRenouveles | null>;
  /** Creation du projet d'un site qui n'en a pas, avec ses identifiants. */
  onCreerProjet: (site: Site) => Promise<{ projet: ProjetCree; identifiants: IdentifiantsRenouveles } | null>;
  onStatutEspace: (espace: Tenant, statut: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
};

/**
 * Les sites, leurs colonnes triables, et les espaces qui les portent.
 *
 * Deux colonnes sont triables : « Boutique » par nom, « Dernier appel » par
 * date de dernier appel. Elles portent des valeurs que la ligne affiche
 * reellement — l'API accepte aussi un tri par date de creation des sites, mais
 * elle ne renvoie pas cette colonne : un en-tete « trie » sur une valeur absente
 * donnerait un ordre qu'aucune ligne ne permet de verifier.
 *
 * Le choix de la colonne et celui du sens sont deux decisions, donc deux etats
 * distincts : le composant de tri les enchaine, et un premier clic sur une
 * colonne donne toujours l'ordre croissant, parce que c'est l'ordre de lecture
 * d'une liste nommee.
 */
export function PanneauSites({
  sites,
  pagination,
  filtres,
  onFiltres,
  espaces,
  paginationEspaces,
  filtresEspaces,
  onFiltresEspaces,
  busy,
  role,
  chargement,
  editeurSeulement = false,
  onRenommer,
  onAdresse,
  onTypeSite,
  onRenouvelerCles,
  onCreerProjet,
  onStatutEspace,
  confirmer,
}: PropsPanneauSites) {
  const [identifiantsRenouveles, setIdentifiantsRenouveles] = useState<IdentifiantsRenouveles | null>(null);
  const [projetCree, setProjetCree] = useState<{ site: Site; projet: ProjetCree } | null>(null);
  const [copie, setCopie] = useState<"renouveles" | "projet" | null>(null);
  const [actionEnCours, setActionEnCours] = useState<string | null>(null);
  const [siteIntegrations, setSiteIntegrations] = useState<Site | null>(null);
  const [integrations, setIntegrations] = useState<EtatIntegrations | null>(null);
  const [chargementIntegrations, setChargementIntegrations] = useState(false);
  const [erreurIntegrations, setErreurIntegrations] = useState<string | null>(null);
  const [modeCode, setModeCode] = useState(false);
  const [vueDeveloppement, setVueDeveloppement] = useState<"code" | "preview">("code");
  const [deploiementPreviewId, setDeploiementPreviewId] = useState("");
  const [logsDeploiement, setLogsDeploiement] = useState<LogsDeploiement | null>(null);
  const [logsPourDeploiement, setLogsPourDeploiement] = useState<string | null>(null);
  const [chargementLogs, setChargementLogs] = useState(false);
  const [erreurLogs, setErreurLogs] = useState<string | null>(null);
  const [commandeTerminal, setCommandeTerminal] = useState<"npm" | "node">("npm");
  const [argumentsTerminal, setArgumentsTerminal] = useState("");
  const [resultatTerminal, setResultatTerminal] = useState<ResultatTerminal | null>(null);
  const [chargementTerminal, setChargementTerminal] = useState(false);
  const [erreurTerminal, setErreurTerminal] = useState<string | null>(null);
  const [cheminCode, setCheminCode] = useState("");
  const [filtreFichiers, setFiltreFichiers] = useState("");
  const [etatDepot, setEtatDepot] = useState<{
    key: string;
    resultat?: ReponseDepot;
    erreur?: string;
  } | null>(null);
  const [brancheDeveloppement, setBrancheDeveloppement] = useState<string | null>(null);
  const [brouillon, setBrouillon] = useState<BrouillonDepot | null>(null);
  const [messageCommit, setMessageCommit] = useState("");
  const [titrePullRequest, setTitrePullRequest] = useState("");
  const [descriptionPullRequest, setDescriptionPullRequest] = useState("");
  const [actionDepot, setActionDepot] = useState(false);
  const [brouillonsConservesVue, setBrouillonsConservesVue] = useState<BrouillonDepot[]>([]);
  const [erreurActionDepot, setErreurActionDepot] = useState<string | null>(null);
  const [commitCree, setCommitCree] = useState<string | null>(null);
  const [pullRequestCree, setPullRequestCree] = useState<{ url: string; existing: boolean } | null>(null);
  const [versionDepot, setVersionDepot] = useState(0);
  const [nouveauFichier, setNouveauFichier] = useState(false);
  const [cheminNouveauFichier, setCheminNouveauFichier] = useState("");
  const [contenuNouveauFichier, setContenuNouveauFichier] = useState("");
  const [configurationAssistant, setConfigurationAssistant] = useState<ConfigurationAssistant | null>(null);
  const [demandeAssistant, setDemandeAssistant] = useState("");
  const [cheminContexteAssistant, setCheminContexteAssistant] = useState("");
  const [fichiersContexteAssistant, setFichiersContexteAssistant] = useState<FichierContexteAssistant[]>([]);
  const [chargementAssistant, setChargementAssistant] = useState(false);
  const [erreurAssistant, setErreurAssistant] = useState<string | null>(null);
  const [propositionAssistant, setPropositionAssistant] = useState<PropositionAssistant | null>(null);
  const [edition, setEdition] = useState<{ site: Site; champ: "nom" | "adresse"; valeur: string } | null>(null);
  const [sauvegardeEdition, setSauvegardeEdition] = useState(false);
  const [erreurEdition, setErreurEdition] = useState<string | null>(null);
  const dialogueEdition = useRef<HTMLDialogElement>(null);
  const dialogueIntegrations = useRef<HTMLDialogElement>(null);
  const controleurLogs = useRef<AbortController | null>(null);
  const brouillonsConserves = useRef(new Map<string, BrouillonDepot>());
  const filtre = filtres.saisie || filtres.etat;
  const cleDepotCourante = `${siteIntegrations?.id ?? ""}:${brancheDeveloppement ?? "default"}:${cheminCode}`;
  const cleAssistant = `${siteIntegrations?.id ?? ""}:${brancheDeveloppement ?? ""}`;
  const configurationAssistantCourante = configurationAssistant?.key === cleAssistant
    ? configurationAssistant
    : null;
  const depot = etatDepot?.key === cleDepotCourante ? etatDepot.resultat ?? null : null;
  const erreurDepot = etatDepot?.key === cleDepotCourante ? etatDepot.erreur ?? null : null;
  const fichiersContexteCourants = fichiersContexteAssistant.filter((file) =>
    file.siteId === siteIntegrations?.id && file.branch === brancheDeveloppement,
  );
  const previewsVercel = integrations?.vercel.deployments.filter(
    (deployment) => deployment.target?.toLowerCase() === "preview",
  ) ?? [];
  const previewSelectionnee = previewsVercel.find((deployment) => deployment.id === deploiementPreviewId)
    ?? previewsVercel[0]
    ?? null;
  const resumeSecuriteDeveloppement = [
    "Séparation claire entre le serveur MGS et les environnements de site",
    "Branche de développement dédiée, sans modification directe de la branche principale",
    "Validation humaine obligatoire avant création de pull request ou déploiement de production",
    "Masquage automatique des secrets et lecture des fichiers en mode sécurisé",
    "Preview Vercel isolée pour tester sans risquer la production",
  ];
  const chargementDepot = modeCode && !depot && !erreurDepot;
  const peutModifierDepot =
    roleAutorisePermission(role, "development.edit") &&
    roleAutorisePermission(role, "github.manage");
  const brouillonActuel = depot?.kind === "file" &&
    brouillon?.branch === depot.branch &&
    brouillon.path === depot.path
    ? brouillon
    : null;
  const brouillonsActifs = [
    ...brouillonsConservesVue.filter((candidate) => candidate.branch === brancheDeveloppement),
    ...(brouillonActuel &&
    brouillonActuel.content !== brouillonActuel.base &&
    brouillonActuel.branch === brancheDeveloppement
      ? [brouillonActuel]
      : []),
  ].filter((candidate) => candidate.content !== candidate.base);
  const changementsAssistantCourants = propositionAssistant && propositionAssistant.branch === depot?.branch
    ? propositionAssistant.changes.filter((change) =>
        change.path === depot?.path && change.base === brouillonActuel?.content,
      )
    : [];
  const changementAssistantApplique = propositionAssistant?.changes.some((change) =>
    change.path === depot?.path && change.content === brouillonActuel?.content,
  ) ?? false;
  const changementsAssistantApplicables = propositionAssistant?.changes.filter((change) =>
    change.content !== change.base,
  ).length ?? 0;
  const brouillonModifie = Boolean(brouillon && brouillon.content !== brouillon.base);
  const nouveauFichierModifie = nouveauFichier &&
    (Boolean(cheminNouveauFichier.trim()) || contenuNouveauFichier.length > 0);
  const modificationsLocales = brouillonModifie ||
    nouveauFichierModifie ||
    brouillonsConservesVue.length > 0;

  function conserverBrouillon(brouillonConserve: BrouillonDepot) {
    if (!siteIntegrations) return;
    const cle = `${siteIntegrations.id}:${brouillonConserve.branch}:${brouillonConserve.path}`;
    const brouillons = new Map(brouillonsConserves.current);
    brouillons.set(cle, brouillonConserve);
    brouillonsConserves.current = brouillons;
    setBrouillonsConservesVue([...brouillons.values()]);
  }

  function retirerBrouillonConserve(cle: string) {
    if (!brouillonsConserves.current.has(cle)) return;
    const brouillons = new Map(brouillonsConserves.current);
    brouillons.delete(cle);
    brouillonsConserves.current = brouillons;
    setBrouillonsConservesVue([...brouillons.values()]);
  }

  function viderBrouillonsConserves() {
    brouillonsConserves.current = new Map();
    setBrouillonsConservesVue([]);
  }

  useEffect(() => {
    const dialogue = dialogueEdition.current;
    if (edition && dialogue && !dialogue.open) dialogue.showModal();
  }, [edition]);

  useEffect(() => {
    const dialogue = dialogueIntegrations.current;
    if (!siteIntegrations || !dialogue) return;
    if (!dialogue.open) dialogue.showModal();
    const controleur = new AbortController();
    setIntegrations(null);
    setErreurIntegrations(null);
    setChargementIntegrations(true);
    void fetch(`/api/admin/sites/integrations?site_id=${encodeURIComponent(siteIntegrations.id)}`, {
      cache: "no-store",
      signal: controleur.signal,
    }).then(async (response) => {
      const resultat = await response.json().catch(() => null) as EtatIntegrations | { error?: string } | null;
      if (!resultat || !("github" in resultat) || !("vercel" in resultat)) {
        throw new Error(resultat && "error" in resultat && typeof resultat.error === "string"
          ? resultat.error
          : "La réponse des intégrations est invalide.");
      }
      setIntegrations(resultat);
      if (!response.ok) setErreurIntegrations("Aucun des fournisseurs n’a pu renvoyer son état. Consultez les détails ci-dessous.");
    }).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreurIntegrations(cause instanceof Error ? cause.message : "L’état des intégrations n’a pas pu être chargé.");
    }).finally(() => {
      if (!controleur.signal.aborted) setChargementIntegrations(false);
    });
    return () => controleur.abort();
  }, [siteIntegrations]);

  useEffect(() => {
    if (!siteIntegrations || !modeCode) return;
    const controleur = new AbortController();
    const query = new URLSearchParams({
      site_id: siteIntegrations.id,
      path: cheminCode,
    });
    if (brancheDeveloppement) query.set("branch", brancheDeveloppement);
    const cleDepot = `${siteIntegrations.id}:${brancheDeveloppement ?? "default"}:${cheminCode}`;
    void fetch(`/api/admin/sites/files?${query}`, { cache: "no-store", signal: controleur.signal })
      .then(async (response) => {
        const resultat = await response.json().catch(() => null) as ReponseDepot | { error?: string } | null;
        if (controleur.signal.aborted) return;
        if (!response.ok || !resultat || !("kind" in resultat)) {
          throw new Error(resultat && "error" in resultat && typeof resultat.error === "string"
            ? resultat.error
            : "Le contenu du dépôt n’a pas pu être chargé.");
        }
        setEtatDepot({ key: cleDepot, resultat });
        if (resultat.kind === "file") {
          const cleBrouillon = `${siteIntegrations.id}:${resultat.branch}:${resultat.path}`;
          const brouillonConserve = brouillonsConserves.current.get(cleBrouillon);
          retirerBrouillonConserve(cleBrouillon);
          setBrouillon(brouillonConserve
            ? { ...brouillonConserve, base: resultat.content }
            : {
                branch: resultat.branch,
                path: resultat.path,
                base: resultat.content,
                content: resultat.content,
                sha: resultat.sha,
              });
        }
      })
      .catch((cause: unknown) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setEtatDepot({
          key: cleDepot,
          erreur: cause instanceof Error ? cause.message : "Le contenu du dépôt n’a pas pu être chargé.",
        });
      });
    return () => controleur.abort();
  }, [siteIntegrations, modeCode, cheminCode, brancheDeveloppement, versionDepot]);

  useEffect(() => {
    if (!siteIntegrations || !modeCode || !brancheDeveloppement) {
      return;
    }
    const key = `${siteIntegrations.id}:${brancheDeveloppement}`;
    const controleur = new AbortController();
    void fetch("/api/admin/sites/code-agent", {
      cache: "no-store",
      signal: controleur.signal,
    }).then(async (response) => {
      const resultat = await response.json().catch(() => null) as {
        enabled?: unknown;
        provider?: unknown;
      } | null;
      if (!response.ok || typeof resultat?.enabled !== "boolean") {
        throw new Error("L’état de l’assistant IA n’a pas pu être vérifié.");
      }
      setConfigurationAssistant({
        key,
        enabled: resultat.enabled,
        provider: typeof resultat.provider === "string" ? resultat.provider : null,
        error: false,
      });
    }).catch((cause: unknown) => {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setConfigurationAssistant({ key, enabled: false, provider: null, error: true });
    });
    return () => controleur.abort();
  }, [siteIntegrations, modeCode, brancheDeveloppement]);

  function fermerEdition() {
    dialogueEdition.current?.close();
    setEdition(null);
    setSauvegardeEdition(false);
    setErreurEdition(null);
  }

  function fermerIntegrations() {
    if (actionDepot || chargementTerminal) return;
    if (
      modificationsLocales &&
      !window.confirm("Les modifications locales non enregistrées seront abandonnées. Fermer quand même ?")
    ) return;
    dialogueIntegrations.current?.close();
    setSiteIntegrations(null);
    setIntegrations(null);
    setErreurIntegrations(null);
    reinitialiserLogs();
    reinitialiserTerminal();
    setModeCode(false);
    setVueDeveloppement("code");
    setDeploiementPreviewId("");
    reinitialiserLogs();
    setCheminCode("");
    setFiltreFichiers("");
    setEtatDepot(null);
    setBrancheDeveloppement(null);
    setBrouillon(null);
    setErreurActionDepot(null);
    setCommitCree(null);
    setPullRequestCree(null);
    setNouveauFichier(false);
    setCheminNouveauFichier("");
    setContenuNouveauFichier("");
    setPropositionAssistant(null);
    setDemandeAssistant("");
    setErreurAssistant(null);
    setCheminContexteAssistant("");
    setFichiersContexteAssistant([]);
    viderBrouillonsConserves();
    setPropositionAssistant(null);
    setDemandeAssistant("");
    setErreurAssistant(null);
    setCheminContexteAssistant("");
    setFichiersContexteAssistant([]);
  }

  function naviguerCode(path: string) {
    if (brouillonActuel && brouillonActuel.content !== brouillonActuel.base && siteIntegrations) {
      conserverBrouillon(brouillonActuel);
    }
    setBrouillon((brouillonCourant) =>
      brouillonCourant &&
      brouillonCourant.branch === depot?.branch &&
      brouillonCourant.path === depot?.path
        ? null
        : brouillonCourant,
    );
    setNouveauFichier(false);
    setErreurAssistant(null);
    setFiltreFichiers("");
    setCheminCode(path);
  }

  async function creerBrancheDeveloppement() {
    if (!siteIntegrations || actionDepot) return;
    if (
      modificationsLocales &&
      !window.confirm("Les changements locaux non enregistrés seront abandonnés en créant une autre branche. Continuer ?")
    ) return;
    setActionDepot(true);
    setErreurActionDepot(null);
    setCommitCree(null);
    try {
      const response = await fetch("/api/admin/sites/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site_id: siteIntegrations.id }),
      });
      const resultat = await response.json().catch(() => null) as { branch?: string; error?: string } | null;
      if (!response.ok || !resultat?.branch) {
        throw new Error(resultat?.error ?? "La branche de développement n’a pas pu être créée.");
      }
      setBrancheDeveloppement(resultat.branch);
      viderBrouillonsConserves();
      setPropositionAssistant(null);
      setDemandeAssistant("");
      setErreurAssistant(null);
      setCheminContexteAssistant("");
      setFichiersContexteAssistant([]);
      setTitrePullRequest(`Mise à jour ${siteIntegrations.name}`);
      setDescriptionPullRequest("");
      setCheminCode("");
      setVersionDepot((version) => version + 1);
    } catch (cause) {
      setErreurActionDepot(cause instanceof Error ? cause.message : "La branche de développement n’a pas pu être créée.");
    } finally {
      setActionDepot(false);
    }
  }

  async function enregistrerNouveauFichier() {
    if (!siteIntegrations || !brancheDeveloppement || actionDepot) return;
    if (!window.confirm(`Créer « ${cheminNouveauFichier} » sur la branche de développement ?`)) return;
    setActionDepot(true);
    setErreurActionDepot(null);
    setCommitCree(null);
    try {
      const response = await fetch("/api/admin/sites/files", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site_id: siteIntegrations.id,
          path: cheminNouveauFichier,
          branch: brancheDeveloppement,
          content: contenuNouveauFichier,
          sha: null,
          message: `Create ${cheminNouveauFichier}`,
        }),
      });
      const resultat = await response.json().catch(() => null) as { commit_url?: string | null; error?: string } | null;
      if (!response.ok) throw new Error(resultat?.error ?? "Le fichier n’a pas pu être créé.");
      setCommitCree(resultat?.commit_url ?? "Fichier créé sur la branche de développement.");
      setNouveauFichier(false);
      setCheminNouveauFichier("");
      setContenuNouveauFichier("");
      setPropositionAssistant(null);
      setDemandeAssistant("");
      setCheminContexteAssistant("");
      setFichiersContexteAssistant([]);
      setVersionDepot((version) => version + 1);
    } catch (cause) {
      setErreurActionDepot(cause instanceof Error ? cause.message : "Le fichier n’a pas pu être créé.");
    } finally {
      setActionDepot(false);
    }
  }

  async function ajouterContexteAssistant(path: string) {
    if (!siteIntegrations || !brancheDeveloppement || !path.trim()) return;
    const chemin = path.trim();
    if (chemin === depot?.path) {
      setErreurAssistant("Le fichier ouvert est déjà inclus automatiquement.");
      return;
    }
    const fichiersCourants = fichiersContexteAssistant.filter((file) =>
      file.siteId === siteIntegrations.id && file.branch === brancheDeveloppement,
    );
    if (fichiersCourants.some((file) => file.path === chemin)) {
      setErreurAssistant("Ce fichier est déjà présent dans le contexte.");
      return;
    }
    if (fichiersCourants.length >= 4) {
      setErreurAssistant("Le contexte accepte le fichier ouvert et quatre fichiers complémentaires au maximum.");
      return;
    }
    setErreurAssistant(null);
    try {
      const query = new URLSearchParams({
        site_id: siteIntegrations.id,
        branch: brancheDeveloppement,
        path: chemin,
      });
      const response = await fetch(`/api/admin/sites/files?${query}`, { cache: "no-store" });
      const resultat = await response.json().catch(() => null) as ReponseDepot | { error?: string } | null;
      if (!response.ok || !resultat || !("kind" in resultat) || resultat.kind !== "file") {
        throw new Error(resultat && "error" in resultat && typeof resultat.error === "string"
          ? resultat.error
          : "Ce fichier ne peut pas être ajouté au contexte.");
      }
      if (resultat.read_only || resultat.secrets_masked > 0) {
        throw new Error("Seuls les fichiers de développement sans secret détecté peuvent être ajoutés.");
      }
      if (new TextEncoder().encode(resultat.content).byteLength > 24 * 1024 || resultat.content.includes("\0")) {
        throw new Error("Chaque fichier de contexte doit être du texte de 24 Kio maximum.");
      }
      setFichiersContexteAssistant((current) => [
        ...current,
        {
          path: chemin,
          content: resultat.content,
          sha: resultat.sha,
          siteId: siteIntegrations.id,
          branch: brancheDeveloppement,
        },
      ].slice(-20));
      setCheminContexteAssistant("");
    } catch (cause) {
      setErreurAssistant(cause instanceof Error ? cause.message : "Le fichier n’a pas pu être ajouté.");
    }
  }

  async function demanderPropositionAssistant() {
    if (
      !siteIntegrations ||
      !brancheDeveloppement ||
      depot?.kind !== "file" ||
      !brouillonActuel ||
      chargementAssistant ||
      !demandeAssistant.trim()
    ) return;
    const fichiers = fichiersContexteCourants
      .filter((file) => file.path !== depot.path)
      .map((file) => {
        const brouillonConserve = brouillonsConserves.current.get(
          `${siteIntegrations.id}:${brancheDeveloppement}:${file.path}`,
        );
        return brouillonConserve
          ? { ...file, content: brouillonConserve.content }
          : file;
      });
    const contexte = [
      ...fichiers.map(({ path, content, sha }) => ({ path, content, sha })),
      { path: depot.path, content: brouillonActuel.content, sha: brouillonActuel.sha },
    ];
    if (contexte.length > 5) {
      setErreurAssistant("Le contexte est limité à cinq fichiers.");
      return;
    }
    if (
      !window.confirm(
        `Les fichiers suivants et votre demande seront envoyés au fournisseur IA configuré (${configurationAssistantCourante?.provider ?? "inconnu"}) :\n\n${contexte.map((file) => `- ${file.path}`).join("\n")}\n\nNe partagez pas de code confidentiel. Continuer ?`,
      )
    ) return;

    setChargementAssistant(true);
    setErreurAssistant(null);
    setPropositionAssistant(null);
    try {
      const response = await fetch("/api/admin/sites/code-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site_id: siteIntegrations.id,
          branch: brancheDeveloppement,
          task: demandeAssistant.trim(),
          files: contexte.map(({ path, content }) => ({ path, content })),
          consent: true,
        }),
      });
      const resultat = await response.json().catch(() => null) as {
        summary?: unknown;
        changes?: unknown;
        error?: unknown;
      } | null;
      if (
        !response.ok ||
        typeof resultat?.summary !== "string" ||
        !Array.isArray(resultat.changes) ||
        resultat.changes.length !== contexte.length ||
        !resultat.changes.every((change) =>
          change && typeof change === "object" &&
          typeof change.path === "string" &&
          typeof change.content === "string" &&
          contexte.some((source) => source.path === change.path),
        ) ||
        new Set(resultat.changes.map((change) =>
          change && typeof change === "object" && "path" in change ? change.path : null,
        )).size !== contexte.length
      ) {
        throw new Error(typeof resultat?.error === "string"
          ? resultat.error
          : "L’assistant n’a pas pu proposer de modification.");
      }
      setPropositionAssistant({
        summary: resultat.summary,
        changes: resultat.changes.map((change) => {
          const source = contexte.find((file) => file.path === change.path);
          return { ...change, base: source?.content ?? "", sha: source?.sha ?? null };
        }),
        branch: brancheDeveloppement,
      });
    } catch (cause) {
      setErreurAssistant(cause instanceof Error
        ? cause.message
        : "L’assistant n’a pas pu proposer de modification.");
    } finally {
      setChargementAssistant(false);
    }
  }

  function appliquerPropositionAssistant() {
    if (
      !propositionAssistant ||
      !brouillonActuel ||
      propositionAssistant.branch !== brouillonActuel.branch ||
      !changementsAssistantCourants.length
    ) {
      setErreurAssistant("Le fichier a changé depuis la proposition. Demandez une nouvelle proposition avant de l’appliquer.");
      return;
    }
    const changement = changementsAssistantCourants[0];
    setBrouillon({ ...brouillonActuel, content: changement.content });
    setErreurAssistant(null);
  }

  function appliquerToutesLesPropositionsAssistant() {
    if (!propositionAssistant || propositionAssistant.branch !== brancheDeveloppement) {
      setErreurAssistant("La proposition n’est plus associée à la branche ouverte.");
      return;
    }
    const changements = propositionAssistant.changes.filter((change) => change.content !== change.base);
    const brouillons: BrouillonDepot[] = [];
    for (const changement of changements) {
      const source = changement.path === brouillonActuel?.path
        ? brouillonActuel
        : fichiersContexteCourants.find((file) => file.path === changement.path);
      const brouillonExistant = brouillonsConserves.current.get(
        `${siteIntegrations?.id}:${propositionAssistant.branch}:${changement.path}`,
      );
      const contenuActuel = brouillonExistant?.content ?? source?.content;
      if (!source || contenuActuel !== changement.base) {
        setErreurAssistant(`Le fichier ${changement.path} a changé depuis la proposition. Rechargez le contexte et recommencez.`);
        return;
      }
      brouillons.push({
        branch: propositionAssistant.branch,
        path: changement.path,
        base: changement.base,
        content: changement.content,
        sha: brouillonExistant?.sha ?? source.sha,
      });
    }
    if (!brouillons.length) {
      setErreurAssistant("La proposition ne contient aucun changement à appliquer.");
      return;
    }
    for (const candidat of brouillons) {
      if (candidat.path === brouillonActuel?.path) {
        setBrouillon(candidat);
      } else if (siteIntegrations) {
        const cle = `${siteIntegrations.id}:${candidat.branch}:${candidat.path}`;
        const conserves = new Map(brouillonsConserves.current);
        conserves.set(cle, candidat);
        brouillonsConserves.current = conserves;
        setBrouillonsConservesVue([...conserves.values()]);
      }
    }
    setErreurAssistant(null);
  }

  async function creerPullRequest() {
    if (!siteIntegrations || !brancheDeveloppement || actionDepot) return;
    if (!window.confirm(`Créer une pull request vers la branche principale pour « ${siteIntegrations.name} » ? Elle ne sera pas fusionnée automatiquement.`)) return;
    setActionDepot(true);
    setErreurActionDepot(null);
    setPullRequestCree(null);
    setNouveauFichier(false);
    setCheminNouveauFichier("");
    setContenuNouveauFichier("");
    try {
      const response = await fetch("/api/admin/sites/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site_id: siteIntegrations.id,
          action: "create_pull_request",
          branch: brancheDeveloppement,
          title: titrePullRequest,
          body: descriptionPullRequest,
        }),
      });
      const resultat = await response.json().catch(() => null) as {
        url?: string;
        existing?: boolean;
        error?: string;
      } | null;
      if (!response.ok || !resultat?.url) {
        throw new Error(resultat?.error ?? "La pull request n’a pas pu être créée.");
      }

      setPullRequestCree({ url: resultat.url, existing: resultat.existing === true });
    } catch (cause) {
      setErreurActionDepot(cause instanceof Error ? cause.message : "La pull request n’a pas pu être créée.");
    } finally {
      setActionDepot(false);
    }
  }

  async function enregistrerBrouillon() {
    if (!siteIntegrations || depot?.kind !== "file" || !brouillonActuel || actionDepot) return;
    if (!window.confirm(`Créer un commit de « ${depot.path} » sur ${depot.branch} ? La branche de production ne sera pas modifiée.`)) return;
    setActionDepot(true);
    setErreurActionDepot(null);
    setCommitCree(null);
    setPullRequestCree(null);
    try {
      const response = await fetch("/api/admin/sites/files", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site_id: siteIntegrations.id,
          path: depot.path,
          branch: depot.branch,
          content: brouillonActuel.content,
          sha: brouillonActuel.sha,
          message: messageCommit.trim() || `Update ${depot.path}`,
        }),
      });
      const resultat = await response.json().catch(() => null) as { commit_url?: string | null; error?: string } | null;
      if (!response.ok) throw new Error(resultat?.error ?? "Le commit de développement n’a pas pu être créé.");
      setCommitCree(resultat?.commit_url ?? "Commit créé sur la branche de développement.");
      setPropositionAssistant(null);
      setDemandeAssistant("");
      setCheminContexteAssistant("");
      setFichiersContexteAssistant([]);
      setVersionDepot((version) => version + 1);
    } catch (cause) {
      setErreurActionDepot(cause instanceof Error ? cause.message : "Le commit de développement n’a pas pu être créé.");
    } finally {
      setActionDepot(false);
    }

  }

  async function enregistrerTousLesBrouillons() {
    if (!siteIntegrations || !brancheDeveloppement || actionDepot) return;
    if (brouillonsActifs.length < 2 || brouillonsActifs.length > 5) {
      setErreurActionDepot("Le commit groupé accepte de deux à cinq fichiers modifiés.");
      return;
    }
    if (brouillonsActifs.some((candidate) => !candidate.sha)) {
      setErreurActionDepot("Un fichier n’a pas de version Git vérifiable. Enregistrez-le séparément après l’avoir rechargé.");
      return;
    }
    const chemins = brouillonsActifs.map((candidate) => candidate.path);
    const message = messageCommit.trim() || `Mise à jour de ${chemins.length} fichiers`;
    if (!window.confirm(
      `Créer un seul commit sur la branche de développement ${brancheDeveloppement} pour ces fichiers ?\n\n${chemins.map((path) => `- ${path}`).join("\n")}\n\nLa branche de production ne sera pas modifiée.`,
    )) return;
    setActionDepot(true);
    setErreurActionDepot(null);
    setCommitCree(null);
    setPullRequestCree(null);
    try {
      const response = await fetch("/api/admin/sites/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site_id: siteIntegrations.id,
          action: "commit_files",
          branch: brancheDeveloppement,
          message,
          files: brouillonsActifs.map(({ path, content, sha }) => ({ path, content, sha })),
        }),
      });
      const resultat = await response.json().catch(() => null) as {
        commit_url?: string;
        error?: string;
      } | null;
      if (!response.ok || typeof resultat?.commit_url !== "string") {
        throw new Error(resultat?.error ?? "Le commit groupé n’a pas pu être créé.");
      }
      setCommitCree(resultat.commit_url);
      viderBrouillonsConserves();
      setBrouillon(null);
      setPropositionAssistant(null);
      setDemandeAssistant("");
      setErreurAssistant(null);
      setCheminContexteAssistant("");
      setFichiersContexteAssistant([]);
      setVersionDepot((version) => version + 1);
    } catch (cause) {
      setErreurActionDepot(cause instanceof Error ? cause.message : "Le commit groupé n’a pas pu être créé.");
    } finally {
      setActionDepot(false);
    }
  }

  async function chargerLogsDeploiement() {
    if (!siteIntegrations || !previewSelectionnee || chargementLogs) return;
    controleurLogs.current?.abort();
    const controleur = new AbortController();
    controleurLogs.current = controleur;
    setChargementLogs(true);
    setErreurLogs(null);
    setLogsDeploiement(null);
    setLogsPourDeploiement(previewSelectionnee.id);
    try {
      const query = new URLSearchParams({ site_id: siteIntegrations.id });
      const response = await fetch(
        `/api/admin/sites/deployments/${encodeURIComponent(previewSelectionnee.id)}/logs?${query}`,
        { cache: "no-store", signal: controleur.signal },
      );
      const resultat = await response.json().catch(() => null) as LogsDeploiement | { error?: string } | null;
      if (
        !response.ok ||
        !resultat ||
        !("logs" in resultat) ||
        !Array.isArray(resultat.logs) ||
        typeof resultat.deployment_id !== "string"
      ) {
        throw new Error(resultat && "error" in resultat && typeof resultat.error === "string"
          ? resultat.error
          : "Les logs du déploiement sont indisponibles.");
      }
      setLogsDeploiement(resultat as LogsDeploiement);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setErreurLogs(cause instanceof Error ? cause.message : "Les logs du déploiement sont indisponibles.");
    } finally {
      if (!controleur.signal.aborted) setChargementLogs(false);
    }
  }

  function reinitialiserLogs() {
    controleurLogs.current?.abort();
    controleurLogs.current = null;
    setLogsDeploiement(null);
    setLogsPourDeploiement(null);
    setChargementLogs(false);
    setErreurLogs(null);
  }

  function reinitialiserTerminal() {
    setCommandeTerminal("npm");
    setArgumentsTerminal("");
    setResultatTerminal(null);
    setChargementTerminal(false);
    setErreurTerminal(null);
  }

  async function executerTerminal() {
    if (
      !siteIntegrations ||
      !brancheDeveloppement ||
      !roleAutorisePermission(role, "development.terminal") ||
      chargementTerminal
    ) return;

    const args = argumentsTerminal.trim() ? argumentsTerminal.trim().split(/\s+/) : [];
    setChargementTerminal(true);
    setErreurTerminal(null);
    setResultatTerminal(null);
    try {
      const response = await fetch("/api/admin/sites/terminal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site_id: siteIntegrations.id,
          branch: brancheDeveloppement,
          command: commandeTerminal,
          args,
        }),
        cache: "no-store",
      });
      const lancement = await response.json().catch(() => null) as { job_id?: string; error?: string } | null;
      if (!response.ok || !lancement || typeof lancement.job_id !== "string") {
        throw new Error(lancement && typeof lancement.error === "string"
          ? lancement.error
          : "Le runner GitHub temporaire n’a pas pu démarrer.");
      }

      const delaiMaximum = Date.now() + 220_000;
      while (Date.now() < delaiMaximum) {
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        const suivi = await fetch(
          `/api/admin/sites/terminal?job_id=${encodeURIComponent(lancement.job_id)}`,
          { cache: "no-store" },
        );
        const resultat = await suivi.json().catch(() => null) as
          | ResultatTerminal
          | { job_id?: string; status?: string; error?: string }
          | null;
        if (suivi.status === 202) continue;
        if (
          !suivi.ok ||
          !resultat ||
          !("stdout" in resultat) ||
          typeof resultat.stdout !== "string" ||
          typeof resultat.stderr !== "string"
        ) {
          throw new Error(resultat && "error" in resultat && typeof resultat.error === "string"
            ? resultat.error
            : "Le runner GitHub temporaire n’a pas fourni de résultat valide.");
        }
        setResultatTerminal(resultat as ResultatTerminal);
        return;
      }
      const annulation = await fetch(
        `/api/admin/sites/terminal?job_id=${encodeURIComponent(lancement.job_id)}`,
        { method: "DELETE", cache: "no-store" },
      );
      if (annulation.status === 409) {
        const derniereReponse = await fetch(
          `/api/admin/sites/terminal?job_id=${encodeURIComponent(lancement.job_id)}`,
          { cache: "no-store" },
        );
        const dernierResultat = await derniereReponse.json().catch(() => null) as
          | ResultatTerminal
          | { error?: string }
          | null;
        if (
          derniereReponse.ok &&
          dernierResultat &&
          "stdout" in dernierResultat &&
          typeof dernierResultat.stderr === "string"
        ) {
          setResultatTerminal(dernierResultat as ResultatTerminal);
          return;
        }
      }
      if (!annulation.ok) {
        const erreur = await annulation.json().catch(() => null) as { error?: string } | null;
        throw new Error(erreur?.error ?? "Le délai est dépassé et l’annulation n’a pas pu être confirmée.");
      }
      throw new Error("Le délai est dépassé. L’annulation du runner temporaire a été demandée.");
    } catch (cause) {
      setErreurTerminal(cause instanceof Error ? cause.message : "La commande du runner temporaire n’a pas abouti.");
    } finally {
      setChargementTerminal(false);
    }
  }

  async function enregistrerEdition(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!edition || sauvegardeEdition) return;
    setSauvegardeEdition(true);
    setErreurEdition(null);
    try {
      const enregistre =
        edition.champ === "nom"
          ? await onRenommer(edition.site, edition.valeur.trim())
          : await onAdresse(edition.site, edition.valeur.trim());
      if (enregistre) fermerEdition();
    } catch (cause) {
      setErreurEdition(cause instanceof Error ? cause.message : "La modification n’a pas été enregistrée.");
    } finally {
      setSauvegardeEdition(false);
    }
  }

  /**
   * Copier un couple d'identifiants.
   *
   * Le presse-papiers est refuse par le navigateur hors du geste de
   * l'utilisateur : l'echec est donc dit, et les valeurs restent affichees, parce
   * qu'elles ne sont plus recuperables autrement. La copie reussie rend le bouton
   * « Copié » — l'ecran ne peut pas dire « c'est dans le presse-papiers » sans
   * l'avoir ecrit.
   */
  async function copierIdentifiants(origine: "renouveles" | "projet", identifiants: IdentifiantsRenouveles) {
    try {
      await navigator.clipboard.writeText(`MGS_SITE_KEY=${identifiants.key}\nMGS_SITE_SECRET=${identifiants.secret}`);
      setCopie(origine);
    } catch {
      setCopie(null);
    }
  }

  async function renouvelerIdentifiants(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      setIdentifiantsRenouveles(await onRenouvelerCles(site));
    } finally {
      setActionEnCours(null);
    }
  }

  async function creerProjet(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      const resultat = await onCreerProjet(site);
      if (resultat) {
        setProjetCree({ site, projet: resultat.projet });
        if (resultat.identifiants.key) setIdentifiantsRenouveles(resultat.identifiants);
      }
    } finally {
      setActionEnCours(null);
    }
  }

  /**
   * Un site dont le projet n'a jamais ete cree, et pour lequel la creation a du
   * sens : le gabarit Next.js ne fait pas une application mobile, donc un site de
   * ce type n'aurait jamais de projet a creer depuis cet ecran.
   */
  function projetPossible(site: Site): boolean {
    return site.deploiement === null && !site.url && site.site_type !== "application";
  }

  const colonnes: ColonneTableau<Site>[] = [
    {
      cle: "boutique",
      titre: "Boutique",
      rendu: (site) => (
        <>
          <strong>{site.name}</strong>
          <small>{site.tenant?.name ?? "Client"} · {site.tenant?.slug ?? ""}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "name",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name")),
    },
    { cle: "etat", titre: "État", rendu: (site) => etatSiteBadge(site) },
    {
      cle: "adresse",
      titre: "Adresse publique",
      rendu: (site) =>
        site.url ? (
          <>
            <a href={site.url} target="_blank" rel="noreferrer noopener">
              {site.url.replace(/^https?:\/\//, "")}
            </a>
            {site.deploiement ? (
              <small>
                <a href={`https://github.com/${site.deploiement.github_repository}`} target="_blank" rel="noreferrer noopener">
                  Dépôt GitHub
                </a>
                {" · "}
                {site.deploiement.statut === "queued" ? "premier déploiement lancé" : "projet configuré"}
              </small>
            ) : null}
          </>
        ) : (
          <span className="muted">Adresse inconnue</span>
        ),
    },
    {
      cle: "appel",
      titre: "Dernier appel",
      rendu: (site) => (
        <>
          <span className={site.actif ? "" : "muted"}>{site.actif ? "Actif" : "En attente de visite"}</span>
          <small>Dernier appel {displayDate(site.last_seen_at)}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "last_seen_at",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "last_seen_at", "name")),
    },
    { cle: "version", titre: "Version", rendu: (site) => site.template_version },
    {
      cle: "type",
      titre: "Type de site",
      rendu: (site) => (
        <select
          aria-label={`Type du site ${site.name}`}
          value={site.site_type}
          disabled={busy}
          onChange={(event) => onTypeSite(site, event.target.value as Site["site_type"])}
        >
          <option value="boutique">Boutique e-commerce</option>
          <option value="vitrine">Site vitrine</option>
          <option value="application">Application / mobile</option>
          <option value="custom">Plateforme / personnalisé</option>
        </select>
      ),
    },
    {
      cle: "acces",
      titre: "Accès",
      rendu: (site) => (
        <>
        <SelecteurSuivi id={site.id} libelle={`le site ${site.name}`} />
        {/* `.actions` est le regroupement d'actions en ligne que le reste de la
            console utilise. Sans lui, les boutons se collent : les cellules sont
            en `white-space: nowrap`, et trois libelles bout a bout se lisaient
            « RenommerModifier l'adresseRenouveler les cles ». Il rend aussi la
            rangee pliable, la colonne ne saccadant plus sur un poste etroit. */}
        <div className={styles.actionsCellule}>
          {projetPossible(site) ? (
            <button
              className="text-button"
              type="button"
              disabled={busy || actionEnCours !== null}
              onClick={() => confirmer({
                titre: `Créer le projet GitHub/Vercel de « ${site.name} » ?`,
                description: site.url
                  ? `Le dépôt, le projet Vercel et ses accès seront créés à partir du nom du site. Son adresse publique sera remplacée par celle du projet Vercel, et ses clés techniques seront renouvelées.`
                  : "Le dépôt, le projet Vercel et ses accès seront créés à partir du nom du site, et ses clés techniques seront renouvelées.",
                libelleConfirmer: "Créer le projet",
                action: () => creerProjet(site),
              })}
            >
              {actionEnCours === site.id ? "Création du projet…" : "Créer le projet"}
            </button>
          ) : null}
          {site.deploiement ? (
            <button
              className="ui-bouton-fantome"
              type="button"
              disabled={busy}
              onClick={() => {
                setVueDeveloppement("code");
                setModeCode(true);
                setSiteIntegrations(site);
              }}
              aria-label={`Ouvrir l’éditeur de code de ${site.name}`}
            >
              Ouvrir l’éditeur de code
            </button>
          ) : null}
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => setEdition({ site, champ: "nom", valeur: site.name })}
          >
            Renommer
          </button>
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => setEdition({ site, champ: "adresse", valeur: site.url ?? "" })}
          >
            Modifier l’adresse
          </button>
          <button
            className="text-button"
            type="button"
            disabled={busy || actionEnCours !== null}
            onClick={() => confirmer({
              titre: `Renouveler les identifiants de « ${site.name} » ?`,
              description: "Les anciennes clés seront révoquées immédiatement. Vous devrez mettre à jour le site avec les nouvelles clés affichées ensuite.",
              libelleConfirmer: "Renouveler les clés",
              ton: "rouge",
              action: () => renouvelerIdentifiants(site),
            })}
          >
            {actionEnCours === site.id ? "Renouvellement…" : "Renouveler les clés"}
          </button>
        </div>
        </>
      ),
    },
  ];

  return (
    <SuiviDossiers type="site" ids={sites.map((site) => site.id)}>
    {editeurSeulement ? (
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Éditeur de code des sites</h2>
            <p className="muted">
              Choisissez un site associé à GitHub pour parcourir son dépôt, éditer une branche de développement et consulter ses previews.
            </p>
          </div>
        </div>
        <ChampRecherche
          valeur={filtres.saisie}
          onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
          libelle="Rechercher un site pour coder"
          placeholder="Nom du site ou adresse"
          onClear={() => onFiltres({ saisie: "" })}
        />
        {chargement ? (
          <Squelette lignes={5} colonnes={3} />
        ) : sites.some((site) => site.deploiement) ? (
          <ul className={styles.listeDepot}>
            {sites.filter((site) => site.deploiement).map((site) => (
              <li key={site.id}>
                <strong>{site.name}</strong>
                <span>{site.tenant?.name ?? "Client"}</span>
                <code>{site.deploiement?.github_repository}</code>
                <button
                  className="ui-bouton-fantome"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setVueDeveloppement("code");
                    setModeCode(true);
                    setSiteIntegrations(site);
                  }}
                >
                  Ouvrir l’éditeur
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="notice warning">
            Aucun dépôt GitHub n’est associé aux sites affichés. Parcourez les pages ou créez un projet dans l’onglet Opérations · Sites.
          </p>
        )}
        <Pagination
          page={pagination.page}
          pages={pagination.pages}
          total={pagination.total}
          taille={pagination.taille}
          libelle="sites"
          onPage={(page) => onFiltres({ page })}
          onTaille={(taille) => onFiltres({ taille })}
          tailles={TAILLES_PAGE}
        />
      </section>
    ) : null}
    {!editeurSeulement ? (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Clients et sites</h2>
          <p className="muted">
            État de liaison, activité récente et accès des boutiques. Pour coder, ouvrez l’éditeur du site associé à un dépôt GitHub; pour les autres sites, créez d’abord leur projet.
          </p>
        </div>
      </div>

      <div className={styles.barre} data-champ-recherche="sites">
        <ChampRecherche
          valeur={filtres.saisie}
          onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
          libelle="Rechercher un site"
          placeholder="Nom de la boutique ou adresse publique"
          /* La croix n'efface que ce qu'elle efface. Elle effacait aussi le filtre
             d'etat : un clic pour vider un champ effacait un filtre pose ailleurs,
             que l'operateur ne voyait pas disparaitre. */
          onClear={() => onFiltres({ saisie: "" })}
        />
        <div className={styles.champ}>
          <label htmlFor="etat-sites">État</label>
          <select id="etat-sites" value={filtres.etat} onChange={(evenement) => onFiltres({ etat: evenement.target.value })}>
            {ETATS_SITE.map((option) => (
              <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
            ))}
          </select>
        </div>
      </div>

      {chargement ? (
        <Squelette lignes={filtres.taille > 20 ? 10 : 6} colonnes={7} />
      ) : (
        <TableauDonnees colonnes={colonnes} lignes={sites} cleLigne={(site) => site.id} resume="boutiques affichées">
          <EtatVide
            titre={filtre ? "Aucun site ne correspond à cette recherche." : "Aucun site enregistré."}
            description={filtre ? "Le nom, l’adresse publique ou l’état filterrent la liste côté serveur." : undefined}>
            {filtre ? (
              <button className="text-button" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                Effacer la recherche et le filtre
              </button>
            ) : null}
          </EtatVide>
        </TableauDonnees>
      )}

      {/* La pagination suit immediatement le tableau qu'elle regit : sans elle, un
          formulaire de provisionnement s'interposait entre le tableau et sa page,
          et la liste ne paraissait plus rattachee a la page affichee. */}
      <Pagination
        page={pagination.page}
        pages={pagination.pages}
        total={pagination.total}
        taille={pagination.taille}
        libelle="sites"
        onPage={(page) => onFiltres({ page })}
        onTaille={(taille) => onFiltres({ taille })}
        tailles={TAILLES_PAGE}
      />

      {projetCree ? (
        <div className="notice success" role="status">
          <strong>Projet créé pour « {projetCree.site.name} »</strong>
          <p>
            <a href={projetCree.projet.github_repository} target="_blank" rel="noreferrer">Dépôt GitHub</a>
            {" · "}
            <a href={projetCree.projet.vercel_project} target="_blank" rel="noreferrer">Projet Vercel</a>
            {" · "}
            <a href={projetCree.projet.website_url} target="_blank" rel="noreferrer">Site prévu</a>
          </p>
          <button className="text-button" type="button" onClick={() => setProjetCree(null)}>Fermer ce message</button>
        </div>
      ) : null}

      {identifiantsRenouveles ? (
        <div className="notice warning" role="status">
          <strong>Nouvelle clé de « {identifiantsRenouveles.nom} » — copiez-la maintenant.</strong>
          <p>Les identifiants précédents ont été révoqués et ne sont plus affichables.</p>
          <textarea
            readOnly
            rows={3}
            value={`MGS_SITE_KEY=${identifiantsRenouveles.key}\nMGS_SITE_SECRET=${identifiantsRenouveles.secret}`}
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className="actions">
            <button
              className="text-button"
              type="button"
              onClick={() => void copierIdentifiants("renouveles", identifiantsRenouveles)}>
              {copie === "renouveles" ? "Copié" : "Copier les identifiants"}
            </button>
            <button className="text-button" type="button" onClick={() => setIdentifiantsRenouveles(null)}>
              Masquer
            </button>
          </div>
        </div>
      ) : null}

    </section>
    ) : null}

      <dialog
        ref={dialogueIntegrations}
        className={`${styles.editionSite} ${styles.dialogueIntegrations}`}
        aria-labelledby="integrations-site-titre"
        onClose={() => {
          setSiteIntegrations(null);
          setIntegrations(null);
          setErreurIntegrations(null);
          reinitialiserLogs();
          reinitialiserTerminal();
          setModeCode(false);
          setVueDeveloppement("code");
          setDeploiementPreviewId("");
          setCheminCode("");
          setFiltreFichiers("");
          setEtatDepot(null);
          setBrancheDeveloppement(null);
          setBrouillon(null);
          viderBrouillonsConserves();
          setErreurActionDepot(null);
          setCommitCree(null);
          setPullRequestCree(null);
          setNouveauFichier(false);
          setCheminNouveauFichier("");
          setContenuNouveauFichier("");
          setPropositionAssistant(null);
          setDemandeAssistant("");
          setErreurAssistant(null);
          setCheminContexteAssistant("");
          setFichiersContexteAssistant([]);
        }}
        onCancel={(evenement) => {
          if (actionDepot || chargementTerminal) {
            evenement.preventDefault();
            return;
          }
          if (
            modificationsLocales &&
            !window.confirm("Les modifications locales non enregistrées seront abandonnées. Fermer quand même ?")
          ) evenement.preventDefault();
        }}
      >
        <div className={styles.integrationsSite}>
          <h2 id="integrations-site-titre">{modeCode ? "Éditeur de code du site" : "GitHub et Vercel"}</h2>
          <p className="muted">
            {siteIntegrations?.name} · {siteIntegrations?.tenant?.name ?? "Client"}
          </p>
          {modeCode ? (
            <>
              <p className="muted">
                L’éditeur lit le dépôt GitHub du site. Pour modifier du code, créez ou choisissez une branche de développement avant d’enregistrer vos changements.
              </p>
              <nav className={styles.vueDeveloppement} aria-label="Espace de développement">
                <button
                  type="button"
                  className={vueDeveloppement === "code" ? styles.vueDeveloppementActive : ""}
                  aria-pressed={vueDeveloppement === "code"}
                  onClick={() => setVueDeveloppement("code")}
                >
                  Code
                </button>
                <button
                  type="button"
                  className={vueDeveloppement === "preview" ? styles.vueDeveloppementActive : ""}
                  aria-pressed={vueDeveloppement === "preview"}
                  onClick={() => setVueDeveloppement("preview")}
                >
                  Preview
                </button>
              </nav>
              {vueDeveloppement === "preview" ? (
                <section className={styles.apercuDepot}>
                  <h3>Preview Vercel</h3>
                  <p className="muted">
                    Cette preview correspond à un déploiement Vercel existant, pas aux changements locaux non commités. La production n’est jamais affichée comme preview.
                  </p>
                  {previewsVercel.length ? (
                    <>
                      <label className={styles.champBranche}>
                        Déploiement de preview
                        <select
                          value={previewSelectionnee?.id ?? ""}
                          onChange={(event) => {
                            setDeploiementPreviewId(event.target.value);
                            reinitialiserLogs();
                          }}
                        >
                          {previewsVercel.map((deployment) => (
                            <option key={deployment.id} value={deployment.id}>
                              {deployment.branch ?? "Branche inconnue"} · {deployment.status}
                              {deployment.commit ? ` · ${deployment.commit}` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      {previewSelectionnee ? (
                        <>
                          <p>
                            Statut : <strong>{previewSelectionnee.status}</strong>
                            {previewSelectionnee.created_at
                              ? ` · ${displayDate(new Date(previewSelectionnee.created_at).toISOString())}`
                              : ""}
                          </p>
                          <p>
                            <a href={previewSelectionnee.url} target="_blank" rel="noreferrer noopener">
                              Ouvrir cette preview dans un nouvel onglet
                            </a>
                          </p>
                          <button
                            className="ui-bouton-fantome"
                            type="button"
                            disabled={chargementLogs}
                            onClick={() => void chargerLogsDeploiement()}
                          >
                            {chargementLogs ? "Lecture des logs…" : "Lire les derniers logs de build"}
                          </button>
                          <p className="muted">
                            Lecture limitée aux derniers événements du déploiement. Les valeurs reconnues comme secrets sont masquées.
                          </p>
                          {erreurLogs ? <p className="notice warning" role="alert">{erreurLogs}</p> : null}
                          {logsDeploiement && logsPourDeploiement === previewSelectionnee.id ? (
                            <section aria-label="Derniers logs de build">
                              <h4>Derniers événements ({logsDeploiement.logs.length})</h4>
                              {logsDeploiement.logs.length ? (
                                <ol className={styles.listeDepot}>
                                  {logsDeploiement.logs.map((log, index) => (
                                    <li key={`${log.created_at ?? "sans-date"}-${index}`}>
                                      <code>{log.type}</code>
                                      {log.created_at !== null
                                        ? ` · ${displayDate(new Date(log.created_at).toISOString())}`
                                        : ""}
                                      {log.text ? <pre className={styles.codeDepot}>{log.text}</pre> : null}
                                    </li>
                                  ))}
                                </ol>
                              ) : <p className="muted">Aucun événement de build renvoyé pour ce déploiement.</p>}
                            </section>
                          ) : null}
                          {previewSelectionnee.status.toUpperCase() === "READY" ? (
                            <iframe
                              className={styles.cadreApercu}
                              src={previewSelectionnee.url}
                              title={`Preview Vercel de ${siteIntegrations?.name ?? "ce site"}`}
                              sandbox="allow-scripts allow-forms"
                              loading="lazy"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <p className="notice warning">
                              Le déploiement n’est pas prêt. Consultez ses derniers événements de build ci-dessus pour obtenir plus de détails.
                            </p>
                          )}
                        </>
                      ) : null}
                    </>
                  ) : (
                    <p className="notice warning">
                      Aucune preview Vercel n’est disponible. Commitez d’abord sur une branche connectée à Vercel; une preview existante apparaîtra ici.
                    </p>
                  )}
                </section>
              ) : (
            <section className={styles.explorateurDepot}>
              <p className="muted">
                Code source GitHub; aucun code n’est exécuté sur le serveur MGS.
              </p>
              {depot ? <p>Branche affichée : <strong>{depot.branch}</strong></p> : null}
              {brancheDeveloppement ? (
                <p>
                  Branche de travail : <code>{brancheDeveloppement}</code> · les commits n’altèrent pas la branche principale; la preview dépend de Vercel.
                </p>
              ) : peutModifierDepot ? (
                <button
                  className="ui-bouton-fantome"
                  type="button"
                  disabled={actionDepot || !depot}
                  onClick={() => void creerBrancheDeveloppement()}
                >
                  {actionDepot ? "Création…" : "Créer une branche de développement"}
                </button>
              ) : null}
              {!brancheDeveloppement && integrations?.github.repository ? (
                <label className={styles.champBranche}>
                  Branche de développement existante
                  <select
                    value=""
                    onChange={(event) => {
                      if (
                        event.target.value &&
                        (!modificationsLocales ||
                          window.confirm("Les changements locaux non enregistrés seront abandonnés en changeant de branche. Continuer ?"))
                      ) {
                        setBrancheDeveloppement(event.target.value);
                        viderBrouillonsConserves();
                        setBrouillon(null);
                        setPropositionAssistant(null);
                        setDemandeAssistant("");
                        setErreurAssistant(null);
                        setCheminContexteAssistant("");
                        setFichiersContexteAssistant([]);
                        setCheminCode("");
                        setNouveauFichier(false);
                      }
                    }}
                  >
                    <option value="">
                      {integrations.github.repository.branches.some((branch) =>
                        branch.name.startsWith(`mgs/development/${siteIntegrations?.id}/`),
                      ) ? "Choisir une branche…" : "Aucune branche MGS existante"}
                    </option>
                    {integrations.github.repository.branches
                      .filter((branch) => branch.name.startsWith(`mgs/development/${siteIntegrations?.id}/`))
                      .map((branch) => (
                        <option key={branch.name} value={branch.name}>{branch.name}</option>
                      ))}
                  </select>
                </label>
              ) : null}
              {brancheDeveloppement ? (
                <div className={styles.actionsEdition}>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      if (!modificationsLocales ||
                        window.confirm("Les changements locaux non enregistrés seront abandonnés. Revenir à la branche principale ?")) {
                        setBrancheDeveloppement(null);
                        viderBrouillonsConserves();
                        setBrouillon(null);
                        setPropositionAssistant(null);
                        setDemandeAssistant("");
                        setErreurAssistant(null);
                        setCheminContexteAssistant("");
                        setFichiersContexteAssistant([]);
                        setCheminCode("");
                        setNouveauFichier(false);
                      }
                    }}
                  >
                    Voir la branche principale
                  </button>
                  {peutModifierDepot ? (
                    <button
                      className="text-button"
                      type="button"
                      disabled={actionDepot}
                      onClick={() => {
                        if (!brouillonModifie ||
                          window.confirm("Les changements locaux non enregistrés seront abandonnés. Créer un fichier ?")) {
                          setNouveauFichier(true);
                          setCheminNouveauFichier("");
                          setContenuNouveauFichier("");
                        }
                      }}
                    >
                      Nouveau fichier
                    </button>
                  ) : null}
                </div>
              ) : null}
              {brancheDeveloppement && roleAutorisePermission(role, "development.terminal") ? (
                <section className={styles.formulairePullRequest} aria-label="Terminal isolé du site">
                  <h3>Terminal temporaire · branche de développement</h3>
                  <p className="muted">
                    Exécution sur un runner GitHub éphémère, dans un conteneur temporaire sans réseau ni secrets. Les changements locaux ne sont pas enregistrés dans Git.
                  </p>
                  <label htmlFor="commande-terminal">Programme</label>
                  <select
                    id="commande-terminal"
                    value={commandeTerminal}
                    disabled={chargementTerminal}
                    onChange={(event) => setCommandeTerminal(event.target.value as "npm" | "node")}
                  >
                    <option value="npm">npm</option>
                    <option value="node">node</option>
                  </select>
                  <label htmlFor="arguments-terminal">Arguments (séparés par des espaces, sans shell)</label>
                  <input
                    id="arguments-terminal"
                    maxLength={2_000}
                    value={argumentsTerminal}
                    disabled={chargementTerminal}
                    onChange={(event) => setArgumentsTerminal(event.target.value)}
                    placeholder="test"
                  />
                  <button
                    className="ui-bouton-fantome"
                    type="button"
                    disabled={chargementTerminal || argumentsTerminal.length > 2_000}
                    onClick={() => void executerTerminal()}
                  >
                    {chargementTerminal ? "Exécution temporaire…" : "Exécuter dans le runner"}
                  </button>
                  {erreurTerminal ? <p className="notice warning" role="alert">{erreurTerminal}</p> : null}
                  {resultatTerminal ? (
                    <div role="status">
                      <p>
                        Code de sortie : <strong>{resultatTerminal.status}</strong>
                        {resultatTerminal.timed_out ? " · délai maximum dépassé" : ""}
                        {resultatTerminal.output_truncated ? " · sortie tronquée" : ""}
                        {" · "}{resultatTerminal.files_loaded} fichiers reçus
                      </p>
                      {resultatTerminal.stdout ? (
                        <>
                          <h4>Sortie standard</h4>
                          <pre className={styles.codeDepot}>{resultatTerminal.stdout}</pre>
                        </>
                      ) : null}
                      {resultatTerminal.stderr ? (
                        <>
                          <h4>Erreurs / diagnostic</h4>
                          <pre className={styles.codeDepot}>{resultatTerminal.stderr}</pre>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              ) : null}
              {nouveauFichier && brancheDeveloppement && peutModifierDepot ? (
                <div className={styles.editeurDepot}>
                  <label htmlFor="nouveau-chemin">Chemin du nouveau fichier</label>
                  <input
                    id="nouveau-chemin"
                    maxLength={1_500}
                    value={cheminNouveauFichier}
                    onChange={(event) => setCheminNouveauFichier(event.target.value)}
                    placeholder="src/components/temoignages.tsx"
                  />
                  <label htmlFor="nouveau-contenu">Contenu</label>
                  <textarea
                    id="nouveau-contenu"
                    spellCheck={false}
                    value={contenuNouveauFichier}
                    onChange={(event) => setContenuNouveauFichier(event.target.value)}
                  />
                  <div className={styles.comparaisonDepot}>
                    <div>
                      <h4>Nouvel fichier</h4>
                      <pre className={styles.codeDepot}>{contenuNouveauFichier || "(fichier vide)"}</pre>
                    </div>
                  </div>
                  <button
                    className="ui-bouton"
                    type="button"
                    disabled={actionDepot || !cheminNouveauFichier.trim()}
                    onClick={() => void enregistrerNouveauFichier()}
                  >
                    {actionDepot ? "Enregistrement…" : "Confirmer et créer le fichier"}
                  </button>
                  <button className="text-button" type="button" onClick={() => setNouveauFichier(false)}>
                    Annuler
                  </button>
                </div>
              ) : null}
              {depot?.kind === "directory" ? (
                <>
                  <div className={styles.cheminDepot}>
                    <button
                      className="text-button"
                      type="button"
                      disabled={!depot.path}
                      onClick={() => naviguerCode(depot.path.split("/").slice(0, -1).join("/"))}
                    >
                      Dossier parent
                    </button>
                    <code>/{depot.path}</code>
                  </div>
                  {depot.truncated ? <p className="notice warning">Liste limitée aux {depot.entries.length} premières entrées.</p> : null}
                  <label className={styles.champBranche}>
                    Filtrer ce dossier
                    <input
                      type="search"
                      value={filtreFichiers}
                      onChange={(event) => setFiltreFichiers(event.target.value)}
                      placeholder="Nom du fichier ou dossier"
                    />
                  </label>
                  {depot.entries.filter((entree) =>
                    entree.name.toLocaleLowerCase().includes(filtreFichiers.trim().toLocaleLowerCase()),
                  ).length ? (
                    <ul className={styles.listeDepot}>
                      {depot.entries.filter((entree) =>
                        entree.name.toLocaleLowerCase().includes(filtreFichiers.trim().toLocaleLowerCase()),
                      ).map((entree) => (
                        <li key={entree.path}>
                          <button
                            className="text-button"
                            type="button"
                            onClick={() => naviguerCode(entree.path)}
                          >
                            {entree.type === "dir" ? "[Dossier] " : "[Fichier] "}{entree.name}
                          </button>
                          {entree.type === "file" && entree.size !== null
                            ? <small>{Math.ceil(entree.size / 1024)} Ko</small>
                            : null}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="muted">Ce dossier ne contient aucun fichier consultable.</p>}
                </>
              ) : null}
              {depot?.kind === "file" ? (
                <>
                  <div className={styles.cheminDepot}>
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => naviguerCode(depot.path.split("/").slice(0, -1).join("/"))}
                    >
                      Retour au dossier
                    </button>
                    <code>{depot.path}</code>
                  </div>
                  {depot.secrets_masked > 0 ? (
                    <p className="notice warning" role="status">
                      {depot.secrets_masked} valeur(s) correspondant à des motifs de secrets ont été masquées. Cette détection est une précaution, pas une garantie d’absence de secrets.
                    </p>
                  ) : null}
                  {peutModifierDepot && !depot.read_only && depot.secrets_masked === 0 && brouillonActuel ? (
                    <div className={styles.editeurDepot}>
                      <label htmlFor="editeur-source">Édition · {depot.path}</label>
                      {brancheDeveloppement ? (
                        <section className={styles.assistantCode} aria-label="Assistant de code">
                          <h4>Assistant de code</h4>
                          <p>
                            Décrivez le changement souhaité et ajoutez les fichiers utiles en contexte.
                            Seuls ces fichiers sont envoyés ; l’assistant ne peut ni enregistrer ni publier le résultat.
                          </p>
                          {configurationAssistantCourante?.enabled ? (
                            <>
                              <p className={styles.assistantAvertissement}>
                                Le fichier sera transmis au fournisseur IA configuré ({configurationAssistantCourante.provider}).
                                Vérifiez ses règles de confidentialité et ses tarifs avant utilisation.
                              </p>
                              <label htmlFor="demande-assistant-code">Votre demande</label>
                              <textarea
                                id="demande-assistant-code"
                                rows={4}
                                maxLength={2_000}
                                value={demandeAssistant}
                                onChange={(event) => setDemandeAssistant(event.target.value)}
                                placeholder="Ex. : améliore l’accessibilité de ce formulaire sans changer son apparence."
                              />
                              <div className={styles.assistantContexte}>
                                <strong>Contexte ({1 + fichiersContexteCourants.filter((file) => file.path !== depot.path).length}/5)</strong>
                                <p><code>{depot.path}</code> · fichier ouvert, brouillon courant</p>
                                {fichiersContexteCourants
                                .filter((file) => file.path !== depot.path)
                                  .map((file) => (
                                    <div key={file.path}>
                                      <code>{file.path}</code>
                                      <button
                                        className="text-button"
                                        type="button"
                                        aria-label={`Retirer ${file.path} du contexte`}
                                        onClick={() => setFichiersContexteAssistant((current) =>
                                          current.filter((candidate) =>
                                            candidate.siteId !== file.siteId ||
                                            candidate.branch !== file.branch ||
                                            candidate.path !== file.path,
                                          ),
                                        )}
                                      >
                                        Retirer
                                      </button>
                                    </div>
                                  ))}
                                <label htmlFor="chemin-contexte-assistant">Ajouter un autre fichier du dépôt</label>
                                <div className={styles.assistantContexteAjout}>
                                  <input
                                    id="chemin-contexte-assistant"
                                    maxLength={1_500}
                                    value={cheminContexteAssistant}
                                    onChange={(event) => setCheminContexteAssistant(event.target.value)}
                                    placeholder="src/components/header.tsx"
                                  />
                                  <button
                                    className="ui-bouton-fantome"
                                    type="button"
                                    disabled={!cheminContexteAssistant.trim() || fichiersContexteCourants.length >= 4}
                                    onClick={() => void ajouterContexteAssistant(cheminContexteAssistant)}
                                  >
                                    Charger
                                  </button>
                                </div>
                              </div>
                              <button
                                className="ui-bouton-fantome"
                                type="button"
                                disabled={chargementAssistant || !demandeAssistant.trim()}
                                onClick={() => void demanderPropositionAssistant()}
                              >
                                {chargementAssistant ? "Analyse et proposition…" : "Analyser et proposer"}
                              </button>
                            </>
                          ) : configurationAssistantCourante && !configurationAssistantCourante.error ? (
                            <p role="status">
                              Assistant désactivé : aucun fournisseur IA n’est configuré côté serveur.
                              Aucune donnée n’est envoyée et aucun coût IA n’est engagé.
                            </p>
                          ) : configurationAssistantCourante?.error ? (
                            <p className="notice warning" role="status">
                              L’état de configuration de l’assistant ne peut pas être vérifié pour le moment.
                              Aucune proposition ne sera envoyée.
                            </p>
                          ) : (
                            <p role="status">Vérification de l’assistant IA…</p>
                          )}
                          {erreurAssistant ? <p className="notice warning" role="alert">{erreurAssistant}</p> : null}
                          {propositionAssistant?.branch === depot.branch ? (
                            <div className={styles.assistantProposition}>
                              <strong>Proposition</strong>
                              <p>{propositionAssistant.summary}</p>
                              {changementsAssistantApplicables > 1 ? (
                                <button
                                  className="ui-bouton-fantome"
                                  type="button"
                                  onClick={appliquerToutesLesPropositionsAssistant}
                                >
                                  Appliquer les {changementsAssistantApplicables} fichiers aux brouillons locaux
                                </button>
                              ) : null}
                              <ul>
                                {propositionAssistant.changes.map((change) => (
                                  <li key={change.path}>
                                    <button
                                      className="text-button"
                                      type="button"
                                      onClick={() => {
                                        if (change.path !== depot.path) naviguerCode(change.path);
                                      }}
                                    >
                                      {change.path === depot.path ? "Fichier ouvert · " : "Ouvrir · "}{change.path}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                              {changementsAssistantCourants.length ? (
                                <>
                                  <details>
                                    <summary>Examiner le contenu proposé pour {depot.path}</summary>
                                    <pre className={styles.codeDepot}>{changementsAssistantCourants[0].content}</pre>
                                  </details>
                                  <button
                                    className="ui-bouton"
                                    type="button"
                                    onClick={appliquerPropositionAssistant}
                                  >
                                    Appliquer au brouillon pour revoir le diff
                                  </button>
                                </>
                              ) : (
                                <p>
                                  {changementAssistantApplique
                                    ? "Cette modification est déjà appliquée au brouillon local. Vérifiez le diff avant de créer un commit."
                                    : "Ouvrez le fichier proposé pour comparer sa version de base, puis appliquez la modification uniquement si son contenu n’a pas changé depuis la génération."}
                                </p>
                              )}
                            </div>
                          ) : null}
                        </section>
                      ) : null}
                      {brouillonsConservesVue.length ? (
                        <div className={styles.assistantContexte}>
                          <strong>Brouillons locaux conservés</strong>
                          <p>Ces changements ne sont pas encore enregistrés dans Git.</p>
                          <ul>
                            {brouillonsConservesVue.map((brouillonConserve) => (
                              <li key={`${brouillonConserve.branch}:${brouillonConserve.path}`}>
                                <button
                                  className="text-button"
                                  type="button"
                                  onClick={() => naviguerCode(brouillonConserve.path)}
                                >
                                  {brouillonConserve.path}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <textarea
                        id="editeur-source"
                        spellCheck={false}
                        value={brouillonActuel.content}
                        onChange={(event) => {
                          setBrouillon({ ...brouillonActuel, content: event.target.value });
                          setErreurActionDepot(null);
                        }}
                      />
                      <p className="muted">Les changements restent locaux jusqu’à votre validation du diff et du commit.</p>
                      {brouillonActuel.content !== brouillonActuel.base ? (
                        <div className={styles.comparaisonDepot}>
                          <div>
                            <h4>Avant</h4>
                            <pre className={styles.codeDepot}>{brouillonActuel.base}</pre>
                          </div>
                          <div>
                            <h4>Après</h4>
                            <pre className={styles.codeDepot}>{brouillonActuel.content}</pre>
                          </div>
                        </div>
                      ) : (
                        <pre className={styles.codeDepot}><code>{depot.content}</code></pre>
                      )}
                      <label htmlFor="message-commit">Message du commit</label>
                      <input
                        id="message-commit"
                        maxLength={120}
                        value={messageCommit}
                        onChange={(event) => setMessageCommit(event.target.value)}
                        placeholder={`Update ${depot.path}`}
                      />
                      <button
                        className="ui-bouton"
                        type="button"
                        disabled={actionDepot || brouillonActuel.content === brouillonActuel.base}
                        onClick={() => void enregistrerBrouillon()}
                      >
                        {actionDepot ? "Enregistrement…" : "Vérifier le diff et créer un commit"}
                      </button>
                      {brouillonsActifs.length > 1 ? (
                        <div className={styles.assistantContexte}>
                          <strong>{brouillonsActifs.length} fichiers modifiés conservés sur cette branche</strong>
                          {brouillonsActifs.length <= 5 ? (
                            <button
                              className="ui-bouton-fantome"
                              type="button"
                              disabled={actionDepot}
                              onClick={() => void enregistrerTousLesBrouillons()}
                            >
                              Créer un seul commit pour les {brouillonsActifs.length} fichiers
                            </button>
                          ) : (
                            <p>Le commit groupé est limité à cinq fichiers. Enregistrez les fichiers séparément.</p>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <pre className={styles.codeDepot}><code>{depot.content}</code></pre>
                  )}
                </>
              ) : null}
              {chargementDepot ? <p role="status">Lecture du dépôt…</p> : null}
              {erreurDepot ? <p className="notice warning" role="alert">{erreurDepot}</p> : null}
              {erreurActionDepot ? <p className="notice warning" role="alert">{erreurActionDepot}</p> : null}
              {commitCree ? (
                <p className="notice success" role="status">
                  Commit créé : {commitCree.startsWith("https://")
                    ? <a href={commitCree} target="_blank" rel="noreferrer noopener">{commitCree}</a>
                    : commitCree}
                </p>
              ) : null}
              {brancheDeveloppement && peutModifierDepot ? (
                <section className={styles.formulairePullRequest}>
                  <h3>Proposer les changements</h3>
                  <p className="muted">Crée une pull request vers la branche principale. MGS ne la fusionne pas et ne déploie pas en production.</p>
                  <label htmlFor="titre-pull-request">Titre</label>
                  <input
                    id="titre-pull-request"
                    maxLength={120}
                    value={titrePullRequest}
                    onChange={(event) => setTitrePullRequest(event.target.value)}
                  />
                  <label htmlFor="description-pull-request">Description (facultative)</label>
                  <textarea
                    id="description-pull-request"
                    maxLength={2_000}
                    rows={4}
                    value={descriptionPullRequest}
                    onChange={(event) => setDescriptionPullRequest(event.target.value)}
                  />
                  <button
                    className="ui-bouton-fantome"
                    type="button"
                    disabled={actionDepot || titrePullRequest.trim().length < 3}
                    onClick={() => void creerPullRequest()}
                  >
                    {actionDepot ? "Création…" : "Vérifier et créer la pull request"}
                  </button>
                </section>
              ) : null}
              {pullRequestCree ? (
                <p className="notice success" role="status">
                  {pullRequestCree.existing ? "Pull request déjà ouverte : " : "Pull request créée : "}
                  <a href={pullRequestCree.url} target="_blank" rel="noreferrer noopener">{pullRequestCree.url}</a>
                </p>
              ) : null}
            </section>
              )}
            </>
          ) : null}
          {chargementIntegrations ? <p role="status">Lecture de GitHub et Vercel…</p> : null}
          {erreurIntegrations ? <p className="notice warning" role="alert">{erreurIntegrations}</p> : null}
          {!modeCode && integrations ? (
            <>
              <section>
                <h3>Sécurité et isolement</h3>
                <ul>
                  {resumeSecuriteDeveloppement.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </section>
              <section>
                <h3>GitHub</h3>
                {integrations.github.repository ? (
                  <>
                    <p><a href={integrations.github.repository.url} target="_blank" rel="noreferrer noopener">
                      {integrations.github.repository.name}
                    </a></p>
                    <p>Branche principale : <strong>{integrations.github.repository.default_branch ?? "inconnue"}</strong></p>
                    <h4>Branches ({integrations.github.repository.branches.length})</h4>
                    {integrations.github.repository.branches.length ? (
                      <ul>
                        {integrations.github.repository.branches.map((branch) => (
                          <li key={branch.name}>
                            <code>{branch.name}</code>{branch.commit ? ` · ${branch.commit}` : ""}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="muted">Aucune branche lisible.</p>}
                    <h4>Derniers commits ({integrations.github.repository.commits.length})</h4>
                    {integrations.github.repository.commits.length ? (
                      <ul>
                        {integrations.github.repository.commits.map((commit) => (
                          <li key={commit.sha}>
                            <a href={commit.url} target="_blank" rel="noreferrer noopener">
                              <code>{commit.sha}</code> · {commit.message}
                            </a>
                            {commit.committed_at
                              ? ` · ${displayDate(commit.committed_at)}`
                              : ""}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="muted">Aucun commit récent lisible.</p>}
                    <h4>Pull requests ouvertes ({integrations.github.repository.pull_requests.length})</h4>
                    {integrations.github.repository.pull_requests.length ? (
                      <ul>
                        {integrations.github.repository.pull_requests.map((pull) => (
                          <li key={pull.number}>
                            <a href={pull.url} target="_blank" rel="noreferrer noopener">
                              #{pull.number} · {pull.title}{pull.draft ? " (brouillon)" : ""}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="muted">Aucune pull request ouverte.</p>}
                  </>
                ) : <p className="notice warning">{integrations.github.error ?? "Dépôt indisponible."}</p>}
              </section>
              <section>
                <h3>Vercel · déploiements récents</h3>
                {integrations.vercel.deployments.length ? (
                  <ul>
                    {integrations.vercel.deployments.map((deployment) => (
                      <li key={deployment.id}>
                        <a href={deployment.url} target="_blank" rel="noreferrer noopener">{deployment.url}</a>
                        {" · "}<strong>{deployment.status}</strong>
                        {deployment.target ? ` · ${deployment.target}` : ""}
                        {deployment.branch ? ` · ${deployment.branch}` : ""}
                        {deployment.commit ? ` · ${deployment.commit}` : ""}
                        {deployment.created_at ? ` · ${displayDate(new Date(deployment.created_at).toISOString())}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : <p className="notice warning">{integrations.vercel.error ?? "Aucun déploiement récent renvoyé."}</p>}
              </section>
              <section>
                <h3>Historique des événements Vercel</h3>
                {integrations.vercel.history_error ? (
                  <p className="notice warning" role="status">{integrations.vercel.history_error}</p>
                ) : integrations.vercel.history.length ? (
                  <ul>
                    {integrations.vercel.history.map((event) => (
                      <li key={event.event_id}>
                        <strong>{event.event_type}</strong>
                        {" · "}{event.status}
                        {event.target ? ` · ${event.target}` : ""}
                        {" · "}<code>{event.deployment_id}</code>
                        {" · "}{displayDate(event.created_at)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Aucun événement reçu. Le webhook Vercel doit être configuré pour ce projet.</p>
                )}
              </section>
              <p className="muted">{integrations.limitations.message}</p>
            </>
          ) : null}
          <div className={styles.actionsEdition}>
            <button
              className="ui-bouton-fantome"
              type="button"
              disabled={actionDepot || chargementTerminal}
              onClick={fermerIntegrations}
            >
              Fermer
            </button>
            {!modeCode ? <button
              className="ui-bouton-fantome"
              type="button"
              disabled={chargementIntegrations || !siteIntegrations}
              onClick={() => setSiteIntegrations((site) => site ? { ...site } : null)}
            >
              Actualiser
            </button> : (
              <button className="ui-bouton-fantome" type="button" onClick={() => setModeCode(false)}>
                Retour aux intégrations
              </button>
            )}
            {!modeCode && integrations?.github.repository ? (
              <button className="ui-bouton-fantome" type="button" onClick={() => {
                setCheminCode("");
                setFiltreFichiers("");
                setModeCode(true);
              }}>
                Explorer le code
              </button>
            ) : null}
            {modeCode && peutModifierDepot && depot?.kind === "file" &&
              (depot.read_only || depot.secrets_masked > 0) ? (
                <span className="muted">Édition désactivée sur la branche principale ou dans un fichier où des secrets sont masqués.</span>
              ) : null}
            {siteIntegrations?.deploiement?.github_repository ? (
              <a className="ui-bouton-fantome" href={`https://github.com/${siteIntegrations.deploiement.github_repository}`} target="_blank" rel="noreferrer noopener">
                Ouvrir GitHub
              </a>
            ) : null}
          </div>
        </div>
      </dialog>

      <dialog
        ref={dialogueEdition}
        className={styles.editionSite}
        aria-labelledby="edition-site-titre"
        onClose={() => {
          setEdition(null);
          setSauvegardeEdition(false);
          setErreurEdition(null);
        }}
        onCancel={(evenement) => {
          if (sauvegardeEdition) evenement.preventDefault();
        }}>
        {edition ? (
          <form className={styles.formulaireEdition} onSubmit={(evenement) => void enregistrerEdition(evenement)}>
            <h2 id="edition-site-titre">
              {edition.champ === "nom" ? "Renommer le site" : "Modifier l’adresse publique"}
            </h2>
            <p className="muted">{edition.site.name} · {edition.site.tenant?.name ?? "Client"}</p>
            <label htmlFor="edition-site-valeur">
              {edition.champ === "nom" ? "Nom affiché" : "Adresse publique"}
            </label>
            <input
              autoFocus
              id="edition-site-valeur"
              type={edition.champ === "nom" ? "text" : "url"}
              required={edition.champ === "nom"}
              minLength={edition.champ === "nom" ? 2 : undefined}
              maxLength={edition.champ === "nom" ? 120 : 2048}
              placeholder={edition.champ === "adresse" ? "https://exemple.com (laisser vide pour effacer)" : undefined}
              value={edition.valeur}
              onChange={(evenement) => {
                setEdition({ ...edition, valeur: evenement.target.value });
                setErreurEdition(null);
              }}
              disabled={sauvegardeEdition}
            />
            {erreurEdition ? <p className="notice warning" role="alert">{erreurEdition}</p> : null}
            {edition.champ === "adresse" ? (
              <p className="muted">Utilisez une adresse HTTP ou HTTPS. Laissez le champ vide pour retirer l’adresse.</p>
            ) : null}
            <div className={styles.actionsEdition}>
              <button className="ui-bouton-fantome" type="button" onClick={fermerEdition} disabled={sauvegardeEdition}>
                Annuler
              </button>
              <button className="ui-bouton" type="submit" disabled={sauvegardeEdition} aria-busy={sauvegardeEdition}>
                {sauvegardeEdition ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>

      {!editeurSeulement ? <div className="tenant-list">
        <h3>Accès aux clients</h3>
        <ListeEspaces
          suffixe="sites"
          filtres={filtresEspaces}
          onFiltres={onFiltresEspaces}
          pagination={paginationEspaces}
          lignes={espaces}
          busy={busy}
          onStatut={onStatutEspace}
          confirmer={confirmer}
        />
      </div> : null}
    </SuiviDossiers>
  );
}