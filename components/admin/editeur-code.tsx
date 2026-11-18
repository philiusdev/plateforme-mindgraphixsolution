"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { html } from "@codemirror/lang-html";
import { oneDark } from "@codemirror/theme-one-dark";
import { redo, undo } from "@codemirror/commands";
import type { Extension } from "@codemirror/state";
import { openSearchPanel, search } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import { createPortal } from "react-dom";


import { ChargementConsole, Spinner } from "@/components/ui";
import { compter } from "./affichage";
import styles from "./editeur-code.module.css";
import {
  demanderCreationCodeSecurite,
  demanderPhraseSecurite,
  encoderPhraseSecurite,
  estAnnulationStepUp,
  fetchAvecReauthentification,
} from "./reauthentification";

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
type ListeFichiers = { kind: "files"; files: string[]; truncated: boolean };
type NoeudArbre = {
  name: string;
  path: string;
  type: "file" | "dir";
  children: NoeudArbre[];
};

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

type OngletFichier = {
  path: string;
  content: string;
  originalContent: string;
  sha: string | null;
  nouveau: boolean;
  secretsMasked: number;
};

type Integrations = {
  github: {
    repository: {
      name: string;
      default_branch: string | null;
      branches: { name: string }[];
      pull_requests: {
        number: number;
        title: string;
        url: string;
        draft: boolean;
        head_branch: string;
        base_branch: string;
        head_sha: string | null;
      }[];
    } | null;
    error: string | null;
  };
  vercel: {
    deployments: {
      id: string;
      url: string | null;
      status: string;
      branch: string | null;
      created_at?: number | null;
    }[];
    error: string | null;
  };
};
type CompteGitHubChoix = {
  id: string;
  account_login: string;
  account_name: string | null;
};
type DepotGitHubChoix = {
  full_name: string;
  name: string;
  private: boolean;
  archived: boolean;
};

type ReponseErreur = {
  error?: string;
  code?: string;
  default_branch?: string;
  summary?: string;
  edits?: unknown;
  provider?: string;
  model?: string;
  fichiers_lus?: unknown;
  avertissements?: unknown;
};
type FournisseurIA = {
  id: "anthropic" | "google";
  label: string;
  model: string;
  configured: boolean;
};
type EditIA = {
  path: string;
  original: string | null;
  content: string;
  exists: boolean;
};
type PropositionIA = {
  branch: string;
  provider: string;
  model: string;
  summary: string;
  edits: EditIA[];
  fichiersLus: string[];
  avertissements: string[];
};
type AnnulationIA = {
  branch: string;
  ongletActifAvant: string | null;
  avant: { path: string; onglet: OngletFichier | null }[];
  apres: OngletFichier[];
};
type MessageIA = {
  role: "user" | "assistant";
  content: string;
};
type OngletPanneau = "assistant" | "github" | "vercel";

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
const ONGLET_MAX = 10;
const FICHIERS_ENREGISTREMENT_MAX = 10;
const RESULTATS_RECHERCHE_MAX = 60;
const suivreHydratation = () => () => {};
const hydratationCoteClient = () => true;
const hydratationCoteServeur = () => false;

function brancheDeveloppementValide(siteId: string, branch: string): boolean {
  return branch.startsWith(`mgs/development/${siteId}/`) &&
    /^[A-Za-z0-9._/-]+$/.test(branch) &&
    !branch.includes("..") &&
    !branch.endsWith("/") &&
    !branch.includes("//");
}

const NOM_LANGAGE: Record<string, string> = {
  js: "JavaScript",
  jsx: "JavaScript React",
  mjs: "JavaScript",
  cjs: "JavaScript",
  ts: "TypeScript",
  tsx: "TypeScript React",
  css: "CSS",
  json: "JSON",
  md: "Markdown",
  mdx: "MDX",
  html: "HTML",
};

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

function nomOnglet(path: string, chemins: string[]): string {
  const nom = nomCourt(path);
  return chemins.some((autre) => autre !== path && nomCourt(autre) === nom)
    ? path
    : nom;
}

function scoreChemin(path: string, terme: string): number | null {
  const recherche = terme.trim().toLocaleLowerCase("fr-FR").replace(/\s+/g, "");
  if (!recherche) return 0;
  const valeur = path.toLocaleLowerCase("fr-FR");
  let position = -1;
  let score = 0;
  for (const caractere of recherche) {
    const prochain = valeur.indexOf(caractere, position + 1);
    if (prochain < 0) return null;
    score += prochain - position;
    position = prochain;
  }
  if (valeur.startsWith(recherche)) score -= 20;
  else if (nomCourt(valeur).startsWith(recherche)) score -= 10;
  return score;
}

function construireArbre(paths: string[], racine: string): NoeudArbre[] {
  const racineArbre: NoeudArbre = {
    name: racine ? nomCourt(racine) : "racine",
    path: racine,
    type: "dir",
    children: [],
  };
  const index = new Map([[racine, racineArbre]]);

  for (const path of paths) {
    const relatif = racine
      ? path.startsWith(`${racine}/`) ? path.slice(racine.length + 1) : ""
      : path;
    const segments = relatif.split("/");
    if (!relatif || segments.some((segment) => !segment || segment === "." || segment === "..")) continue;
    let parent = racineArbre;
    segments.forEach((name, position) => {
      const chemin = parent.path ? `${parent.path}/${name}` : name;
      const estFichier = position === segments.length - 1;
      let noeud = index.get(chemin);
      if (!noeud) {
        noeud = { name, path: chemin, type: estFichier ? "file" : "dir", children: [] };
        index.set(chemin, noeud);
        parent.children.push(noeud);
      }
      parent = noeud;
    });
  }

  function trier(noeuds: NoeudArbre[]) {
    noeuds.sort((a, b) =>
      Number(b.type === "dir") - Number(a.type === "dir") ||
      a.name.localeCompare(b.name, "fr-FR", { numeric: true, sensitivity: "base" }),
    );
    for (const noeud of noeuds) trier(noeud.children);
  }
  trier(racineArbre.children);
  return racineArbre.children;
}

function filtrerArbre(noeuds: NoeudArbre[], terme: string): NoeudArbre[] {
  if (!terme) return noeuds;
  const recherche = terme.toLocaleLowerCase("fr-FR");
  return noeuds.flatMap((noeud) => {
    const enfants = filtrerArbre(noeud.children, terme);
    if (!noeud.name.toLocaleLowerCase("fr-FR").includes(recherche) &&
      !noeud.path.toLocaleLowerCase("fr-FR").includes(recherche) && enfants.length === 0) return [];
    return [{ ...noeud, children: enfants }];
  });
}

function libelleStatutDeploiement(statut: string): string {
  const normalise = statut.toUpperCase();
  if (normalise === "READY") return "Aperçu prêt";
  if (["BUILDING", "QUEUED", "INITIALIZING", "DEPLOYING"].includes(normalise)) {
    return "Compilation Vercel en cours";
  }
  if (["ERROR", "CANCELED", "CANCELLED", "FAILED", "BUILD_ERROR", "DEPLOYMENT_ERROR"].includes(normalise)) {
    return "Échec du déploiement Vercel";
  }
  return `Vercel · ${statut}`;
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
  canMerge,
  onClose,
}: {
  site: { id: string; name: string };
  canEdit: boolean;
  canMerge: boolean;
  onClose: () => void;
}) {
  const portailDisponible = useSyncExternalStore(
    suivreHydratation,
    hydratationCoteClient,
    hydratationCoteServeur,
  );
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const [dialogueDepotOuvert, setDialogueDepotOuvert] = useState(false);
  const [comptesGitHub, setComptesGitHub] = useState<CompteGitHubChoix[]>([]);
  const [compteGitHubSelectionne, setCompteGitHubSelectionne] = useState("");
  const [depotsGitHub, setDepotsGitHub] = useState<DepotGitHubChoix[]>([]);
  const [depotGitHubSelectionne, setDepotGitHubSelectionne] = useState("");
  const [liaisonGitHub, setLiaisonGitHub] = useState<{
    github_repository: string | null;
    compte_github_id: string | null;
  } | null>(null);
  const [pageDepotsGitHub, setPageDepotsGitHub] = useState(1);
  const [pageSuivanteDepotsGitHub, setPageSuivanteDepotsGitHub] = useState<number | null>(null);
  const [chargementComptesGitHub, setChargementComptesGitHub] = useState(false);
  const [chargementDepotsGitHub, setChargementDepotsGitHub] = useState(false);
  const [liaisonDepotGitHub, setLiaisonDepotGitHub] = useState(false);
  const [erreurChoixDepotGitHub, setErreurChoixDepotGitHub] = useState<string | null>(null);
  const [succesChoixDepotGitHub, setSuccesChoixDepotGitHub] = useState<string | null>(null);
  const [branche, setBranche] = useState<string | null>(null);
  const [chemin, setChemin] = useState(RACINE_DEPLOYEE);
  const [contenu, setContenu] = useState<ContenuDepot | null>(null);
  const [onglets, setOnglets] = useState<OngletFichier[]>([]);
  const [ongletActif, setOngletActif] = useState<string | null>(null);
  const [rechercheFichiers, setRechercheFichiers] = useState("");
  const [fichiersDepot, setFichiersDepot] = useState<string[]>([]);
  const [dossiersDeveloppes, setDossiersDeveloppes] = useState<Set<string>>(
    () => new Set([RACINE_DEPLOYEE, `${RACINE_DEPLOYEE}/app`]),
  );
  const [listeFichiersCoupee, setListeFichiersCoupee] = useState(false);
  const [chargementFichiers, setChargementFichiers] = useState(false);
  const [paletteOuverte, setPaletteOuverte] = useState(false);
  const [typePalette, setTypePalette] = useState<"fichiers" | "commandes">("fichiers");
  const [rechercheRapide, setRechercheRapide] = useState("");
  const [resultatActif, setResultatActif] = useState(0);
  const [dialogueNouveauFichier, setDialogueNouveauFichier] = useState(false);
  const [cheminNouveauFichier, setCheminNouveauFichier] = useState("");
  const [fichierSourceDuplique, setFichierSourceDuplique] = useState<OngletFichier | null>(null);
  const [positionCurseur, setPositionCurseur] = useState({ ligne: 1, colonne: 1 });
  const [largeurExplorateur, setLargeurExplorateur] = useState(280);
  const [taillePolice, setTaillePolice] = useState(13);
  const [retourALaLigne, setRetourALaLigne] = useState(false);
  const [messageCommit, setMessageCommit] = useState("");
  const [chargement, setChargement] = useState(false);
  const [enregistrement, setEnregistrement] = useState(false);
  const [enregistrementTout, setEnregistrementTout] = useState(false);
  const [creationBranche, setCreationBranche] = useState(false);
  const [creationPr, setCreationPr] = useState(false);
  const [fusionPr, setFusionPr] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [surveillanceApercu, setSurveillanceApercu] = useState(false);
  const [heureDernierCommit, setHeureDernierCommit] = useState<number | null>(null);
  const [assistantOuvert, setAssistantOuvert] = useState(false);
  const [fournisseursIA, setFournisseursIA] = useState<FournisseurIA[]>([]);
  const [fournisseurIA, setFournisseurIA] = useState("");
  const [erreurConfigurationIA, setErreurConfigurationIA] = useState<string | null>(null);
  const [instructionIA, setInstructionIA] = useState("");
  const [generationIA, setGenerationIA] = useState(false);
  const [propositionIA, setPropositionIA] = useState<PropositionIA | null>(null);
  const [annulationIA, setAnnulationIA] = useState<AnnulationIA | null>(null);
  const [messagesIA, setMessagesIA] = useState<MessageIA[]>([]);
  const [ongletPanneau, setOngletPanneau] = useState<OngletPanneau>("assistant");
  const [porteeIA, setPorteeIA] = useState<"selection" | "repository">("repository");
  const [largeurPanneau, setLargeurPanneau] = useState(390);
  const [accesEcriturePret, setAccesEcriturePret] = useState(!canEdit && !canMerge);
  const [preparationAccesEcriture, setPreparationAccesEcriture] = useState(canEdit || canMerge);
  const [erreurAccesEcriture, setErreurAccesEcriture] = useState<string | null>(null);
  const [themeSombre, setThemeSombre] = useState(() =>
    typeof document === "undefined" ? true : document.documentElement.dataset.theme !== "light",
  );
  const [version, setVersion] = useState(0);
  // Vrai quand le depot n'a pas le dossier deploye et que l'editeur est revenu
  // a sa racine. L'entete l'affiche pour ne pas laisser croire a un dossier
  // `templates/next-generic` qui n'existe pas.
  const [repliRacine, setRepliRacine] = useState(false);
  const boite = useRef<HTMLDivElement>(null);
  const rechercheRef = useRef<HTMLInputElement>(null);
  const rechercheRapideRef = useRef<HTMLInputElement>(null);
  const nouveauFichierRef = useRef<HTMLInputElement>(null);
  const vueEditeurRef = useRef<EditorView | null>(null);
  const corpsRef = useRef<HTMLDivElement>(null);
  const focusAvantOuvertureRef = useRef<HTMLElement | null>(null);
  const ouverturesFichierRef = useRef(new Map<string, AbortController>());
  const generationBrancheRef = useRef(0);
  const phraseSecuriteRef = useRef<string | null>(null);
  const ongletsRef = useRef(onglets);
  const brancheRef = useRef(branche);

  useEffect(() => {
    ongletsRef.current = onglets;
  }, [onglets]);
  useEffect(() => {
    brancheRef.current = branche;
  }, [branche]);

  const preparerAccesEcriture = useCallback(async () => {
    phraseSecuriteRef.current = null;
    try {
      const statutReponse = await fetch("/api/admin/security-phrase", {
        cache: "no-store",
        credentials: "same-origin",
      });
      setPreparationAccesEcriture(true);
      setErreurAccesEcriture(null);
      setAccesEcriturePret(false);
      const statut = await lireJson<{ personalConfigured?: boolean }>(statutReponse);
      if (!statutReponse.ok || !("personalConfigured" in statut) || typeof statut.personalConfigured !== "boolean") {
        throw new Error(messageErreur(statut, "Le statut du code de sécurité ne peut pas être vérifié."));
      }

      let phrase: string | null;
      if (statut.personalConfigured) {
        phrase = await demanderPhraseSecurite();
      } else {
        phrase = await demanderCreationCodeSecurite();
        if (phrase) {
          const configuration = await fetch("/api/admin/security-phrase", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ phrase }),
          });
          if (!configuration.ok) {
            const resultat = await lireJson<unknown>(configuration);
            throw new Error(messageErreur(resultat, "Le code de sécurité de l’éditeur n’a pas pu être configuré."));
          }
        }
      }
      // Échap : l'utilisateur n'a pas confirmé. On verrouille sans crier —
      // le message neutre ci-dessous suffit, avec son bouton de reprise.
      if (!phrase) return;
      phraseSecuriteRef.current = phrase;
      setAccesEcriturePret(true);
    } catch (cause) {
      setErreurAccesEcriture(cause instanceof Error ? cause.message : "L’accès en écriture à l’éditeur n’a pas pu être préparé.");
    } finally {
      setPreparationAccesEcriture(false);
    }
  }, []);

  const fetchEditeurSecurise = useCallback((entree: string | URL, init?: RequestInit) => {
    const phrase = phraseSecuriteRef.current;
    if (!phrase) {
      return Promise.reject(new Error("Ouvrez l’éditeur et confirmez une fois votre code de sécurité avant d’écrire."));
    }
    const headers = new Headers(init?.headers);
    headers.set("x-admin-security-phrase", encoderPhraseSecurite(phrase));
    return fetchAvecReauthentification(entree, { ...init, headers });
  }, []);

  function annulerOuverturesFichier() {
    generationBrancheRef.current += 1;
    for (const controleur of ouverturesFichierRef.current.values()) controleur.abort();
    ouverturesFichierRef.current.clear();
    setChargement(false);
  }

  const fichierOuvert = onglets.find((onglet) => onglet.path === ongletActif) ?? null;
  const ongletsModifies = onglets.filter((onglet) => onglet.nouveau || onglet.content !== onglet.originalContent);
  const cheminsOnglets = onglets.map((onglet) => onglet.path);
  const modifie = ongletsModifies.length > 0;
  const fichierModifie = Boolean(
    fichierOuvert && (fichierOuvert.nouveau || fichierOuvert.content !== fichierOuvert.originalContent),
  );
  const modifieRef = useRef(modifie);

  useEffect(() => {
    modifieRef.current = modifie;
  }, [modifie]);

  useEffect(() => () => {
    generationBrancheRef.current += 1;
    for (const controleur of ouverturesFichierRef.current.values()) controleur.abort();
    ouverturesFichierRef.current.clear();
  }, []);

  useEffect(() => {
    if (!portailDisponible) return;
    const previous = document.body.style.overflow;
    focusAvantOuvertureRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    boite.current?.focus();
    function surTouche(event: KeyboardEvent) {
      const boiteActuelle = boite.current;
      const elementActif = document.activeElement;
      if (
        elementActif instanceof HTMLElement &&
        !boiteActuelle?.contains(elementActif) &&
        elementActif.closest('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }
      if (event.key === "Tab") {
        if (!boiteActuelle) return;
        const elements = Array.from(boiteActuelle.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )).filter((element) => element.getClientRects().length > 0);
        const premier = elements[0];
        const dernier = elements[elements.length - 1];
        if (!premier || !dernier) {
          event.preventDefault();
          boiteActuelle.focus();
        } else if (event.shiftKey && (
          document.activeElement === premier || !boiteActuelle.contains(document.activeElement)
        )) {
          event.preventDefault();
          dernier.focus();
        } else if (!event.shiftKey && (
          document.activeElement === dernier || !boiteActuelle.contains(document.activeElement)
        )) {
          event.preventDefault();
          premier.focus();
        }
        return;
      }
      if (event.key === "Escape") {
        if (dialogueDepotOuvert) {
          setDialogueDepotOuvert(false);
          event.stopPropagation();
          return;
        }
        if (paletteOuverte) {
          setPaletteOuverte(false);
          event.stopPropagation();
          return;
        }
        if (dialogueNouveauFichier) {
          setDialogueNouveauFichier(false);
          setFichierSourceDuplique(null);
          event.stopPropagation();
          return;
        }
        if (modifieRef.current && !window.confirm("Fermer l’éditeur et perdre les modifications non enregistrées ?")) return;
        onClose();
      }
    }
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("keydown", surTouche);
      document.body.style.overflow = previous;
      if (focusAvantOuvertureRef.current?.isConnected) focusAvantOuvertureRef.current.focus();
    };
  }, [dialogueDepotOuvert, dialogueNouveauFichier, onClose, paletteOuverte, portailDisponible]);

  useEffect(() => {
    if (!portailDisponible || (!canEdit && !canMerge)) return;
    const timer = window.setTimeout(() => void preparerAccesEcriture(), 0);
    return () => {
      window.clearTimeout(timer);
      phraseSecuriteRef.current = null;
    };
  }, [canEdit, canMerge, portailDisponible, preparerAccesEcriture]);

  useEffect(() => {
    const racine = document.documentElement;
    const actualiserTheme = () => setThemeSombre(racine.dataset.theme !== "light");
    const observateur = new MutationObserver(actualiserTheme);
    observateur.observe(racine, { attributes: true, attributeFilter: ["data-theme"] });
    actualiserTheme();
    return () => observateur.disconnect();
  }, []);

  useEffect(() => {
    if (!paletteOuverte) return;
    rechercheRapideRef.current?.focus();
  }, [paletteOuverte]);

  useEffect(() => {
    if (!dialogueNouveauFichier) return;
    nouveauFichierRef.current?.focus();
    nouveauFichierRef.current?.select();
  }, [dialogueNouveauFichier]);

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

  async function ouvrirAjoutDepot() {
    setDialogueDepotOuvert(true);
    setChargementComptesGitHub(true);
    setErreurChoixDepotGitHub(null);
    setSuccesChoixDepotGitHub(null);
    setDepotsGitHub([]);
    setDepotGitHubSelectionne("");
    setPageDepotsGitHub(1);
    setLiaisonGitHub(null);
    setComptesGitHub([]);
    setCompteGitHubSelectionne("");
    try {
      const [reponseComptes, reponseLiaison] = await Promise.all([
        fetch("/api/admin/development/comptes", {
          cache: "no-store",
          credentials: "same-origin",
        }),
        fetch(`/api/admin/sites/${encodeURIComponent(site.id)}/github-repository`, {
          cache: "no-store",
          credentials: "same-origin",
        }),
      ]);
      const comptesPayload = await lireJson<{ comptes?: {
        id: string;
        provider: string;
        account_login: string;
        account_name: string | null;
        desactive?: boolean;
      }[] }>(reponseComptes);
      const liaisonPayload = await lireJson<{
        github_repository?: string | null;
        compte_github_id?: string | null;
      }>(reponseLiaison);
      if (!reponseComptes.ok) {
        throw new Error(messageErreur(comptesPayload, "Les comptes GitHub accessibles ne peuvent pas être chargés."));
      }
      if (!("comptes" in comptesPayload)) {
        throw new Error("La liste des comptes GitHub est illisible.");
      }
      if (!reponseLiaison.ok) {
        throw new Error(messageErreur(liaisonPayload, "Le rattachement GitHub du site ne peut pas être vérifié."));
      }
      if (!("github_repository" in liaisonPayload) || !("compte_github_id" in liaisonPayload)) {
        throw new Error("Le rattachement GitHub du site est illisible.");
      }
      const disponibles = (Array.isArray(comptesPayload.comptes) ? comptesPayload.comptes : [])
        .filter((compte) =>
          compte.provider === "github" &&
          !compte.desactive &&
          typeof compte.id === "string" &&
          typeof compte.account_login === "string",
        )
        .map((compte) => ({
          id: compte.id,
          account_login: compte.account_login,
          account_name: typeof compte.account_name === "string" ? compte.account_name : null,
        }));
      setComptesGitHub(disponibles);
      setLiaisonGitHub({
        github_repository: typeof liaisonPayload.github_repository === "string"
          ? liaisonPayload.github_repository
          : null,
        compte_github_id: typeof liaisonPayload.compte_github_id === "string"
          ? liaisonPayload.compte_github_id
          : null,
      });
      setCompteGitHubSelectionne(
        disponibles.find((compte) => compte.id === liaisonPayload.compte_github_id)?.id ??
          disponibles[0]?.id ??
          "",
      );
    } catch (cause) {
      setErreurChoixDepotGitHub(cause instanceof Error
        ? cause.message
        : "Les comptes GitHub accessibles ne peuvent pas être chargés.");
    } finally {
      setChargementComptesGitHub(false);
    }
  }

  async function lierDepotSelectionne() {
    const depot = depotsGitHub.find((item) => item.full_name === depotGitHubSelectionne);
    if (!depot || !compteGitHubSelectionne || !liaisonGitHub || !accesEcriturePret) return;
    const remplace = Boolean(liaisonGitHub.github_repository || liaisonGitHub.compte_github_id) && (
      liaisonGitHub.github_repository?.toLowerCase() !== depot.full_name.toLowerCase() ||
      liaisonGitHub.compte_github_id !== compteGitHubSelectionne
    );
    if (
      remplace &&
      !window.confirm(`Remplacer le dépôt associé à « ${site.name} » par « ${depot.full_name} » ? Le projet Vercel ne sera pas modifié.`)
    ) return;
    setLiaisonDepotGitHub(true);
    setErreurChoixDepotGitHub(null);
    try {
      const response = await fetchEditeurSecurise(
        `/api/admin/sites/${encodeURIComponent(site.id)}/github-repository`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            repository: depot.full_name,
            compte_id: compteGitHubSelectionne,
            expected_repository: liaisonGitHub.github_repository,
            expected_compte_id: liaisonGitHub.compte_github_id,
            confirm_switch: remplace,
          }),
        },
      );
      // Échap : aucun code saisi, le dépôt n'est pas associé.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{ github_repository?: string }>(response);
      if (!response.ok || !("github_repository" in payload) || payload.github_repository !== depot.full_name) {
        throw new Error(messageErreur(payload, "Le dépôt n’a pas pu être enregistré sur le site."));
      }
      annulerOuverturesFichier();
      setOnglets([]);
      setOngletActif(null);
      setContenu(null);
      setChemin(RACINE_DEPLOYEE);
      setFichiersDepot([]);
      setDossiersDeveloppes(new Set([RACINE_DEPLOYEE, `${RACINE_DEPLOYEE}/app`]));
      setLiaisonGitHub({
        github_repository: payload.github_repository,
        compte_github_id: compteGitHubSelectionne,
      });
      setSuccesChoixDepotGitHub(`Le dépôt ${payload.github_repository} est maintenant associé à ce site.`);
      setDialogueDepotOuvert(false);
      try {
        const donnees = await chargerIntegrations();
        setIntegrations(donnees);
        const developpement = (donnees.github.repository?.branches ?? [])
          .map((item) => item.name)
          .filter((nom) => brancheDeveloppementValide(site.id, nom));
        setBranche(developpement[0] ?? donnees.github.repository?.default_branch ?? null);
      } catch {
        setErreur("Le dépôt est associé, mais les fichiers de l’éditeur n’ont pas pu être rechargés. Fermez puis rouvrez l’éditeur.");
      }
    } catch (cause) {
      setErreurChoixDepotGitHub(cause instanceof Error
        ? cause.message
        : "Le dépôt n’a pas pu être enregistré sur le site.");
    } finally {
      setLiaisonDepotGitHub(false);
    }
  }

  useEffect(() => {
    if (!dialogueDepotOuvert || !compteGitHubSelectionne) return;
    const controleur = new AbortController();
    const url = new URL("/api/admin/development/providers", window.location.origin);
    url.searchParams.set("provider", "github");
    url.searchParams.set("compte_id", compteGitHubSelectionne);
    url.searchParams.set("github_page", String(pageDepotsGitHub));
    url.searchParams.set("inclure_non_lies", "true");
    void (async () => {
      setChargementDepotsGitHub(true);
      setDepotsGitHub([]);
      setDepotGitHubSelectionne("");
      setErreurChoixDepotGitHub(null);
      try {
        const response = await fetch(url, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controleur.signal,
        });
        const payload = await lireJson<{
          github?: {
            items?: DepotGitHubChoix[];
            next_page?: number | null;
            error?: string | null;
          };
        }>(response);
        if (!response.ok) {
          throw new Error(messageErreur(payload, "Les dépôts de ce compte ne peuvent pas être chargés."));
        }
        if (!("github" in payload)) throw new Error("La réponse des dépôts GitHub est illisible.");
        const items = Array.isArray(payload.github?.items) ? payload.github.items.filter((item) =>
          item &&
          typeof item.full_name === "string" &&
          typeof item.name === "string",
        ) : [];
        if (controleur.signal.aborted) return;
        setDepotsGitHub(items);
        setDepotGitHubSelectionne("");
        setPageSuivanteDepotsGitHub(
          typeof payload.github?.next_page === "number" ? payload.github.next_page : null,
        );
        if (payload.github?.error) setErreurChoixDepotGitHub(payload.github.error);
      } catch (cause) {
        if (controleur.signal.aborted) return;
        setErreurChoixDepotGitHub(cause instanceof Error
          ? cause.message
          : "Les dépôts de ce compte ne peuvent pas être chargés.");
      } finally {
        if (!controleur.signal.aborted) setChargementDepotsGitHub(false);
      }
    })();
    return () => controleur.abort();
  }, [compteGitHubSelectionne, dialogueDepotOuvert, pageDepotsGitHub]);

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
          .filter((nom) => brancheDeveloppementValide(site.id, nom));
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
    const controleur = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/admin/sites/${encodeURIComponent(site.id)}/ai`, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controleur.signal,
        });
        const payload = await lireJson<{ providers?: FournisseurIA[] }>(response);
        if (!response.ok) {
          throw new Error(messageErreur(payload, "La configuration de l’assistant IA est indisponible."));
        }
        if (!("providers" in payload)) {
          throw new Error("La configuration de l’assistant IA est illisible.");
        }
        const fournisseurs = Array.isArray(payload.providers) ? payload.providers : [];
        if (controleur.signal.aborted) return;
        setFournisseursIA(fournisseurs);
        setFournisseurIA((actuel) =>
          fournisseurs.some((fournisseur) => fournisseur.id === actuel)
            ? actuel
            : fournisseurs[0]?.id ?? "",
        );
        setErreurConfigurationIA(null);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurConfigurationIA(
          cause instanceof Error ? cause.message : "La configuration de l’assistant IA est indisponible.",
        );
      }
    })();
    return () => controleur.abort();
  }, [site.id]);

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
        const payload = await lireJson<ContenuDepot | ReponseErreur>(response);
        if (controleur.signal.aborted) return;
        if (
          !response.ok &&
          payload &&
          typeof payload === "object" &&
          "code" in payload &&
          payload.code === "BRANCHE_NON_CONSULTABLE"
        ) {
          const brancheParDefaut = payload.default_branch;
          if (typeof brancheParDefaut === "string" && brancheParDefaut && !modifieRef.current) {
            annulerOuverturesFichier();
            setOnglets([]);
            setOngletActif(null);
            setContenu(null);
            setMessageCommit("");
            setChemin(RACINE_DEPLOYEE);
            setRepliRacine(false);
            setBranche(brancheParDefaut);
            setSucces("Cette branche n’est plus consultable ; affichage de la branche principale en lecture seule.");
            return;
          }
        }
        if (!response.ok) {
          if (response.status === 404 && chemin === RACINE_DEPLOYEE && !repliRacine) {
            setRepliRacine(true);
            setChemin("");
            return;
          }
          throw new Error(messageErreur(payload, "Ce chemin du dépôt est indisponible."));
        }
        if (controleur.signal.aborted) return;
        const donnees = payload as ContenuDepot;
        setContenu(donnees);
        if (donnees.kind !== "directory") {
          throw new Error("Le chemin de navigation ne correspond pas à un dossier.");
        }
        setMessageCommit("");
        setRechercheFichiers("");
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "Ce chemin du dépôt est indisponible.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    })();
    return () => controleur.abort();
  }, [branche, chemin, repliRacine, site.id, version]);

  useEffect(() => {
    if (!branche) return;
    const controleur = new AbortController();
    void (async () => {
      setChargementFichiers(true);
      try {
        const url = new URL(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, window.location.origin);
        url.searchParams.set("branch", branche);
        url.searchParams.set("mode", "files");
        const response = await fetch(url, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controleur.signal,
        });
        const payload = await lireJson<ListeFichiers>(response);
        if (!response.ok) throw new Error(messageErreur(payload, "La recherche de fichiers est indisponible."));
        if (!payload || !("kind" in payload) || payload.kind !== "files" || !Array.isArray(payload.files)) {
          throw new Error("La liste des fichiers reçue est invalide.");
        }
        if (controleur.signal.aborted) return;
        setFichiersDepot(payload.files.filter((path): path is string => typeof path === "string"));
        setListeFichiersCoupee(payload.truncated);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        if (!controleur.signal.aborted) {
          setFichiersDepot([]);
          setListeFichiersCoupee(false);
          setErreur(cause instanceof Error ? cause.message : "La recherche de fichiers est indisponible.");
        }
      } finally {
        if (!controleur.signal.aborted) setChargementFichiers(false);
      }
    })();
    return () => controleur.abort();
  }, [branche, site.id, version]);

  useEffect(() => {
    if (!surveillanceApercu || !branche || !heureDernierCommit) return;
    let actif = true;
    let enCours = false;
    let tentatives = 0;
    const verifier = async () => {
      if (enCours || !actif) return;
      enCours = true;
      tentatives += 1;
      try {
        const donnees = await chargerIntegrations();
        if (!actif) return;
        setIntegrations(donnees);
        const deploiement = donnees.vercel.deployments
          .filter((item) =>
            item.branch === branche &&
            typeof item.created_at === "number" &&
            item.created_at >= heureDernierCommit - 30_000,
          )
          .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))[0];
        const statut = deploiement?.status.toUpperCase();
        const termine = ["READY", "ERROR", "CANCELED", "CANCELLED", "FAILED", "BUILD_ERROR", "DEPLOYMENT_ERROR"].includes(statut ?? "");
        if (termine || tentatives >= 18) setSurveillanceApercu(false);
      } catch (cause) {
        if (actif) {
          setErreur(cause instanceof Error ? cause.message : "Le statut Vercel est indisponible.");
          setSurveillanceApercu(false);
        }
      } finally {
        enCours = false;
      }
    };
    void verifier();
    const intervalle = window.setInterval(() => void verifier(), 10_000);
    return () => {
      actif = false;
      window.clearInterval(intervalle);
    };
  }, [branche, chargerIntegrations, heureDernierCommit, surveillanceApercu]);

  const branches = useMemo(() => {
    const defaut = integrations?.github.repository?.default_branch ?? null;
    const developpement = (integrations?.github.repository?.branches ?? [])
      .map((item) => item.name)
      .filter((nom) => brancheDeveloppementValide(site.id, nom));
    return [
      ...(defaut ? [{ nom: defaut, lectureSeule: true }] : []),
      ...developpement.map((nom) => ({ nom, lectureSeule: false })),
    ];
  }, [integrations, site.id]);

  const deploiementApercu = useMemo(() => {
    if (!branche) return null;
    const deploiements = (integrations?.vercel.deployments ?? [])
      .filter((item) => item.branch === branche)
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
    const recent = deploiements[0] ?? null;
    return heureDernierCommit && (!recent?.created_at || recent.created_at < heureDernierCommit - 30_000)
      ? null
      : recent;
  }, [branche, heureDernierCommit, integrations]);

  const deploiementsPanneau = useMemo(
    () => [...(integrations?.vercel.deployments ?? [])]
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))
      .slice(0, 12),
    [integrations],
  );

  const surBranchePrincipale = Boolean(
    branche && branche === integrations?.github.repository?.default_branch,
  );
  const peutModifier = canEdit && accesEcriturePret && Boolean(branche) && !surBranchePrincipale;
  const depotGitHub = integrations?.github.repository;
  const pullRequestBranche = depotGitHub?.pull_requests.find(
    (pull) => pull.head_branch === branche &&
      pull.base_branch === depotGitHub.default_branch,
  ) ?? null;
  const racineArbre = repliRacine ? "" : RACINE_DEPLOYEE;
  const arbreFichiers = useMemo(() => {
    const paths = [...new Set([
      ...fichiersDepot,
      ...onglets.map((onglet) => onglet.path),
    ])];
    return filtrerArbre(construireArbre(paths, racineArbre), rechercheFichiers.trim());
  }, [fichiersDepot, onglets, racineArbre, rechercheFichiers]);
  function changerDeChemin(cible: string) {
    if (cible === chemin) return;
    setSucces(null);
    setContenu(null);
    setChemin(cible);
  }

  async function ouvrirFichier(path: string) {
    developperDossiers(path);
    const onglet = onglets.find((item) => item.path === path);
    if (onglet) {
      setOngletActif(path);
      setMessageCommit(`MGS · mise à jour de ${nomCourt(path)}`);
      const dossierParent = parentDe(path);
      if (dossierParent !== chemin) setContenu(null);
      setChemin(dossierParent);
      return;
    }
    const brancheOuverture = branche;
    if (!brancheOuverture) return;
    if (onglets.length >= ONGLET_MAX) {
      setErreur(`Fermez un onglet avant d’en ouvrir un autre (maximum : ${ONGLET_MAX} fichiers).`);
      return;
    }
    const cleOuverture = JSON.stringify([brancheOuverture, path]);
    if (ouverturesFichierRef.current.has(cleOuverture)) return;
    const generationOuverture = generationBrancheRef.current;
    const controleur = new AbortController();
    ouverturesFichierRef.current.set(cleOuverture, controleur);
    setChargement(true);
    setErreur(null);
    try {
      const url = new URL(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, window.location.origin);
      url.searchParams.set("branch", brancheOuverture);
      url.searchParams.set("path", path);
      const response = await fetch(url, {
        cache: "no-store",
        credentials: "same-origin",
        signal: controleur.signal,
      });
      const payload = await lireJson<ContenuDepot>(response);
      if (!response.ok) throw new Error(messageErreur(payload, "Ce fichier du dépôt est indisponible."));
      if (!payload || !("kind" in payload) || payload.kind !== "file") {
        throw new Error("GitHub n’a pas renvoyé un fichier texte consultable.");
      }
      if (controleur.signal.aborted || generationOuverture !== generationBrancheRef.current) return;
      const nouveauOnglet: OngletFichier = {
        path: payload.path,
        content: payload.content,
        originalContent: payload.content,
        sha: payload.sha,
        nouveau: false,
        secretsMasked: payload.secrets_masked,
      };
      setOnglets((actuels) => [...actuels, nouveauOnglet]);
      setOngletActif(path);
      setMessageCommit(`MGS · mise à jour de ${nomCourt(path)}`);
      const dossierParent = parentDe(path);
      if (dossierParent !== chemin) setContenu(null);
      setChemin(dossierParent);
      setSucces(null);
    } catch (cause) {
      if (controleur.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
      setErreur(cause instanceof Error ? cause.message : "Ce fichier du dépôt est indisponible.");
    } finally {
      if (ouverturesFichierRef.current.get(cleOuverture) === controleur) {
        ouverturesFichierRef.current.delete(cleOuverture);
      }
      if (generationOuverture === generationBrancheRef.current) {
        setChargement(ouverturesFichierRef.current.size > 0);
      }
    }
  }

  function changerDeBranche(nouvelle: string) {
    if (nouvelle === branche) return;
    if (modifie && !window.confirm("Les modifications non enregistrées seront perdues. Continuer ?")) return;
    annulerOuverturesFichier();
    setOnglets([]);
    setOngletActif(null);
    setRepliRacine(false);
    setChemin(RACINE_DEPLOYEE);
    setContenu(null);
    setSucces(null);
    setSurveillanceApercu(false);
    setHeureDernierCommit(null);
    setFichiersDepot([]);
    setListeFichiersCoupee(false);
    setBranche(nouvelle);
  }

  /**
   * Prepare un fichier qui n'existe pas encore. Le commit reel se fait par le
   * meme bouton que pour un fichier existant : la route recoit `sha: null` et
   * refuse si le fichier est apparu entre-temps.
   */
  function ouvrirDialogueNouveauFichier() {
    if (!peutModifier) return;
    if (onglets.length >= ONGLET_MAX) {
      setErreur(`Fermez un onglet avant d’en ouvrir un autre (maximum : ${ONGLET_MAX} fichiers).`);
      return;
    }
    const prefixe = chemin ? `${chemin}/` : "";
    setFichierSourceDuplique(null);
    setCheminNouveauFichier(`${prefixe}nouveau-fichier.tsx`);
    setErreur(null);
    setDialogueNouveauFichier(true);
  }

  function ouvrirDialogueDupliquerFichier() {
    if (!peutModifier || !fichierOuvert || fichierOuvert.secretsMasked > 0) return;
    if (onglets.length >= ONGLET_MAX) {
      setErreur(`Fermez un onglet avant d’en ouvrir un autre (maximum : ${ONGLET_MAX} fichiers).`);
      return;
    }
    const separateur = fichierOuvert.path.lastIndexOf("/");
    const dossier = separateur >= 0 ? `${fichierOuvert.path.slice(0, separateur + 1)}` : "";
    const nom = fichierOuvert.path.slice(separateur + 1);
    const point = nom.lastIndexOf(".");
    const base = point > 0 ? nom.slice(0, point) : nom;
    const extension = point > 0 ? nom.slice(point) : "";
    let cible: string | null = null;
    const cheminsDepot = new Set(fichiersDepot);
    const cheminsOuverts = new Set(onglets.map((onglet) => onglet.path));
    for (let numero = 1; numero <= 1_000; numero += 1) {
      const suffixe = numero === 1 ? "-copie" : `-copie-${numero}`;
      const candidate = `${dossier}${base}${suffixe}${extension}`;
      if (candidate.length > 1_500) break;
      if (!cheminsDepot.has(candidate) && !cheminsOuverts.has(candidate)) {
        cible = candidate;
        break;
      }
    }
    if (!cible) {
      setErreur("Impossible de trouver un nom disponible pour la copie de ce fichier.");
      return;
    }
    setFichierSourceDuplique(fichierOuvert);
    setCheminNouveauFichier(cible);
    setErreur(null);
    setDialogueNouveauFichier(true);
  }

  async function deplacerOuRenommerFichier() {
    if (!peutModifier || !fichierOuvert || !branche || !fichierOuvert.sha || fichierOuvert.nouveau || fichierModifie) {
      setErreur("Enregistrez ou annulez les modifications avant de déplacer ce fichier.");
      return;
    }
    const cible = window.prompt("Nouveau nom ou chemin du fichier", fichierOuvert.path)?.trim().replace(/^\/+/, "");
    if (!cible || cible === fichierOuvert.path) return;
    if (!window.confirm(`Déplacer ${fichierOuvert.path} vers ${cible} sur la branche ${branche} ?`)) return;
    setErreur(null);
    setSucces(null);
    setEnregistrement(true);
    try {
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rename_file",
          branch: branche,
          source_path: fichierOuvert.path,
          target_path: cible,
          source_sha: fichierOuvert.sha,
        }),
      });
      // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{ target_path?: string; commit_url?: string }>(response);
      if (!response.ok || !payload || !("target_path" in payload) || payload.target_path !== cible) {
        throw new Error(messageErreur(payload, "Le fichier n’a pas pu être déplacé."));
      }
      const ancienChemin = fichierOuvert.path;
      setOnglets((actuels) => actuels.map((onglet) =>
        onglet.path === ancienChemin ? { ...onglet, path: cible } : onglet,
      ));
      setOngletActif(cible);
      setChemin(parentDe(cible));
      setContenu(null);
      setSucces(`Fichier déplacé vers ${cible} sur ${branche}.`);
      setHeureDernierCommit(Date.now());
      setSurveillanceApercu(true);
      setVersion((valeur) => valeur + 1);
      setIntegrations(await chargerIntegrations());
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le fichier n’a pas pu être déplacé.");
    } finally {
      setEnregistrement(false);
    }
  }

  async function supprimerFichier() {
    if (!peutModifier || !fichierOuvert || !branche || !fichierOuvert.sha || fichierOuvert.nouveau || fichierModifie) {
      setErreur("Enregistrez ou annulez les modifications avant de supprimer ce fichier.");
      return;
    }
    if (!window.confirm(`Supprimer définitivement ${fichierOuvert.path} de la branche ${branche} ? Cette action créera un commit.`)) return;
    setErreur(null);
    setSucces(null);
    setEnregistrement(true);
    try {
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_file",
          branch: branche,
          source_path: fichierOuvert.path,
          source_sha: fichierOuvert.sha,
        }),
      });
      // Échap : aucun code saisi, rien n'est supprimé et rien n'est dit.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{ source_path?: string }>(response);
      if (!response.ok || !payload || !("source_path" in payload) || payload.source_path !== fichierOuvert.path) {
        throw new Error(messageErreur(payload, "Le fichier n’a pas pu être supprimé."));
      }
      const cheminSupprime = fichierOuvert.path;
      setOnglets((actuels) => actuels.filter((onglet) => onglet.path !== cheminSupprime));
      setOngletActif(null);
      setSucces(`Fichier ${cheminSupprime} supprimé de la branche ${branche}.`);
      setHeureDernierCommit(Date.now());
      setSurveillanceApercu(true);
      setVersion((valeur) => valeur + 1);
      setIntegrations(await chargerIntegrations());
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le fichier n’a pas pu être supprimé.");
    } finally {
      setEnregistrement(false);
    }
  }

  function creerFichier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!peutModifier) return;
    const cible = cheminNouveauFichier.trim().replace(/^\/+/, "");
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
    if (fichiersDepot.includes(cible)) {
      setErreur("Un fichier portant déjà ce nom existe dans le dépôt.");
      return;
    }
    if (onglets.some((onglet) => onglet.path === cible)) {
      setErreur("Ce fichier est déjà ouvert dans un onglet.");
      return;
    }
    if (onglets.length >= ONGLET_MAX) {
      setErreur(`Fermez un onglet avant d’en ouvrir un autre (maximum : ${ONGLET_MAX} fichiers).`);
      return;
    }
    setErreur(null);
    setSucces(null);
    const nouvelOnglet: OngletFichier = {
      path: cible,
      content: fichierSourceDuplique?.content ?? "",
      originalContent: "",
      sha: null,
      nouveau: true,
      secretsMasked: 0,
    };
    setOnglets((actuels) => [...actuels, nouvelOnglet]);
    setOngletActif(cible);
    setMessageCommit(`MGS · création de ${nomCourt(cible)}`);
    setChemin(parentDe(cible));
    setDialogueNouveauFichier(false);
    setFichierSourceDuplique(null);
  }

  async function creerBranche() {
    if (!canEdit || !accesEcriturePret || creationBranche) return;
    if (modifie && !window.confirm("Créer une branche et fermer les fichiers modifiés sans les enregistrer ?")) return;
    annulerOuverturesFichier();
    setCreationBranche(true);
    setErreur(null);
    setSucces(null);
    try {
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_branch" }),
      });
      // Échap : aucun code saisi, la branche n'est pas créée.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{ branch?: string }>(response);
      if (!response.ok || !payload || !("branch" in payload) || typeof payload.branch !== "string") {
        throw new Error(messageErreur(payload, "La branche de développement n’a pas pu être créée."));
      }
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
      annulerOuverturesFichier();
      setOnglets([]);
      setOngletActif(null);
      setRepliRacine(false);
      setFichiersDepot([]);
      setListeFichiersCoupee(false);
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
    if (fichierOuvert.secretsMasked > 0) {
      setErreur("Ce fichier contient des secrets masqués. Modifiez-le directement dans GitHub pour ne pas effacer ces valeurs.");
      return;
    }
    if (!messageCommit.trim()) {
      setErreur("Le message de commit est obligatoire.");
      return;
    }
    setEnregistrement(true);
    setErreur(null);
    setSucces(null);
    try {
      const contenuEnregistre = fichierOuvert.content;
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: fichierOuvert.path,
          branch: branche,
          content: contenuEnregistre,
          sha: fichierOuvert.sha,
          message: messageCommit.trim(),
        }),
      });
      // Échap : aucun code saisi, le commit n'est pas créé.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{ commit_url?: string | null; file_sha?: string | null }>(response);
      if (!response.ok) throw new Error(messageErreur(payload, "Le commit de développement n’a pas pu être créé."));
      if (!payload || !("file_sha" in payload) || typeof payload.file_sha !== "string") {
        throw new Error("Le commit a été créé, mais GitHub n’a pas confirmé la version du fichier. Rechargez-le avant de continuer.");
      }
      const lien = payload && "commit_url" in payload && typeof payload.commit_url === "string"
        ? payload.commit_url
        : null;
      setSucces(
        lien
          ? `Modifications enregistrées sur ${branche}. L’état de l’aperçu Vercel est affiché ci-dessus.`
          : `Modifications enregistrées sur ${branche}.`,
      );
      setHeureDernierCommit(Date.now());
      setSurveillanceApercu(true);
      setOnglets((actuels) => actuels.map((onglet) => onglet.path === fichierOuvert.path
        ? { ...onglet, originalContent: contenuEnregistre, sha: payload.file_sha as string, nouveau: false }
        : onglet));
      setVersion((valeur) => valeur + 1);
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Le commit de développement n’a pas pu être créé.");
    } finally {
      setEnregistrement(false);
    }
  }

  async function enregistrerTous() {
    if (!branche || enregistrementTout || ongletsModifies.length === 0) return;
    if (ongletsModifies.length > FICHIERS_ENREGISTREMENT_MAX) {
      setErreur(`Vous pouvez enregistrer jusqu’à ${FICHIERS_ENREGISTREMENT_MAX} fichiers à la fois.`);
      return;
    }
    if (ongletsModifies.some((onglet) => onglet.secretsMasked > 0)) {
      setErreur("Un ou plusieurs fichiers contiennent des secrets masqués. Enregistrez-les directement dans GitHub pour ne pas effacer ces valeurs.");
      return;
    }
    if (!messageCommit.trim()) {
      setErreur("Le message de commit est obligatoire.");
      return;
    }
    const instantane = ongletsModifies.map((onglet) => ({
      path: onglet.path,
      content: onglet.content,
      sha: onglet.sha,
    }));
    setEnregistrementTout(true);
    setErreur(null);
    setSucces(null);
    try {
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit_files",
          branch: branche,
          files: instantane,
          message: messageCommit.trim(),
        }),
      });
      // Échap : aucun code saisi, les fichiers ne sont pas enregistrés.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{
        commit_url?: string;
        files?: { path: string; sha: string }[];
      }>(response);
      if (!response.ok) throw new Error(messageErreur(payload, "Les fichiers n’ont pas pu être enregistrés."));
      if (
        !payload ||
        !("files" in payload) ||
        !Array.isArray(payload.files) ||
        payload.files.length !== instantane.length ||
        payload.files.some((fichier) =>
          typeof fichier.path !== "string" || typeof fichier.sha !== "string" || !/^[a-f0-9]{40}$/i.test(fichier.sha),
        )
      ) {
        throw new Error("Le commit a été créé, mais GitHub n’a pas confirmé les versions des fichiers. Rechargez-les avant de continuer.");
      }
      const versions = new Map(payload.files.map((fichier) => [fichier.path, fichier.sha]));
      setOnglets((actuels) => actuels.map((onglet) => {
        const sauvegarde = instantane.find((fichier) => fichier.path === onglet.path);
        const sha = versions.get(onglet.path);
        return sauvegarde && sha
          ? {
              ...onglet,
              originalContent: sauvegarde.content,
              sha,
              nouveau: false,
            }
          : onglet;
      }));
      const commitUrl = "commit_url" in payload && typeof payload.commit_url === "string"
        ? payload.commit_url
        : null;
      setSucces(commitUrl
        ? `${compter(instantane.length, "fichier enregistré", "fichiers enregistrés")} sur ${branche}. L’état de l’aperçu Vercel est affiché ci-dessus.`
        : `${compter(instantane.length, "fichier enregistré", "fichiers enregistrés")} sur ${branche}.`);
      setHeureDernierCommit(Date.now());
      setSurveillanceApercu(true);
      setVersion((valeur) => valeur + 1);
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les fichiers n’ont pas pu être enregistrés.");
    } finally {
      setEnregistrementTout(false);
    }
  }

  function fermerOnglet(path: string) {
    const cible = onglets.find((onglet) => onglet.path === path);
    if (!cible) return;
    const cibleModifiee = cible.nouveau || cible.content !== cible.originalContent;
    if (cibleModifiee && !window.confirm(`Fermer ${nomCourt(path)} et perdre ses modifications non enregistrées ?`)) return;
    const restants = onglets.filter((onglet) => onglet.path !== path);
    setOnglets(restants);
    if (ongletActif === path) {
      const index = onglets.findIndex((onglet) => onglet.path === path);
      setOngletActif(restants[Math.max(0, index - 1)]?.path ?? null);
    }
  }

  function fermerTousOnglets() {
    if (ongletsModifies.length > 0 &&
        !window.confirm(`Fermer les ${onglets.length} fichiers ouverts et perdre les modifications non enregistrées ?`)) {
      return;
    }
    setOnglets([]);
    setOngletActif(null);
  }

  function annulerModificationsFichier() {
    if (!fichierOuvert || (!fichierOuvert.nouveau && fichierOuvert.content === fichierOuvert.originalContent)) return;
    if (!window.confirm(`Annuler toutes les modifications de ${nomCourt(fichierOuvert.path)} ?`)) return;
    setOnglets((actuels) => actuels.map((onglet) => onglet.path === fichierOuvert.path
      ? { ...onglet, content: onglet.originalContent }
      : onglet));
    setErreur(null);
    setSucces(null);
  }

  function fermerEditeur() {
    if (modifieRef.current && !window.confirm("Fermer l’éditeur et perdre les modifications non enregistrées ?")) return;
    onClose();
  }

  function redimensionnerExplorateur(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !corpsRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function deplacerSeparateur(event: React.PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId) || !corpsRef.current) return;
    const rectangle = corpsRef.current.getBoundingClientRect();
    setLargeurExplorateur(Math.max(190, Math.min(480, event.clientX - rectangle.left)));
  }

  function ajusterExplorateur(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      setLargeurExplorateur((largeur) => Math.max(190, Math.min(480, largeur + direction * (event.shiftKey ? 48 : 16))));
    } else if (event.key === "Home") {
      event.preventDefault();
      setLargeurExplorateur(190);
    } else if (event.key === "End") {
      event.preventDefault();
      setLargeurExplorateur(480);
    }
  }

  function redimensionnerPanneau(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !corpsRef.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function deplacerSeparateurPanneau(event: React.PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId) || !corpsRef.current) return;
    const rectangle = corpsRef.current.getBoundingClientRect();
    setLargeurPanneau(Math.max(320, Math.min(620, rectangle.right - event.clientX)));
  }

  function ajusterPanneau(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? 1 : -1;
      setLargeurPanneau((largeur) => Math.max(320, Math.min(620, largeur + direction * (event.shiftKey ? 48 : 16))));
    } else if (event.key === "Home") {
      event.preventDefault();
      setLargeurPanneau(320);
    } else if (event.key === "End") {
      event.preventDefault();
      setLargeurPanneau(620);
    }
  }

  function ajusterTaillePolice(direction: -1 | 0 | 1) {
    setTaillePolice((taille) => direction === 0
      ? 13
      : Math.max(11, Math.min(22, taille + direction)));
  }

  useEffect(() => {
    function surRaccourci(event: KeyboardEvent) {
      const touche = event.key.toLowerCase();
      const modificateur = event.ctrlKey || event.metaKey;
      if (paletteOuverte || dialogueNouveauFichier) return;
      const cible = event.target instanceof HTMLElement ? event.target : null;
      const dansEditeur = Boolean(cible?.closest(".cm-content"));
      const champSaisie = cible?.closest("input, textarea, select, [contenteditable='true']");
      if (event.altKey && !modificateur && touche === "z") {
        if (champSaisie && !dansEditeur) return;
        event.preventDefault();
        setRetourALaLigne((active) => !active);
        return;
      }
      if (!modificateur || event.altKey) return;
      if (champSaisie && !dansEditeur && touche !== "s" && touche !== "p") return;
      if (touche === "+" || touche === "=") {
        event.preventDefault();
        ajusterTaillePolice(1);
      } else if (touche === "-") {
        event.preventDefault();
        ajusterTaillePolice(-1);
      } else if (touche === "0") {
        event.preventDefault();
        ajusterTaillePolice(0);
      } else if (touche === "s") {
        event.preventDefault();
        if (event.shiftKey) void enregistrerTous();
        else void enregistrer();
      } else if (touche === "p" && event.shiftKey) {
        event.preventDefault();
        ouvrirPalette("commandes");
      } else if (touche === "p" && !event.shiftKey) {
        event.preventDefault();
        ouvrirPalette();
      } else if (touche === "i" && !event.shiftKey) {
        event.preventDefault();
        setOngletPanneau("assistant");
        setAssistantOuvert((ouvert) => !ouvert);
      } else if (touche === "g" && !event.shiftKey && fichierOuvert) {
        event.preventDefault();
        allerALigne();
      } else if (touche === "tab" && onglets.length > 1) {
        event.preventDefault();
        const indexActif = onglets.findIndex((onglet) => onglet.path === ongletActif);
        const direction = event.shiftKey ? -1 : 1;
        const indexSuivant = (indexActif + direction + onglets.length) % onglets.length;
        setOngletActif(onglets[indexSuivant].path);
      } else if (touche === "w" && ongletActif) {
        event.preventDefault();
        fermerOnglet(ongletActif);
      }
    }
    document.addEventListener("keydown", surRaccourci);
    return () => document.removeEventListener("keydown", surRaccourci);
  });

  async function creerPullRequest() {
    if (!peutModifier || !branche || creationPr || fusionPr || surBranchePrincipale || pullRequestBranche) return;
    const titre = window.prompt(
      "Titre de la pull request",
      `MGS · ${site.name} · ${branche.split("/").pop() ?? "développement"}`,
    );
    if (!titre || titre.trim().length < 3) return;
    setCreationPr(true);
    setErreur(null);
    setSucces(null);
    try {
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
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
      // Échap : aucun code saisi, la pull request n'est pas créée.
      if (estAnnulationStepUp(response)) return;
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

  async function fusionnerPullRequest() {
    if (!accesEcriturePret || !branche || !canMerge || !pullRequestBranche || fusionPr || surBranchePrincipale) return;
    if (modifie) {
      setErreur("Enregistrez ou fermez vos modifications locales avant de fusionner la pull request.");
      return;
    }
    if (pullRequestBranche.draft) {
      setErreur("Cette pull request est encore en brouillon. Publiez-la sur GitHub avant de la fusionner.");
      return;
    }
    if (!pullRequestBranche.head_sha) {
      setErreur("Le commit actuel de la pull request est indisponible. Actualisez l’état GitHub avant de continuer.");
      return;
    }
    const branchePrincipale = integrations?.github.repository?.default_branch;
    if (!branchePrincipale) {
      setErreur("La branche principale du dépôt est indisponible.");
      return;
    }
    if (!window.confirm(
      `Fusionner la pull request #${pullRequestBranche.number} vers ${branchePrincipale} ? ` +
      `Commit examiné : ${pullRequestBranche.head_sha.slice(0, 7)}. ` +
      "Cela modifie le code de production et peut déclencher son déploiement. " +
      "GitHub doit confirmer que les contrôles requis sont réussis. Cette action est irréversible.",
    )) return;

    setFusionPr(true);
    setErreur(null);
    setSucces(null);
    try {
      const response = await fetchEditeurSecurise(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "merge_pull_request",
          branch: branche,
          reviewed_head_sha: pullRequestBranche.head_sha,
        }),
      });
      // Échap : aucun code saisi, la pull request n'est pas fusionnée.
      if (estAnnulationStepUp(response)) return;
      const payload = await lireJson<{ number?: number; merged?: boolean; sha?: string; base_branch?: string }>(response);
      if (!response.ok || !payload || !("merged" in payload) || payload.merged !== true) {
        throw new Error(messageErreur(payload, "La pull request n’a pas pu être fusionnée."));
      }

      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
      setBranche(payload.base_branch ?? branchePrincipale);
      annulerOuverturesFichier();
      setOnglets([]);
      setOngletActif(null);
      setChemin(RACINE_DEPLOYEE);
      setContenu(null);
      setFichiersDepot([]);
      setSurveillanceApercu(true);
      setHeureDernierCommit(Date.now());
      setSucces(
        `Pull request #${payload.number ?? pullRequestBranche.number} fusionnée dans ${payload.base_branch ?? branchePrincipale}` +
        (payload.sha ? ` (${payload.sha.slice(0, 7)}).` : ".") +
        " Le déploiement de production dépend maintenant de GitHub et Vercel.",
      );
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "La pull request n’a pas pu être fusionnée.");
    } finally {
      setFusionPr(false);
    }
  }

  async function actualiserIntegrations() {
    try {
      const donnees = await chargerIntegrations();
      setIntegrations(donnees);
      setSucces("État GitHub et Vercel actualisé.");
    } catch (cause) {
      setErreur(cause instanceof Error ? cause.message : "Les intégrations du site sont indisponibles.");
    }
  }

  const cheminFichierOuvert = fichierOuvert?.path;
  const langageFichier = cheminFichierOuvert
    ? NOM_LANGAGE[cheminFichierOuvert.split(".").pop()?.toLowerCase() ?? ""] ?? "Texte brut"
    : null;
  const extensions = useMemo(() => {
    const resultat: Extension[] = [];
    if (cheminFichierOuvert) {
      const extension = extensionDe(cheminFichierOuvert);
      if (extension) resultat.push(extension);
    }
    resultat.push(search());
    if (retourALaLigne) resultat.push(EditorView.lineWrapping);
    return resultat;
  }, [cheminFichierOuvert, retourALaLigne]);

  const commandesEditeur = [
    { nom: "Ouvrir un fichier", groupe: "Navigation", raccourci: "Ctrl+P", disponible: true, executer: () => ouvrirPalette("fichiers") },
    { nom: "Nouveau fichier", groupe: "Fichier", raccourci: "", disponible: peutModifier, executer: ouvrirDialogueNouveauFichier },
    { nom: "Enregistrer le fichier", groupe: "Fichier", raccourci: "Ctrl+S", disponible: peutModifier && fichierModifie, executer: () => void enregistrer() },
    { nom: "Tout enregistrer", groupe: "Fichier", raccourci: "Ctrl+Maj+S", disponible: peutModifier && ongletsModifies.length > 0, executer: () => void enregistrerTous() },
    { nom: "Rechercher / remplacer", groupe: "Édition", raccourci: "Ctrl+F", disponible: Boolean(fichierOuvert), executer: () => { if (vueEditeurRef.current) openSearchPanel(vueEditeurRef.current); } },
    { nom: "Aller à une ligne", groupe: "Navigation", raccourci: "Ctrl+G", disponible: Boolean(fichierOuvert), executer: allerALigne },
    { nom: retourALaLigne ? "Désactiver le retour à la ligne" : "Activer le retour à la ligne", groupe: "Affichage", raccourci: "Alt+Z", disponible: true, executer: () => setRetourALaLigne((active) => !active) },
    { nom: "Augmenter la taille du texte", groupe: "Affichage", raccourci: "Ctrl++", disponible: taillePolice < 22, executer: () => ajusterTaillePolice(1) },
    { nom: "Réduire la taille du texte", groupe: "Affichage", raccourci: "Ctrl+-", disponible: taillePolice > 11, executer: () => ajusterTaillePolice(-1) },
    { nom: "Fermer l’onglet actif", groupe: "Fichier", raccourci: "Ctrl+W", disponible: Boolean(ongletActif), executer: () => { if (ongletActif) fermerOnglet(ongletActif); } },
    { nom: "Créer une pull request", groupe: "GitHub", raccourci: "", disponible: peutModifier && !pullRequestBranche, executer: () => void creerPullRequest() },
    { nom: "Fusionner vers la production", groupe: "GitHub", raccourci: "", disponible: canMerge && Boolean(pullRequestBranche) && !surBranchePrincipale, executer: () => void fusionnerPullRequest() },
  ];
  const resultatsCommandes = commandesEditeur
    .flatMap((commande) => {
      const score = scoreChemin(`${commande.nom} ${commande.groupe}`, rechercheRapide);
      return score === null ? [] : [{ ...commande, score }];
    })
    .sort((a, b) => a.score - b.score || a.nom.localeCompare(b.nom, "fr-FR"))
    .slice(0, RESULTATS_RECHERCHE_MAX);
  const resultatsRapides = useMemo(() => [...new Set([
    ...fichiersDepot,
    ...onglets.map((onglet) => onglet.path),
  ])]
    .map((path) => ({ path, score: scoreChemin(path, rechercheRapide) }))
    .filter((item): item is { path: string; score: number } => item.score !== null)
    .sort((a, b) => a.score - b.score || a.path.localeCompare(b.path))
    .slice(0, RESULTATS_RECHERCHE_MAX), [fichiersDepot, onglets, rechercheRapide]);
  const nombreResultatsPalette = typePalette === "commandes"
    ? resultatsCommandes.length
    : resultatsRapides.length;
  const fournisseurActifIA = fournisseursIA.find((item) => item.id === fournisseurIA) ?? null;
  function ouvrirResultatRapide(path: string) {
    setPaletteOuverte(false);
    setRechercheRapide("");
    void ouvrirFichier(path);
  }

  function executerCommandeRapide(index: number) {
    const commande = resultatsCommandes[index];
    if (!commande?.disponible) return;
    setPaletteOuverte(false);
    setRechercheRapide("");
    commande.executer();
  }

  function ouvrirResultatPalette(index: number) {
    if (typePalette === "commandes") executerCommandeRapide(index);
    else if (resultatsRapides[index]) ouvrirResultatRapide(resultatsRapides[index].path);
  }

  function developperDossiers(path: string) {
    setDossiersDeveloppes((actuels) => {
      const suivants = new Set(actuels);
      let dossier = parentDe(path);
      while (dossier && (repliRacine || dossier.startsWith(`${RACINE_DEPLOYEE}/`))) {
        suivants.add(dossier);
        if (dossier === RACINE_DEPLOYEE) break;
        dossier = parentDe(dossier);
      }
      return suivants;
    });
  }

  function rendreEntrees(entrees: NoeudArbre[], profondeur: number): React.ReactNode[] {
    return entrees.map((entree) => {
      const onglet = onglets.find((item) => item.path === entree.path);
      const estModifie = Boolean(onglet && (onglet.nouveau || onglet.content !== onglet.originalContent));
      const ouvert = entree.type === "dir" &&
        (dossiersDeveloppes.has(entree.path) || (Boolean(rechercheFichiers.trim()) && entree.children.length > 0));
      return (
        <li key={entree.path}>
          <button
            type="button"
            className={styles.entree}
            style={{ paddingLeft: `${8 + profondeur * 14}px` }}
            data-dossier={entree.type === "dir" ? "true" : undefined}
            data-actif={ongletActif === entree.path ? "true" : undefined}
            data-ouvert={onglet ? "true" : undefined}
            aria-expanded={entree.type === "dir" ? ouvert : undefined}
            aria-current={ongletActif === entree.path ? "page" : undefined}
            onClick={() => {
              if (entree.type === "dir") {
                setDossiersDeveloppes((actuels) => {
                  const suivants = new Set(actuels);
                  if (suivants.has(entree.path)) suivants.delete(entree.path);
                  else suivants.add(entree.path);
                  return suivants;
                });
                changerDeChemin(entree.path);
              } else {
                void ouvrirFichier(entree.path);
              }
            }}>
            <span className={entree.type === "dir" ? styles.iconeDossier : styles.iconeFichier} aria-hidden="true">
              {entree.type === "dir" ? ouvert ? "▾" : "▸" : "·"}
            </span>
            <span className={styles.nomEntree}>{entree.name}</span>
            {estModifie && <span className={styles.indicateurModifie} aria-label="Modifications non enregistrées">●</span>}
          </button>
          {entree.type === "dir" && ouvert && entree.children.length > 0 && (
            <ul className={styles.listeImbrique}>{rendreEntrees(entree.children, profondeur + 1)}</ul>
          )}
        </li>
      );
    });
  }

  function ouvrirPalette(type: "fichiers" | "commandes" = "fichiers") {
    setRechercheRapide("");
    setResultatActif(0);
    setTypePalette(type);
    setPaletteOuverte(true);
  }

  function allerALigne() {
    const vue = vueEditeurRef.current;
    if (!vue || !fichierOuvert) return;
    const saisie = window.prompt("Aller à la ligne (ligne ou ligne:colonne)", String(positionCurseur.ligne));
    if (saisie === null) return;
    const correspondance = /^(\d+)(?::(\d+))?$/.exec(saisie.trim());
    const numeroLigne = correspondance ? Number(correspondance[1]) : 0;
    const numeroColonne = correspondance?.[2] ? Number(correspondance[2]) : 1;
    if (
      !Number.isSafeInteger(numeroLigne) ||
      !Number.isSafeInteger(numeroColonne) ||
      numeroLigne < 1 ||
      numeroLigne > vue.state.doc.lines ||
      numeroColonne < 1
    ) {
      setErreur(`Indiquez une ligne entre 1 et ${vue.state.doc.lines}, avec une colonne facultative.`);
      return;
    }
    const ligne = vue.state.doc.line(numeroLigne);
    const position = Math.min(ligne.from + numeroColonne - 1, ligne.to);
    vue.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: "center" }),
    });
    vue.focus();
    setErreur(null);
  }

  async function demanderPropositionIA() {
    const fournisseurSelectionne = fournisseursIA.find((fournisseur) => fournisseur.id === fournisseurIA);
    const fichiersContexte = onglets
      .filter((onglet) => onglet.secretsMasked === 0)
      .slice(0, 8)
      .map((onglet) => ({ path: onglet.path, content: onglet.content }));
    if (
      !branche ||
      !peutModifier ||
      !instructionIA.trim() ||
      !fournisseurSelectionne ||
      !fournisseurSelectionne.configured ||
      generationIA
    ) return;
    if (porteeIA === "selection" && fichiersContexte.length === 0) {
      setErreur("Ouvrez au moins un fichier ou activez « Lire tout le dépôt ».");
      return;
    }
    const instruction = instructionIA.trim();
    const historique = messagesIA.slice(-12);
    const brancheDemandee = branche;
    setGenerationIA(true);
    setPropositionIA(null);
    setErreur(null);
    setSucces(null);
    setMessagesIA((actuels) => [...actuels, { role: "user", content: instruction }]);
    setInstructionIA("");
    try {
      const response = await fetch(`/api/admin/sites/${encodeURIComponent(site.id)}/assistant`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: fournisseurIA,
          branch: brancheDemandee,
          instruction,
          history: historique,
          files: fichiersContexte,
          scope: porteeIA,
        }),
      });
      const payload = await lireJson<{
        summary?: string;
        edits?: unknown;
        provider?: string;
        model?: string;
        fichiers_lus?: unknown;
        avertissements?: unknown;
      }>(response);
      if (!response.ok) {
        throw new Error(messageErreur(payload, "L’assistant IA n’a pas pu proposer de modification."));
      }
      if (
        !payload ||
        typeof payload.summary !== "string" ||
        !Array.isArray(payload.edits) ||
        typeof payload.provider !== "string" ||
        typeof payload.model !== "string"
      ) {
        throw new Error("La réponse de l’assistant IA est incomplète.");
      }
      const edits = payload.edits.flatMap((brut): EditIA[] => {
        if (!brut || typeof brut !== "object") return [];
        const entree = brut as Record<string, unknown>;
        if (
          typeof entree.path !== "string" ||
          typeof entree.content !== "string" ||
          (entree.original !== null && typeof entree.original !== "string")
        ) return [];
        return [{
          path: entree.path,
          content: entree.content,
          original: typeof entree.original === "string" ? entree.original : null,
          exists: entree.exists === true,
        }];
      });
      const proposition: PropositionIA = {
        branch: brancheDemandee,
        provider: payload.provider,
        model: payload.model,
        summary: payload.summary,
        edits,
        fichiersLus: Array.isArray(payload.fichiers_lus)
          ? payload.fichiers_lus.filter((item): item is string => typeof item === "string")
          : [],
        avertissements: Array.isArray(payload.avertissements)
          ? payload.avertissements.filter((item): item is string => typeof item === "string")
          : [],
      };
      setPropositionIA(proposition);
      setMessagesIA((actuels) => [...actuels, { role: "assistant", content: proposition.summary }]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "L’assistant IA n’a pas pu proposer de modification.";
      setErreur(message);
      setMessagesIA((actuels) => [...actuels, { role: "assistant", content: `Erreur : ${message}` }]);
    } finally {
      setGenerationIA(false);
    }
  }

  const propositionPerimee = Boolean(
    propositionIA &&
    (propositionIA.branch !== branche ||
      propositionIA.edits.some((edit) => {
        const onglet = onglets.find((item) => item.path === edit.path);
        if (!onglet) return false;
        if (onglet.content !== onglet.originalContent) return true;
        if (edit.original === null) return onglet.originalContent !== "" || !onglet.nouveau;
        return onglet.originalContent !== edit.original;
      })),
  );
  const annulationIAValide = Boolean(
    annulationIA &&
    annulationIA.branch === branche &&
    annulationIA.apres.every((attendu) => {
      const actuel = onglets.find((onglet) => onglet.path === attendu.path);
      return actuel &&
        actuel.content === attendu.content &&
        actuel.originalContent === attendu.originalContent &&
        actuel.sha === attendu.sha &&
        actuel.nouveau === attendu.nouveau &&
        actuel.secretsMasked === attendu.secretsMasked;
    }),
  );

  async function ouvrirOngletPourEdit(edit: EditIA, brancheCible: string): Promise<OngletFichier | null> {
    const url = new URL(`/api/admin/sites/${encodeURIComponent(site.id)}/code`, window.location.origin);
    url.searchParams.set("branch", brancheCible);
    url.searchParams.set("path", edit.path);
    const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
    if (response.ok) {
      const payload = await lireJson<ContenuDepot>(response);
      if (payload && "kind" in payload && payload.kind === "file") {
        return {
          path: edit.path,
          content: edit.content,
          originalContent: payload.content,
          sha: payload.sha,
          nouveau: false,
          secretsMasked: payload.secrets_masked,
        };
      }
      return null;
    }
    if (response.status === 404 && !edit.exists) {
      return {
        path: edit.path,
        content: edit.content,
        originalContent: "",
        sha: null,
        nouveau: true,
        secretsMasked: 0,
      };
    }
    return null;
  }

  async function appliquerEditsIA(edits: EditIA[]): Promise<boolean> {
    if (!peutModifier || !edits.length) return false;
    const ongletsAvant = ongletsRef.current;
    const brancheAvant = brancheRef.current;
    if (!brancheAvant) return false;
    const prepares: OngletFichier[] = [];
    const echecs: string[] = [];
    for (const edit of edits) {
      const existant = ongletsAvant.find((onglet) => onglet.path === edit.path);
      if (existant) {
        prepares.push({ ...existant, content: edit.content });
        continue;
      }
      const nouvel = await ouvrirOngletPourEdit(edit, brancheAvant);
      if (nouvel) prepares.push(nouvel);
      else echecs.push(edit.path);
    }
    if (ongletsRef.current !== ongletsAvant || brancheRef.current !== brancheAvant) {
      setErreur("Le brouillon a changé pendant la préparation. Vérifiez-le puis générez une nouvelle proposition.");
      return false;
    }
    if (!prepares.length) {
      setErreur("Aucune modification n’a pu être appliquée.");
      return false;
    }
    if (new Set([...ongletsAvant.map((onglet) => onglet.path), ...prepares.map((onglet) => onglet.path)]).size > ONGLET_MAX) {
      setErreur(`Fermez des onglets : l’application dépasserait la limite de ${ONGLET_MAX} fichiers ouverts.`);
      return false;
    }
    const avant = prepares.map((onglet) => ({
      path: onglet.path,
      onglet: ongletsAvant.find((actuel) => actuel.path === onglet.path) ?? null,
    }));
    setOnglets((actuels) => {
      const index = new Map(actuels.map((onglet) => [onglet.path, onglet]));
      for (const onglet of prepares) index.set(onglet.path, onglet);
      return [...index.values()];
    });
    setAnnulationIA({
      branch: brancheAvant,
      ongletActifAvant: ongletActif,
      avant,
      apres: prepares,
    });
    setOngletActif(prepares[0].path);
    setSucces(
      `${compter(prepares.length, "fichier appliqué", "fichiers appliqués")} au brouillon. Elle n’est pas encore enregistrée sur GitHub.`,
    );
    if (echecs.length) {
      setErreur(`Fichiers non appliqués : ${echecs.join(", ")}.`);
    }
    return true;
  }

  async function appliquerPropositionIA() {
    if (!propositionIA || propositionPerimee || !peutModifier) return;
    if (!(await appliquerEditsIA(propositionIA.edits))) return;
    setPropositionIA(null);
    setMessagesIA((actuels) => [...actuels, {
      role: "assistant",
      content: "Modifications appliquées au brouillon. Enregistrez-les, puis ouvrez une pull request pour les proposer en production.",
    }]);
  }

  function annulerDernierLotIA() {
    if (!annulationIA || !annulationIAValide) return;
    const restaurer = new Map(onglets.map((onglet) => [onglet.path, onglet]));
    for (const entree of annulationIA.avant) {
      if (entree.onglet) restaurer.set(entree.path, entree.onglet);
      else restaurer.delete(entree.path);
    }
    const ongletsRestaures = [...restaurer.values()];
    setOnglets(ongletsRestaures);
    setOngletActif(
      annulationIA.ongletActifAvant && restaurer.has(annulationIA.ongletActifAvant)
        ? annulationIA.ongletActifAvant
        : ongletsRestaures[0]?.path ?? null,
    );
    setAnnulationIA(null);
    setErreur(null);
    setSucces("Lot IA annulé dans le brouillon. Rien n’a été enregistré sur GitHub.");
  }

  const filAriane = chemin ? chemin.split("/") : [];

  if (!portailDisponible) return null;

  return createPortal(
    <div className={styles.voile} role="dialog" aria-modal="true" aria-labelledby="editeur-code-titre">
      <div className={styles.boite} data-theme={themeSombre ? "dark" : "light"} ref={boite} tabIndex={-1}>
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
            {canEdit && (
              <button
                type="button"
                onClick={() => void ouvrirAjoutDepot()}
                disabled={!accesEcriturePret || preparationAccesEcriture}
                title={!accesEcriturePret ? "Confirmez votre code de sécurité pour rattacher un dépôt." : undefined}>
                Ajouter un dépôt
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                className={styles.assistantBoutonEntete}
                aria-expanded={assistantOuvert}
                aria-controls="assistant-code-panel"
                onClick={() => setAssistantOuvert((ouvert) => !ouvert)}
                disabled={!peutModifier}
                title={!peutModifier ? "Choisissez une branche de développement et confirmez votre code de sécurité." : "Analyser et modifier plusieurs fichiers du dépôt"}>
                Assistant IA
              </button>
            )}
            {integrations?.github.repository && (
              <span>{integrations.github.repository.name}</span>
            )}
            {deploiementApercu?.url && (
              <span title="URL du dernier déploiement">
                {deploiementApercu.url.replace(/^https?:\/\//, "")}
              </span>
            )}
            <button type="button" className={styles.fermer} onClick={fermerEditeur} aria-label="Fermer l’éditeur">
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
            <button
              type="button"
              onClick={() => void creerBranche()}
              disabled={creationBranche || !accesEcriturePret}>
              {creationBranche ? "Création…" : preparationAccesEcriture ? "Autorisation…" : "Nouvelle branche"}
            </button>
          )}
          {peutModifier && !pullRequestBranche && (
            <button type="button" onClick={() => void creerPullRequest()} disabled={creationPr || fusionPr}>
              {creationPr ? "Ouverture…" : "Pull request"}
            </button>
          )}
          {canMerge && pullRequestBranche && !surBranchePrincipale && (
            <button
              type="button"
              onClick={() => void fusionnerPullRequest()}
              disabled={
                !accesEcriturePret || fusionPr || creationPr || modifie || pullRequestBranche.draft || !pullRequestBranche.head_sha
              }
              title={pullRequestBranche.draft
                ? "Publiez cette pull request brouillon sur GitHub avant de la fusionner."
                : "Fusionner cette pull request dans la branche principale après confirmation renforcée."}
            >
              {fusionPr ? "Vérification et fusion…" : pullRequestBranche.draft
                ? "PR en brouillon"
                : `Fusionner la PR #${pullRequestBranche.number}`}
            </button>
          )}
          <span className={styles.info}>
            {surBranchePrincipale
              ? "La branche principale est protégée : créez une branche pour modifier."
              : "Les commits restent sur la branche de développement ; la production n’est jamais modifiée ici."}
          </span>
          {chargement && (
            <ChargementConsole variante="mini" titre="Chargement" />
          )}
          <button type="button" onClick={() => ouvrirPalette()} disabled={chargementFichiers}>
            Ouvrir un fichier <kbd>Ctrl+P</kbd>
          </button>
          <button type="button" onClick={() => ouvrirPalette("commandes")}>
            Commandes <kbd>Ctrl+Maj+P</kbd>
          </button>
          <span className={styles.etatApercu} role="status" aria-live="polite">
            {surveillanceApercu && !deploiementApercu
              ? "En attente du déploiement Vercel…"
              : deploiementApercu
                ? libelleStatutDeploiement(deploiementApercu.status)
                : "Aucun aperçu Vercel détecté pour cette branche"}
          </span>
        </div>
        {succesChoixDepotGitHub && (
          <p className={styles.succesDepot} role="status">{succesChoixDepotGitHub}</p>
        )}

        {(canEdit || canMerge) && !accesEcriturePret && (
          <div className={styles.messages}>
            {erreurAccesEcriture ? (
              <p className={styles.erreurPhrase} role="alert">
                {erreurAccesEcriture}{" "}
                <button
                  type="button"
                  disabled={preparationAccesEcriture}
                  onClick={() => {
                    setPreparationAccesEcriture(true);
                    void preparerAccesEcriture();
                  }}>
                  {preparationAccesEcriture ? "Vérification…" : "Réessayer"}
                </button>
              </p>
            ) : (
              <p className={styles.messagePhrase} role="status">
                {preparationAccesEcriture
                  ? "Confirmez votre code une fois pour cette session de l’éditeur. Il ne sera pas redemandé pour chaque action."
                  : "Les actions d’écriture sont verrouillées jusqu’à la confirmation du code."}{" "}
                {!preparationAccesEcriture && (
                  <button
                    type="button"
                    onClick={() => {
                      setPreparationAccesEcriture(true);
                      void preparerAccesEcriture();
                    }}>
                    Confirmer mon code
                  </button>
                )}
              </p>
            )}
          </div>
        )}

        <p className={styles.guideDeveloppement}>
          <strong>Flux de travail :</strong> la branche principale est en lecture seule. Créez une branche MGS, modifiez puis enregistrez pour pousser un commit sur GitHub. Si Vercel est relié au dépôt, il lance alors un aperçu — pas de compilation locale ni de mise à jour à chaque frappe. Quand il est prêt, ouvrez une pull request pour proposer la mise en production ; la fusion reste manuelle.
        </p>

        {(erreur || succes) && (
          <div className={styles.messages}>
            {erreur && <p className="notice warning" role="alert">{erreur}</p>}
            {succes && <p className="notice success">{succes}</p>}
          </div>
        )}

        <div
          className={styles.corps}
          ref={corpsRef}
          data-panneau={assistantOuvert ? "true" : undefined}
          style={{
            "--largeur-explorateur": `${largeurExplorateur}px`,
            "--largeur-panneau": `${largeurPanneau}px`,
          } as React.CSSProperties}>
          <aside className={styles.explorateur} aria-label="Fichiers du dépôt">
            <label className={styles.rechercheFichiers}>
              <span>Explorateur</span>
              <input
                ref={rechercheRef}
                type="search"
                value={rechercheFichiers}
                onChange={(event) => setRechercheFichiers(event.target.value)}
                placeholder="Filtrer l’explorateur…"
                aria-label="Rechercher dans l’arborescence des fichiers"
              />
            </label>
            {listeFichiersCoupee && (
              <p className={styles.vide}>La recherche rapide affiche les 1 000 premiers fichiers.</p>
            )}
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
            {chargement && !contenu && (
              <ChargementConsole
                variante="ligne"
                titre="Chargement des fichiers"
                description="Lecture de l’arborescence du dépôt…"
              />
            )}
            {(contenu?.kind === "directory" || fichiersDepot.length > 0) && (
              <ul className={styles.liste}>
                {rendreEntrees(arbreFichiers, 0)}
                {arbreFichiers.length === 0 && (
                  <li className={styles.vide}>
                    {rechercheFichiers ? "Aucun fichier correspondant." : "Aucun fichier affichable."}
                  </li>
                )}
              </ul>
            )}
            {peutModifier && (
              <button type="button" className={styles.nouveauFichier} onClick={ouvrirDialogueNouveauFichier}>
                + Nouveau fichier
              </button>
            )}
          </aside>

          <div
            className={styles.separateurExplorateur}
            role="separator"
            aria-label="Redimensionner l’explorateur de fichiers"
            aria-orientation="vertical"
            aria-valuemin={190}
            aria-valuemax={480}
            aria-valuenow={largeurExplorateur}
            tabIndex={0}
            onPointerDown={redimensionnerExplorateur}
            onPointerMove={deplacerSeparateur}
            onKeyDown={ajusterExplorateur}
          />

          <section className={styles.editeur} aria-label="Éditeur de fichier">
            <div className={styles.onglets} role="group" aria-label="Fichiers ouverts">
              {onglets.map((onglet) => {
                const sale = onglet.nouveau || onglet.content !== onglet.originalContent;
                return (
                  <div
                    className={styles.onglet}
                    data-actif={onglet.path === ongletActif ? "true" : undefined}
                    key={onglet.path}>
                    <button
                      type="button"
                      aria-pressed={onglet.path === ongletActif}
                      onClick={() => setOngletActif(onglet.path)}
                      title={onglet.path}>
                      {sale && <span className={styles.indicateurModifie} aria-label="Modifications non enregistrées">●</span>}
                      {nomOnglet(onglet.path, cheminsOnglets)}
                    </button>
                    <button
                      type="button"
                      className={styles.fermerOnglet}
                      onClick={() => fermerOnglet(onglet.path)}
                      aria-label={`Fermer ${nomCourt(onglet.path)}`}>
                      ×
                    </button>
                  </div>
                );
              })}
              {onglets.length === 0 && <span className={styles.aucunOnglet}>Aucun fichier ouvert</span>}
              {onglets.length > 0 && (
                <button
                  type="button"
                  className={styles.fermerTous}
                  onClick={fermerTousOnglets}
                  aria-label="Fermer tous les fichiers">
                  Fermer tous
                </button>
              )}
            </div>
            {fichierOuvert ? (
              <>
                <div className={styles.bandeauFichier}>
                  <code>{fichierOuvert.path}</code>
                  <div className={styles.actionsFichier}>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={() => {
                        if (vueEditeurRef.current) undo(vueEditeurRef.current);
                      }}
                      disabled={!peutModifier || fichierOuvert.secretsMasked > 0}
                      title="Annuler la dernière modification (Ctrl+Z)">
                      Annuler
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={() => {
                        if (vueEditeurRef.current) redo(vueEditeurRef.current);
                      }}
                      disabled={!peutModifier || fichierOuvert.secretsMasked > 0}
                      title="Rétablir la dernière modification annulée (Ctrl+Y)">
                      Rétablir
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={annulerModificationsFichier}
                      disabled={!fichierModifie || enregistrement || enregistrementTout}
                      title="Restaurer le contenu d’origine sans l’enregistrer">
                      Annuler les modifications
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={ouvrirDialogueDupliquerFichier}
                      disabled={!peutModifier || fichierOuvert.secretsMasked > 0}
                      title={fichierOuvert.secretsMasked > 0
                        ? "Un fichier contenant une valeur masquée ne peut pas être dupliqué."
                        : "Créer un brouillon à partir du contenu actuel de ce fichier"}>
                      Dupliquer
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={() => void deplacerOuRenommerFichier()}
                      disabled={!peutModifier || enregistrement || !fichierOuvert.sha || fichierOuvert.nouveau || fichierModifie}
                      title="Renommer ou déplacer le fichier ouvert sur la branche de développement">
                      Renommer / déplacer
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={() => void supprimerFichier()}
                      disabled={!peutModifier || enregistrement || !fichierOuvert.sha || fichierOuvert.nouveau || fichierModifie}
                      title="Supprimer le fichier ouvert de la branche de développement après confirmation">
                      Supprimer
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={allerALigne}
                      title="Aller à une ligne (Ctrl+G)">
                      Aller à Ln <kbd>Ctrl+G</kbd>
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      onClick={() => {
                        if (vueEditeurRef.current) openSearchPanel(vueEditeurRef.current);
                      }}>
                      Rechercher / remplacer <kbd>Ctrl+F</kbd>
                    </button>
                    <button
                      type="button"
                      className={styles.boutonRecherche}
                      aria-pressed={retourALaLigne}
                      onClick={() => setRetourALaLigne((active) => !active)}
                      title="Activer ou désactiver le retour automatique à la ligne (Alt+Z)">
                      Retour à la ligne <kbd>Alt+Z</kbd>
                    </button>
                    <div className={styles.zoomEditeur} role="group" aria-label="Taille du texte">
                      <button
                        type="button"
                        className={styles.boutonRecherche}
                        onClick={() => ajusterTaillePolice(-1)}
                        disabled={taillePolice <= 11}
                        aria-label="Réduire la taille du texte"
                        title="Réduire la taille du texte (Ctrl+-)">
                        A−
                      </button>
                      <span aria-live="polite">{taillePolice}px</span>
                      <button
                        type="button"
                        className={styles.boutonRecherche}
                        onClick={() => ajusterTaillePolice(1)}
                        disabled={taillePolice >= 22}
                        aria-label="Augmenter la taille du texte"
                        title="Augmenter la taille du texte (Ctrl++)">
                        A+
                      </button>
                      <button
                        type="button"
                        className={styles.boutonRecherche}
                        onClick={() => ajusterTaillePolice(0)}
                        disabled={taillePolice === 13}
                        aria-label="Réinitialiser la taille du texte"
                        title="Réinitialiser la taille du texte (Ctrl+0)">
                        Réinitialiser
                      </button>
                    </div>
                  </div>
                  <span className={styles.etat}>
                    {fichierOuvert.nouveau ? "Nouveau fichier" : fichierModifie ? "Modifié" : "À jour"}
                    {fichierOuvert.secretsMasked > 0
                      ? ` · ${compter(fichierOuvert.secretsMasked, "secret masqué", "secrets masqués")} · lecture seule`
                      : ""}
                  </span>
                </div>
                <div
                  className={styles.zoneEditeur}
                  style={{ "--taille-police-editeur": `${taillePolice}px` } as React.CSSProperties}>
                  <CodeMirror
                    key={fichierOuvert.path}
                    className={styles.codeMirror}
                    value={fichierOuvert.content}
                    height="100%"
                    theme={themeSombre ? oneDark : "light"}
                    extensions={extensions}
                    editable={peutModifier && fichierOuvert.secretsMasked === 0}
                    onChange={(value) => setOnglets((actuels) => actuels.map((onglet) =>
                      onglet.path === fichierOuvert.path ? { ...onglet, content: value } : onglet,
                    ))}
                    basicSetup={{
                      lineNumbers: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      autocompletion: true,
                      bracketMatching: true,
                      closeBrackets: true,
                    }}
                    onCreateEditor={(view) => {
                      vueEditeurRef.current = view;
                      const curseur = view.state.selection.main.head;
                      const ligne = view.state.doc.lineAt(curseur);
                      setPositionCurseur({ ligne: ligne.number, colonne: curseur - ligne.from + 1 });
                    }}
                    onUpdate={(update) => {
                      if (!update.selectionSet && !update.docChanged) return;
                      const curseur = update.state.selection.main.head;
                      const ligne = update.state.doc.lineAt(curseur);
                      setPositionCurseur({ ligne: ligne.number, colonne: curseur - ligne.from + 1 });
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
                      disabled={!peutModifier || enregistrement || enregistrementTout}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void enregistrer()}
                    disabled={!peutModifier || !fichierModifie || fichierOuvert.secretsMasked > 0 || enregistrement || enregistrementTout}>
                    {enregistrement && <Spinner taille={12} libelle="Enregistrement en cours" />}
                    {enregistrement ? "Enregistrement…" : "Enregistrer"}
                  </button>
                  <button
                    type="button"
                    className={styles.boutonSecondaire}
                    onClick={() => void enregistrerTous()}
                    disabled={!peutModifier || ongletsModifies.length === 0 || ongletsModifies.length > FICHIERS_ENREGISTREMENT_MAX || enregistrement || enregistrementTout}>
                    {enregistrementTout && <Spinner taille={12} libelle="Enregistrement en cours" />}
                    {enregistrementTout
                      ? "Enregistrement…"
                      : `Tout enregistrer (${ongletsModifies.length})`}
                  </button>
                </div>
              </>
            ) : (
              <div className={styles.accueilEditeur}>
                <strong>Bienvenue dans l’éditeur · {site.name}</strong>
                {contenu?.kind === "directory"
                  ? <p>Ouvrez un fichier dans l’Explorateur pour commencer. Vos modifications restent ici jusqu’à ce que vous les enregistriez.</p>
                  : <ChargementConsole variante="mini" titre="Chargement de l’espace de travail" />}
                <ul>
                  <li><kbd>Ctrl</kbd>+<kbd>S</kbd> : enregistrer le fichier ouvert</li>
                  <li><kbd>Ctrl</kbd>+<kbd>Maj</kbd>+<kbd>S</kbd> : enregistrer tous les fichiers modifiés (10 maximum)</li>
                  <li><kbd>Ctrl</kbd>+<kbd>P</kbd> : ouvrir rapidement un fichier du dépôt</li>
                  <li><kbd>Ctrl</kbd>+<kbd>G</kbd> : aller à une ligne ou une colonne</li>
                  <li><kbd>Ctrl</kbd>+<kbd>Tab</kbd> : fichier suivant · avec <kbd>Maj</kbd> : précédent</li>
                  <li><kbd>Ctrl</kbd>+<kbd>F</kbd> : rechercher ou remplacer dans le fichier</li>
                  <li><kbd>Alt</kbd>+<kbd>Z</kbd> : activer ou désactiver le retour à la ligne</li>
                  <li><kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>−</kbd> : agrandir ou réduire le texte · <kbd>Ctrl</kbd>+<kbd>0</kbd> : réinitialiser</li>
                  <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> : annuler · <kbd>Ctrl</kbd>+<kbd>Y</kbd> : rétablir</li>
                  <li>Annuler les modifications : restaurer le fichier ouvert à sa version d’origine</li>
                  <li><kbd>Ctrl</kbd>+<kbd>W</kbd> : fermer l’onglet actif</li>
                </ul>
              </div>
            )}
          </section>

          {assistantOuvert && (
            <>
              <div
                className={styles.separateurPanneau}
                role="separator"
                aria-label="Redimensionner le panneau latéral"
                aria-orientation="vertical"
                aria-valuemin={320}
                aria-valuemax={620}
                aria-valuenow={largeurPanneau}
                tabIndex={0}
                onPointerDown={redimensionnerPanneau}
                onPointerMove={deplacerSeparateurPanneau}
                onKeyDown={ajusterPanneau}
              />
              <aside
                id="assistant-code-panel"
                className={styles.panneauLateral}
                aria-label="Panneau latéral de l’éditeur">
                <div className={styles.panneauOnglets} role="tablist" aria-label="Sections du panneau latéral">
                  <button
                    type="button"
                    aria-pressed={ongletPanneau === "assistant"}
                    data-actif={ongletPanneau === "assistant" ? "true" : undefined}
                    onClick={() => setOngletPanneau("assistant")}>
                    Assistant
                  </button>
                  <button
                    type="button"
                    aria-pressed={ongletPanneau === "github"}
                    data-actif={ongletPanneau === "github" ? "true" : undefined}
                    onClick={() => setOngletPanneau("github")}>
                    Pull requests
                  </button>
                  <button
                    type="button"
                    aria-pressed={ongletPanneau === "vercel"}
                    data-actif={ongletPanneau === "vercel" ? "true" : undefined}
                    onClick={() => setOngletPanneau("vercel")}>
                    Déploiements
                  </button>
                  <button
                    type="button"
                    className={styles.fermerPanneau}
                    onClick={() => setAssistantOuvert(false)}
                    aria-label="Masquer le panneau latéral">
                    ×
                  </button>
                </div>

                <div className={styles.panneauContenu}>
                  {ongletPanneau === "assistant" && (
                    <section className={styles.panneauSection} aria-label="Assistant IA">
                      <div className={styles.assistantEntete}>
                        <div>
                          <strong>Assistant IA</strong>
                          <p>
                            Par défaut, l’assistant peut explorer tout le dépôt et proposer des changements sur plusieurs fichiers.
                            Chaque lot est limité à 10 fichiers; vérifiez l’aperçu avant de l’appliquer au brouillon.
                          </p>
                        </div>
                      </div>
                      {annulationIA && (
                        <div className={styles.assistantActionsCourtes}>
                          <button
                            type="button"
                            className={styles.boutonRecherche}
                            onClick={annulerDernierLotIA}
                            disabled={!annulationIAValide}>
                            Annuler le dernier lot IA
                          </button>
                          {!annulationIAValide && (
                            <span className={styles.assistantIndisponible} role="status">
                              Annulation désactivée : la branche ou les fichiers appliqués ont changé ou été enregistrés.
                            </span>
                          )}
                        </div>
                      )}
                      {fournisseursIA.length > 0 ? (
                        <>
                          <label className={styles.assistantChamp}>
                            <span>Fournisseur</span>
                            <select
                              value={fournisseurIA}
                              onChange={(event) => {
                                setFournisseurIA(event.target.value);
                                setPropositionIA(null);
                              }}>
                              {fournisseursIA.map((fournisseur) => (
                                <option key={fournisseur.id} value={fournisseur.id}>
                                  {fournisseur.label} · {fournisseur.model}
                                  {fournisseur.configured ? " (configuré)" : " (non configuré côté serveur)"}
                                </option>
                              ))}
                            </select>
                          </label>
                          {fournisseurActifIA && !fournisseurActifIA.configured ? (
                            <p className={styles.assistantIndisponible} role="status">
                              Configurez la clé de {fournisseurActifIA.label} dans les variables serveur
                              (MGS_ANTHROPIC_API_KEY ou MGS_GEMINI_API_KEY), puis rechargez l’éditeur.
                            </p>
                          ) : null}
                          <div className={styles.contexteIA}>
                            <span>{compter(onglets.length, "fichier ouvert en contexte", "fichiers ouverts en contexte")}</span>
                            <label className={styles.caseDepot}>
                              <input
                                type="checkbox"
                                checked={porteeIA === "repository"}
                                onChange={(event) => setPorteeIA(event.target.checked ? "repository" : "selection")}
                              />
                              Analyser tout le dépôt
                            </label>
                          </div>
                          {onglets.length > 0 && (
                            <ul className={styles.pucesContexte} aria-label="Fichiers joints à la demande">
                              {onglets.slice(0, 8).map((onglet) => (
                                <li key={onglet.path} title={onglet.path}>
                                  {nomCourt(onglet.path)}
                                  {onglet.secretsMasked > 0 ? " · secret masqué" : ""}
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className={styles.filIA} role="log" aria-live="polite">
                            {messagesIA.length === 0 && (
                              <p className={styles.vide}>
                                Demandez une explication, une correction ou une fonctionnalité. L’assistant lit le code
                                réel du dépôt avant de proposer des modifications.
                              </p>
                            )}
                            {messagesIA.map((message, index) => (
                              <article
                                key={`${message.role}-${index}`}
                                className={message.role === "user" ? styles.messageUtilisateur : styles.messageAssistant}>
                                <span>{message.role === "user" ? "Vous" : "Assistant"}</span>
                                <p>{message.content}</p>
                              </article>
                            ))}
                          </div>
                          {propositionIA ? (
                            <div className={styles.propositionIA}>
                              <div className={styles.apercuEntete}>
                                <div>
                                  <strong>Proposition · {propositionIA.provider}</strong>
                                  <span>
                                    {propositionIA.model} ·{" "}
                                    {compter(propositionIA.edits.length, "fichier", "fichiers")} ·{" "}
                                    {compter(propositionIA.fichiersLus.length, "fichier lu", "fichiers lus")}
                                  </span>
                                </div>
                                <div className={styles.assistantActionsCourtes}>
                                  <button
                                    type="button"
                                    className={styles.boutonRecherche}
                                    onClick={() => setPropositionIA(null)}>
                                    Ignorer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void appliquerPropositionIA()}
                                    disabled={!peutModifier || propositionPerimee || propositionIA.edits.length === 0}>
                                    Appliquer au brouillon
                                  </button>
                                </div>
                              </div>
                              {propositionPerimee ? (
                                <p className={styles.assistantIndisponible} role="alert">
                                  Le fichier, la branche ou vos modifications ont changé depuis cette proposition.
                                  Générez-en une nouvelle avant de l’appliquer.
                                </p>
                              ) : null}
                              {propositionIA.avertissements.length > 0 && (
                                <ul className={styles.avertissementsIA}>
                                  {propositionIA.avertissements.map((avertissement, index) => (
                                    <li key={index}>{avertissement}</li>
                                  ))}
                                </ul>
                              )}
                              <div className={styles.editsIA}>
                                {propositionIA.edits.map((edit) => (
                                  <details key={edit.path} className={styles.editIA} open={propositionIA.edits.length === 1}>
                                    <summary>
                                      <code>{edit.path}</code>
                                      <span>{edit.exists ? "modifié" : "nouveau fichier"}</span>
                                    </summary>
                                    <div className={styles.actionEditIA}>
                                      <button
                                        type="button"
                                        className={styles.boutonRecherche}
                                        onClick={() => void appliquerEditsIA([edit])}
                                        disabled={!peutModifier || propositionPerimee}>
                                        Appliquer ce fichier
                                      </button>
                                    </div>
                                    <div className={styles.comparaisonIA}>
                                      <section>
                                        <h3>Avant</h3>
                                        <pre>{edit.original ?? "(nouveau fichier)"}</pre>
                                      </section>
                                      <section>
                                        <h3>Après · aperçu non appliqué</h3>
                                        <pre>{edit.content}</pre>
                                      </section>
                                    </div>
                                  </details>
                                ))}
                                {propositionIA.edits.length === 0 && (
                                  <p className={styles.vide}>
                                    Aucune modification proposée. La réponse complète est dans la conversation ci-dessus.
                                  </p>
                                )}
                              </div>
                            </div>
                          ) : null}
                          <label className={styles.assistantChamp}>
                            <span>Votre demande</span>
                            <textarea
                              value={instructionIA}
                              onChange={(event) => setInstructionIA(event.target.value)}
                              maxLength={8_000}
                              rows={4}
                              onKeyDown={(event) => {
                                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                                  event.preventDefault();
                                  void demanderPropositionIA();
                                }
                              }}
                              placeholder="Ex. : corrige le formulaire de contact et ajoute un message d’erreur accessible."
                            />
                          </label>
                          <div className={styles.assistantActions}>
                            <span>
                              Aucune clé API ne peut être saisie dans le navigateur. Les fichiers, l’historique et
                              l’instruction sont envoyés à{" "}
                              {fournisseurActifIA?.label ?? "ce fournisseur"}, selon ses conditions et tarifs.
                              Les fichiers contenant des secrets sont refusés. <kbd>Ctrl</kbd>+<kbd>Entrée</kbd> pour envoyer.
                            </span>
                            <button
                              type="button"
                              onClick={() => void demanderPropositionIA()}
                              disabled={
                                !peutModifier ||
                                !instructionIA.trim() ||
                                !fournisseurActifIA?.configured ||
                                generationIA ||
                                (porteeIA === "selection" && onglets.filter((onglet) => onglet.secretsMasked === 0).length === 0)
                              }>
                              {generationIA ? (
                                <>
                                  <Spinner taille={12} libelle="Analyse du dépôt en cours" />
                                  Analyse…
                                </>
                              ) : (
                                "Générer une proposition"
                              )}
                            </button>
                          </div>
                        </>
                      ) : (
                        <p className={styles.assistantIndisponible} role="status">
                          {erreurConfigurationIA ??
                            "Aucun fournisseur IA n’est configuré. Ajoutez MGS_ANTHROPIC_API_KEY ou MGS_GEMINI_API_KEY côté serveur, puis rechargez l’éditeur."}
                        </p>
                      )}
                    </section>
                  )}

                  {ongletPanneau === "github" && (
                    <section className={styles.panneauSection} aria-label="Pull requests GitHub">
                      <div className={styles.panneauEntete}>
                        <div>
                          <strong>Pull requests</strong>
                          <p>
                            {depotGitHub
                              ? `${depotGitHub.name} · ${compter(depotGitHub.pull_requests.length, "PR ouverte", "PR ouvertes")}`
                              : "Dépôt GitHub indisponible."}
                          </p>
                        </div>
                        <button type="button" className={styles.boutonRecherche} onClick={() => void actualiserIntegrations()}>
                          Actualiser
                        </button>
                      </div>
                      {depotGitHub?.pull_requests.length ? (
                        <ul className={styles.listeCartes}>
                          {depotGitHub.pull_requests.map((pull) => (
                            <li key={pull.number} className={styles.cartePr}>
                              <div className={styles.carteTexte}>
                                <a href={pull.url} target="_blank" rel="noreferrer">
                                  #{pull.number} · {pull.title}
                                </a>
                                <span>
                                  {pull.head_branch} → {pull.base_branch}
                                  {pull.draft ? " · brouillon" : ""}
                                </span>
                              </div>
                              <div className={styles.actionsCarte}>
                                <a href={pull.url} target="_blank" rel="noreferrer">Ouvrir sur GitHub</a>
                                {canMerge && !surBranchePrincipale && pullRequestBranche?.number === pull.number && (
                                  <button
                                    type="button"
                                    onClick={() => void fusionnerPullRequest()}
                                    disabled={!accesEcriturePret || fusionPr || creationPr || modifie || pull.draft || !pull.head_sha}
                                    title="Fusionner cette pull request après confirmation renforcée">
                                    {fusionPr ? "Fusion…" : "Fusionner"}
                                  </button>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.vide}>Aucune pull request ouverte sur ce dépôt.</p>
                      )}
                      <div className={styles.actionsCarte}>
                        {peutModifier && !pullRequestBranche && !surBranchePrincipale && (
                          <button type="button" onClick={() => void creerPullRequest()} disabled={creationPr || fusionPr}>
                            {creationPr ? "Ouverture…" : "Créer une pull request"}
                          </button>
                        )}
                      </div>
                    </section>
                  )}

                  {ongletPanneau === "vercel" && (
                    <section className={styles.panneauSection} aria-label="Déploiements Vercel">
                      <div className={styles.panneauEntete}>
                        <div>
                          <strong>Déploiements Vercel</strong>
                          <p>
                            {integrations?.vercel.error
                              ? integrations.vercel.error
                              : `${compter(deploiementsPanneau.length, "déploiement", "déploiements")} récents`}
                          </p>
                        </div>
                        <button type="button" className={styles.boutonRecherche} onClick={() => void actualiserIntegrations()}>
                          Actualiser
                        </button>
                      </div>
                      {deploiementsPanneau.length ? (
                        <ul className={styles.listeCartes}>
                          {deploiementsPanneau.map((deploiement) => (
                            <li key={deploiement.id} className={styles.carteDeploiement}>
                              <div className={styles.carteTexte}>
                                <strong>{libelleStatutDeploiement(deploiement.status)}</strong>
                                <span>
                                  {deploiement.branch ?? "branche inconnue"}
                                  {deploiement.created_at
                                    ? ` · ${new Date(deploiement.created_at).toLocaleString("fr-FR")}`
                                    : ""}
                                </span>
                              </div>
                              <div className={styles.actionsCarte}>
                                {deploiement.url && (
                                  <a href={deploiement.url} target="_blank" rel="noreferrer">Ouvrir</a>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className={styles.vide}>Aucun déploiement Vercel récent.</p>
                      )}
                    </section>
                  )}
                </div>
              </aside>
            </>
          )}
        </div>

        <footer className={styles.pied}>
          {fichierOuvert && (
            <div className={styles.infoCurseur} aria-label="Position et format du fichier">
              <span>Ln {positionCurseur.ligne}, Col {positionCurseur.colonne}</span>
              <span>UTF-8</span>
              <span>LF</span>
              <span>{langageFichier}</span>
            </div>
          )}
          <span className={styles.etatTravail}>
            {compter(onglets.length, "fichier ouvert", "fichiers ouverts")} · {compter(ongletsModifies.length, "modification non enregistrée", "modifications non enregistrées")}
            {ongletsModifies.length > FICHIERS_ENREGISTREMENT_MAX
              ? ` · enregistrez au maximum ${FICHIERS_ENREGISTREMENT_MAX} fichiers à la fois`
              : ""}
          </span>
          <span>
            {integrations?.github.error ?? integrations?.vercel.error ?? ""}
          </span>
          <span>
            {integrations?.github.repository?.pull_requests.length
              ? compter(integrations.github.repository.pull_requests.length, "pull request ouverte", "pull requests ouvertes")
              : "Aucune pull request ouverte"}
          </span>
        </footer>
      </div>
      {dialogueNouveauFichier && (
        <div className={styles.voileDialogue} onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setDialogueNouveauFichier(false);
            setFichierSourceDuplique(null);
          }
        }}>
          <section
            className={styles.dialogue}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titre-nouveau-fichier">
            <form onSubmit={creerFichier}>
              <h3 id="titre-nouveau-fichier">{fichierSourceDuplique ? "Dupliquer un fichier" : "Nouveau fichier"}</h3>
              <label htmlFor="chemin-nouveau-fichier">Nom ou chemin du fichier</label>
              <input
                ref={nouveauFichierRef}
                id="chemin-nouveau-fichier"
                type="text"
                value={cheminNouveauFichier}
                onChange={(event) => setCheminNouveauFichier(event.target.value)}
                maxLength={1_500}
                placeholder="src/mon-fichier.tsx"
                autoComplete="off"
                spellCheck={false}
              />
              <p>
                {fichierSourceDuplique
                  ? "Le contenu actuel sera copié dans un nouveau brouillon; le fichier source ne sera pas modifié."
                  : "Le fichier sera ajouté comme brouillon sur la branche de développement."}
              </p>
              <div className={styles.actionsDialogue}>
                <button type="button" onClick={() => {
                  setDialogueNouveauFichier(false);
                  setFichierSourceDuplique(null);
                }}>Annuler</button>
                <button type="submit" disabled={!cheminNouveauFichier.trim()}>
                  {fichierSourceDuplique ? "Créer la copie" : "Créer le fichier"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {dialogueDepotOuvert && (
        <div className={styles.voileDialogue} onMouseDown={(event) => {
          if (event.target === event.currentTarget && !liaisonDepotGitHub) setDialogueDepotOuvert(false);
        }}>
          <section
            className={styles.dialogue}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titre-ajout-depot">
            <h3 id="titre-ajout-depot">Ajouter un dépôt GitHub</h3>
            <p>
              Sélectionnez un compte connecté visible et un dépôt auquel il a accès. Aucun dépôt ni compte ne sera créé.
              Le projet Vercel associé au site ne sera pas modifié.
            </p>
            {chargementComptesGitHub ? (
              <p role="status">Chargement des comptes GitHub accessibles…</p>
            ) : comptesGitHub.length === 0 ? (
              <p>Aucun compte GitHub connecté ou partagé n’est accessible. Ajoutez ou faites partager un compte depuis la gestion des comptes fournisseurs.</p>
            ) : (
              <>
                <label htmlFor="compte-github-choix">Compte GitHub</label>
                <select
                  id="compte-github-choix"
                  value={compteGitHubSelectionne}
                  onChange={(event) => {
                    setCompteGitHubSelectionne(event.target.value);
                    setPageDepotsGitHub(1);
                  }}
                  disabled={chargementDepotsGitHub || liaisonDepotGitHub}>
                  {comptesGitHub.map((compte) => (
                    <option key={compte.id} value={compte.id}>
                      {compte.account_name || compte.account_login} · @{compte.account_login}
                    </option>
                  ))}
                </select>
                {chargementDepotsGitHub ? (
                  <p role="status">Chargement des dépôts accessibles…</p>
                ) : depotsGitHub.length === 0 ? (
                  <p>Aucun dépôt accessible n’a été détecté pour ce compte.</p>
                ) : (
                  <>
                    <label htmlFor="depot-github-choix">Dépôt existant</label>
                    <select
                      id="depot-github-choix"
                      value={depotGitHubSelectionne}
                      onChange={(event) => setDepotGitHubSelectionne(event.target.value)}
                      disabled={liaisonDepotGitHub}>
                      <option value="">Choisir un dépôt…</option>
                      {depotsGitHub.map((depot) => (
                        <option key={depot.full_name} value={depot.full_name}>
                          {depot.full_name}{depot.private ? " · privé" : " · public"}{depot.archived ? " · archivé" : ""}
                        </option>
                      ))}
                    </select>
                    {pageSuivanteDepotsGitHub !== null && (
                      <button
                        type="button"
                        className={styles.pageSuivanteDepot}
                        onClick={() => setPageDepotsGitHub(pageSuivanteDepotsGitHub)}
                        disabled={chargementDepotsGitHub || liaisonDepotGitHub}>
                        Charger la page suivante des dépôts
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            {erreurChoixDepotGitHub && <p className={styles.erreurDepot} role="alert">{erreurChoixDepotGitHub}</p>}
            <div className={styles.actionsDialogue}>
              <button
                type="button"
                onClick={() => setDialogueDepotOuvert(false)}
                disabled={liaisonDepotGitHub}>
                Annuler
              </button>
              {comptesGitHub.length > 0 && (
                <button
                  type="button"
                  onClick={() => void lierDepotSelectionne()}
                  disabled={
                    !depotGitHubSelectionne ||
                    !liaisonGitHub ||
                    liaisonDepotGitHub ||
                    chargementDepotsGitHub ||
                    !accesEcriturePret
                  }>
                  {liaisonDepotGitHub ? "Vérification et rattachement…" : "Ajouter le dépôt"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
      {paletteOuverte && (
        <div className={styles.voilePalette} onMouseDown={(event) => {
          if (event.target === event.currentTarget) setPaletteOuverte(false);
        }}>
          <section className={styles.palette} aria-label={typePalette === "commandes" ? "Palette de commandes" : "Ouvrir un fichier"}>
            <input
              ref={rechercheRapideRef}
              type="search"
              value={rechercheRapide}
              onChange={(event) => {
                setRechercheRapide(event.target.value);
                setResultatActif(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" && nombreResultatsPalette) {
                  event.preventDefault();
                  setResultatActif((index) => (index + 1) % nombreResultatsPalette);
                } else if (event.key === "ArrowUp" && nombreResultatsPalette) {
                  event.preventDefault();
                  setResultatActif((index) => (index - 1 + nombreResultatsPalette) % nombreResultatsPalette);
                } else if (event.key === "Enter" && nombreResultatsPalette) {
                  event.preventDefault();
                  ouvrirResultatPalette(resultatActif);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setPaletteOuverte(false);
                }
              }}
              placeholder={typePalette === "commandes" ? "Rechercher une commande…" : "Nom du fichier…"}
              aria-label={typePalette === "commandes" ? "Rechercher une commande" : "Chercher un fichier dans le dépôt"}
              aria-controls={typePalette === "commandes" ? "liste-commandes-editeur" : "liste-resultats-fichiers"}
              aria-activedescendant={nombreResultatsPalette
                ? `${typePalette === "commandes" ? "commande-editeur" : "fichier-rapide"}-${resultatActif}`
                : undefined}
            />
            {typePalette === "commandes" ? (
              <ul id="liste-commandes-editeur" className={styles.resultatsRapides} role="listbox">
                {resultatsCommandes.map((commande, index) => (
                  <li key={commande.nom}>
                    <button
                      id={`commande-editeur-${index}`}
                      type="button"
                      role="option"
                      aria-selected={index === resultatActif}
                      aria-disabled={!commande.disponible}
                      data-actif={index === resultatActif ? "true" : undefined}
                      onMouseEnter={() => setResultatActif(index)}
                      onClick={() => executerCommandeRapide(index)}
                      disabled={!commande.disponible}>
                      <strong>{commande.nom}</strong>
                      <span>{commande.groupe}{commande.raccourci ? ` · ${commande.raccourci}` : ""}</span>
                    </button>
                  </li>
                ))}
                {resultatsCommandes.length === 0 && <li className={styles.vide}>Aucune commande correspondante.</li>}
              </ul>
            ) : (
              <ul id="liste-resultats-fichiers" className={styles.resultatsRapides} role="listbox">
                {resultatsRapides.map(({ path }, index) => (
                  <li key={path}>
                    <button
                      id={`fichier-rapide-${index}`}
                      type="button"
                      role="option"
                      aria-selected={index === resultatActif}
                      data-actif={index === resultatActif ? "true" : undefined}
                      onMouseEnter={() => setResultatActif(index)}
                      onClick={() => ouvrirResultatRapide(path)}>
                      <strong>{nomCourt(path)}</strong>
                      <span>{path}</span>
                    </button>
                  </li>
                ))}
                {chargementFichiers && (
                  <li className={styles.vide}>
                    <ChargementConsole variante="mini" titre="Chargement des fichiers" />
                  </li>
                )}
                {!chargementFichiers && resultatsRapides.length === 0 && (
                  <li className={styles.vide}>
                    {fichiersDepot.length === 0 ? "Aucun fichier disponible." : "Aucun fichier correspondant."}
                  </li>
                )}
              </ul>
            )}
            {typePalette === "fichiers" && listeFichiersCoupee && (
              <p className={styles.vide}>Résultats limités aux 1 000 premiers fichiers.</p>
            )}
          </section>
        </div>
      )}
    </div>,
    document.body,
  );
}
