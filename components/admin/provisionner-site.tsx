"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { nomProjetSite, slugifierSite } from "@/lib/site-naming";
import { actualiserAdresseVercelPourNom } from "@/lib/site-provision-policy";
import type { ModuleCms } from "@/lib/agency-shared-contract";

import { ChargementConsole, EtatVide, Spinner } from "@/components/ui";
import { estAnnulationStepUp, fetchAvecReauthentification } from "./reauthentification";
import type { DemandeConfirmation } from "./etats";
import styles from "./provisionner-modal.module.css";

type TypeSite = "boutique" | "vitrine" | "application" | "custom";
type CapacitesCms = {
  modules: ModuleCms[];
  limits: Partial<Record<"pages" | "produits" | "medias_mo", number>>;
  reviewRequired: boolean;
  reason?: "UNKNOWN_SITE_TYPE" | "PLAN_REQUIRED" | "PLAN_INACTIVE" | "INVALID_ENTITLEMENTS";
};
type CmsProvisionne = {
  siteId: string;
  siteType: TypeSite;
  planId: string;
  capabilities: CapacitesCms | null;
  erreurCapacites: string | null;
};
type FiltreModele = "tous" | "web" | "mobile";
type LangageApplication = "flutter" | "react_native_expo" | "kotlin" | "swift" | "other";
type Plan = {
  id: string;
  name: string;
  price_cents: number;
  setup_price_cents: number | null;
  currency: string;
  billing_interval: "month" | "year";
  compatible_site_types: TypeSite[];
};
type Credential = {
  key: string;
  secret: string;
  site_id: string;
};
type Deploiement = {
  github_repository: string;
  vercel_project: string | null;
  website_url: string | null;
  invitation_sent?: boolean;
  deployment_status: "queued" | "ready" | "error" | null;
  deployment_id?: string | null;
  avertissement?: string | null;
  via_projet_existant?: boolean;
};
type EtatDeploiement = {
  deployment_status: "queued" | "ready" | "error" | null;
  deployment_id: string | null;
  deployment_updated_at: string | null;
  deployment_url: string | null;
  vercel_configured: boolean;
  source: "base" | "vercel" | string;
  synchronise: boolean;
  checked_at: string;
};
type AccesClient = { email: string; invitation_sent: boolean; existing_account: boolean };
type CompteGitHub = { id: string; account_login: string; account_name: string | null };
type DepotGitHubDisponible = {
  id: number;
  full_name: string;
  private: boolean;
  archived: boolean;
  default_branch: string | null;
  pushed_at: string | null;
  site_associe: boolean;
};
type AnalyseDepotCheck = { libelle: string; ok: boolean; detail: string | null };
type AnalyseDepotTypeSite = { valeur: TypeSite | null; raison: string | null };
type AnalyseDepotRapport = {
  checks: AnalyseDepotCheck[];
  administrateur: { emails: string[]; source: string | null };
  vercel: {
    statut: "lie" | "absent" | "non_verifie";
    projet: { id: string; nom: string; url: string | null } | null;
    raison: string | null;
  };
  typeSite: AnalyseDepotTypeSite;
};

type Props = {
  ouvert?: boolean;
  modeInitial?: "nouveau" | "depot_existant";
  onFermer?: () => void;
  onProvisioned: () => void;
  confirmer: (demande: DemandeConfirmation) => void;
};

const TYPES_INFOS: { id: TypeSite; label: string; categorie: string; desc: string }[] = [
  { id: "vitrine", label: "Site vitrine", categorie: "Présentation", desc: "Marque, services et réalisations." },
  { id: "boutique", label: "Boutique en ligne", categorie: "Commerce", desc: "Catalogue ; paiement à configurer." },
  { id: "custom", label: "Plateforme sur mesure", categorie: "Sur mesure", desc: "Base pour un outil métier." },
  { id: "application", label: "Application mobile", categorie: "Mobile", desc: "Base Expo ; autres langages à initialiser." },
];
const LIBELLES_MODULES_CMS: Record<ModuleCms, string> = {
  pages: "Pages",
  seo: "Référencement",
  medias: "Médias",
  catalogue: "Catalogue",
  commandes: "Commandes",
  reglages_boutique: "Réglages de boutique",
  reglages_application: "Réglages d’application",
};
const FILTRES_MODELES: { id: FiltreModele; label: string }[] = [
  { id: "tous", label: "Tous" },
  { id: "web", label: "Web" },
  { id: "mobile", label: "Mobile" },
];

const LANGAGES_APPLICATIONS: { id: LangageApplication; label: string }[] = [
  { id: "flutter", label: "Flutter (Dart)" },
  { id: "react_native_expo", label: "React Native (Expo)" },
  { id: "kotlin", label: "Kotlin (Android)" },
  { id: "swift", label: "Swift (iOS)" },
  { id: "other", label: "Autre langage" },
];

/** Selecteur des elements focalisables, aligne sur le dialogue de code personnel. */
const SELECTEUR_FOCUS_PROVISION = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return typeof valeur === "object" && valeur !== null;
}

function chaineOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur : null;
}

function validerCapacitesCms(valeur: unknown): CapacitesCms | null {
  if (!estObjet(valeur) || !Array.isArray(valeur.modules) || typeof valeur.reviewRequired !== "boolean") return null;
  const modulesPermis = Object.keys(LIBELLES_MODULES_CMS) as ModuleCms[];
  if (!valeur.modules.every((module): module is ModuleCms =>
    typeof module === "string" && modulesPermis.includes(module as ModuleCms))) {
    return null;
  }
  if (!estObjet(valeur.limits)) return null;
  const limits: CapacitesCms["limits"] = {};
  for (const [cle, limite] of Object.entries(valeur.limits)) {
    if (
      cle !== "pages" && cle !== "produits" && cle !== "medias_mo" ||
      typeof limite !== "number" || !Number.isFinite(limite) || limite < 0
    ) {
      return null;
    }
    limits[cle] = limite;
  }
  const reason = valeur.reason;
  if (
    reason !== undefined &&
    reason !== "UNKNOWN_SITE_TYPE" &&
    reason !== "PLAN_REQUIRED" &&
    reason !== "PLAN_INACTIVE" &&
    reason !== "INVALID_ENTITLEMENTS"
  ) {
    return null;
  }
  return {
    modules: valeur.modules,
    limits,
    reviewRequired: valeur.reviewRequired,
    ...(reason ? { reason } : {}),
  };
}

/**
 * Traduit la reponse du endpoint d'analyse du depot en rapport exploitable.
 *
 * Le contrat JSON est ecrase ici : la branche n'est pas encore fusionnee,
 * donc une reponse inattendue doit produire une erreur sobre plutot qu'un
 * panneau qui affiche n'importe quoi. `type_site` est additif : son absence
 * degrade en valeur null sans invalider le rapport.
 */
function validerAnalyseDepot(data: unknown): AnalyseDepotRapport | null {
  if (!estObjet(data) || !Array.isArray(data.checks)) return null;
  const checks: AnalyseDepotCheck[] = [];
  for (const item of data.checks) {
    if (!estObjet(item)) return null;
    if (typeof item.libelle !== "string" || typeof item.ok !== "boolean") return null;
    checks.push({
      libelle: item.libelle,
      ok: item.ok,
      detail: chaineOuNull(item.detail),
    });
  }
  const administrateurBrut = estObjet(data.administrateur) ? data.administrateur : null;
  const emails = Array.isArray(administrateurBrut?.emails)
    ? administrateurBrut.emails.filter(
      (email): email is string => typeof email === "string" && email.trim().length > 0,
    )
    : [];
  const source = chaineOuNull(administrateurBrut?.source);
  // type_site est additif : une reponse sans ce champ (deploiement anterieur)
  // degrade en valeur null sans faire echouer le rapport.
  const typeSiteBrut = estObjet(data.type_site) ? data.type_site : null;
  const valeurTypeSiteBrute = typeSiteBrut?.valeur;
  const typeSite: AnalyseDepotTypeSite = {
    valeur: valeurTypeSiteBrute === "boutique"
      || valeurTypeSiteBrute === "vitrine"
      || valeurTypeSiteBrute === "application"
      || valeurTypeSiteBrute === "custom"
      ? valeurTypeSiteBrute
      : null,
    raison: chaineOuNull(typeSiteBrut?.raison),
  };
  const vercelBrut = estObjet(data.vercel) ? data.vercel : null;
  const statut = vercelBrut?.statut;
  if (statut !== "lie" && statut !== "absent" && statut !== "non_verifie") return null;
  const projetBrut = estObjet(vercelBrut?.projet) ? vercelBrut.projet : null;
  const projet = projetBrut && typeof projetBrut.id === "string" && typeof projetBrut.nom === "string"
    ? { id: projetBrut.id, nom: projetBrut.nom, url: chaineOuNull(projetBrut.url) }
    : null;
  return {
    checks,
    administrateur: { emails, source },
    vercel: { statut, projet, raison: chaineOuNull(vercelBrut?.raison) },
    typeSite,
  };
}

export function ProvisionnerSite({
  ouvert = false,
  modeInitial = "nouveau",
  onFermer,
  onProvisioned,
  confirmer: _confirmer,
}: Props) {
  const [ouvertLocal, setOuvertLocal] = useState(ouvert);
  const formulaireOuvert = onFermer ? ouvert : ouvertLocal;
  const [name, setName] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  /* `siteUrlTouche` retrace que l'humain a tape dans le champ ;
     `siteUrlAuto` retient ce que nous avons nous-memes rempli, pour le
     retirer s'il n'est plus pertinent (nouveau deport sans projet lie). */
  const [siteUrlTouche, setSiteUrlTouche] = useState(false);
  const [siteUrlAuto, setSiteUrlAuto] = useState<string | null>(null);
  const [slug, setSlug] = useState("");
  const [identifiantClientPersonnalise, setIdentifiantClientPersonnalise] = useState(false);
  const [siteType, setSiteType] = useState<TypeSite>("boutique");
  const [filtreModele, setFiltreModele] = useState<FiltreModele>("tous");
  const [langageApplication, setLangageApplication] = useState<LangageApplication>("flutter");
  const [autreLangage, setAutreLangage] = useState("");
  const [planId, setPlanId] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [adminEmail, setAdminEmail] = useState("");
  const [creerDepotGithub, setCreerDepotGithub] = useState(true);
  const [deployerSurVercel, setDeployerSurVercel] = useState(true);
  const [depotGithubExistant, setDepotGithubExistant] = useState("");
  const [comptesGitHub, setComptesGitHub] = useState<CompteGitHub[]>([]);
  const [compteGitHubSelectionne, setCompteGitHubSelectionne] = useState("");
  const [chargementComptesGitHub, setChargementComptesGitHub] = useState(true);
  const [erreurComptesGitHub, setErreurComptesGitHub] = useState<string | null>(null);
  const [depotsGitHubDisponibles, setDepotsGitHubDisponibles] = useState<DepotGitHubDisponible[]>([]);
  const [rechercheDepotGitHub, setRechercheDepotGitHub] = useState("");
  const [pageDepotGitHub, setPageDepotGitHub] = useState(1);
  const [pageSuivanteDepotGitHub, setPageSuivanteDepotGitHub] = useState<number | null>(null);
  const [cleDepotsGitHubCharges, setCleDepotsGitHubCharges] = useState<string | null>(null);
  const [revisionChargementDepots, setRevisionChargementDepots] = useState(0);
  const [erreurDepotsGitHub, setErreurDepotsGitHub] = useState<string | null>(null);
  // Comptes GitHub/Vercel personnels de l'administrateur connecte, lus a
  // l'ouverture : quand ils existent, le projet peut etre publie chez lui.
  const [mesComptes, setMesComptes] = useState<{ github: string | null; vercel: string | null; unique: boolean } | null>(null);
  const [publierSurMesComptes, setPublierSurMesComptes] = useState(true);
  const [erreurPlans, setErreurPlans] = useState<string | null>(null);
  const [plansChargees, setPlansChargees] = useState(false);

  // États du flux
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [credential, setCredential] = useState<Credential | null>(null);
  const [cmsProvisionne, setCmsProvisionne] = useState<CmsProvisionne | null>(null);
  const [accesClient, setAccesClient] = useState<AccesClient | null>(null);
  const [deploiement, setDeploiement] = useState<Deploiement | null>(null);
  const [deploiementDemande, setDeploiementDemande] = useState(false);
  const [avertissement, setAvertissement] = useState<string | null>(null);
  const [etatDeploiement, setEtatDeploiement] = useState<EtatDeploiement | null>(null);
  const [verificationEtat, setVerificationEtat] = useState(false);
  const [derniereVerification, setDerniereVerification] = useState<Date | null>(null);
  const [erreurVerification, setErreurVerification] = useState<string | null>(null);
  const [suggestionsNom, setSuggestionsNom] = useState<string[]>([]);
  // 409 « dépôt déjà associé » : l'id du site existant, pour une reprise rapide.
  const [reposAssezSite, setReposAssezSite] = useState<string | null>(null);
  const [secondesEcoulees, setSecondesEcoulees] = useState(0);
  const [copied, setCopied] = useState(false);
  const [depotGitHubRattache, setDepotGitHubRattache] = useState<string | null>(null);
  // Analyse du depot : uniquement en modeDepotExistant, remise a zero des que
  // le depot change. Le compteur de requete carte les reponses perimees.
  const [analyseDepot, setAnalyseDepot] = useState<AnalyseDepotRapport | null>(null);
  const [analyseEnCours, setAnalyseEnCours] = useState(false);
  const [analyseErreur, setAnalyseErreur] = useState<string | null>(null);
  const [utiliserAdminDetecte, setUtiliserAdminDetecte] = useState(false);
  // Case « Relier automatiquement au projet Vercel » : cochee par defaut des
  // que l'analyse trouve un projet lie au depot (repo == linked project).
  const [relierProjetVercel, setRelierProjetVercel] = useState(false);
  const analyseRequeteRef = useRef(0);
  const plansEnCours = formulaireOuvert && !plansChargees && !erreurPlans;
  const modeDepotExistant = modeInitial === "depot_existant";
  const cleDepotGitHubAttendue = compteGitHubSelectionne
    ? `${compteGitHubSelectionne}:${pageDepotGitHub}:${revisionChargementDepots}`
    : null;
  const chargementDepotsGitHub = Boolean(
    modeDepotExistant &&
    cleDepotGitHubAttendue &&
    cleDepotsGitHubCharges !== cleDepotGitHubAttendue,
  );
  const depotsGitHubFiltres = useMemo(() => {
    const terme = rechercheDepotGitHub.trim().toLocaleLowerCase("fr-FR");
    return depotsGitHubDisponibles.filter((depot) =>
      depot.full_name.toLocaleLowerCase("fr-FR").includes(terme),
    );
  }, [depotsGitHubDisponibles, rechercheDepotGitHub]);
  const vercelApplicable = !modeDepotExistant && siteType !== "application" && deployerSurVercel;
  const automatisationDemandee = !modeDepotExistant && (creerDepotGithub || vercelApplicable);
  const statutAffiche = etatDeploiement?.deployment_status ?? deploiement?.deployment_status ?? null;
  const pollingActif = Boolean(
    credential?.site_id &&
    deploiement &&
    deploiement.vercel_project &&
    !deploiement.via_projet_existant &&
    statutAffiche !== "ready" &&
    statutAffiche !== "error" &&
    etatDeploiement?.vercel_configured !== false,
  );
  const modalRef = useRef<HTMLDivElement>(null);
  const onProvisionedRef = useRef(onProvisioned);
  const statutPrecedent = useRef<"queued" | "ready" | "error" | null>(null);
  // `reinitialiser` change a chaque render (il capture `busy`) : la reference
  // permet au listener clavier enregistre une fois de toujours appeler la
  // derniere version, comme le faisait le onCancel du <dialog> natif.
  const reinitialiserRef = useRef(reinitialiser);

  // Ancienne boite <dialog> native : en top layer, elle passait au-dessus du
  // code personnel (étape DialogPhraseSecurite, z-index 1400). Le portail
  // reste sous le step-up (z-index 1200) et reproduit ce que le natif assurait :
  // focus sur la boite a l'ouverture, Échap ferme (ancien onCancel), Tab boucle
  // dans la boite, et le focus revient au declencheur a la fermeture. Si le
  // step-up est ouvert par-dessus, il garde le clavier (comme le tiroir).
  useEffect(() => {
    if (!formulaireOuvert) return;
    const boite = modalRef.current;
    if (!boite) return;
    const declencheur = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    boite.focus();

    function auDessus(): boolean {
      const courante = modalRef.current;
      if (!courante) return false;
      const rect = courante.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      for (const couche of document.elementsFromPoint(x, y)) {
        const modale = couche.closest('[aria-modal="true"]');
        if (modale) return modale === courante;
      }
      return false;
    }

    function surTouche(evenement: KeyboardEvent) {
      if (!auDessus()) return;
      if (evenement.key === "Escape") {
        // Comme le natif : Échap appelle reinitialiser (ferme + remet a zero),
        // qui se neutralise lui-meme quand busy vaut vrai.
        evenement.preventDefault();
        reinitialiserRef.current();
        return;
      }
      if (evenement.key !== "Tab") return;
      const courante = modalRef.current;
      if (!courante) return;
      const focalisables = Array.from(courante.querySelectorAll<HTMLElement>(SELECTEUR_FOCUS_PROVISION))
        .filter((element) => element.tabIndex >= 0
          && !element.closest('[aria-hidden="true"]')
          && element.getClientRects().length > 0);
      if (focalisables.length === 0) {
        evenement.preventDefault();
        courante.focus();
        return;
      }
      const premier = focalisables[0];
      const dernier = focalisables[focalisables.length - 1];
      const actif = document.activeElement;
      if (!courante.contains(actif)) {
        evenement.preventDefault();
        premier.focus();
      } else if (evenement.shiftKey && (actif === premier || actif === courante)) {
        evenement.preventDefault();
        dernier.focus();
      } else if (!evenement.shiftKey && (actif === dernier || actif === courante)) {
        evenement.preventDefault();
        premier.focus();
      }
    }

    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("keydown", surTouche);
      if (declencheur && declencheur.isConnected) declencheur.focus();
    };
  }, [formulaireOuvert]);

  // Charger les forfaits à l’ouverture et rendre l’échec réessayable.
  useEffect(() => {
    if (!formulaireOuvert || plansChargees || erreurPlans) return;
    let actif = true;
    const controleur = new AbortController();

    void (async () => {
      try {
        const response = await fetch("/api/admin/sites/provision", {
          cache: "no-store",
          signal: controleur.signal,
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "Le catalogue des forfaits ne peut pas être chargé.",
          );
        }
        if (!Array.isArray(data?.plans)) {
          throw new Error("La réponse du catalogue des forfaits est invalide.");
        }
        if (actif) {
          setPlans(data.plans as Plan[]);
          setPlansChargees(true);
        }
      } catch (cause) {
        if (actif && !(cause instanceof DOMException && cause.name === "AbortError")) {
          setErreurPlans(cause instanceof Error ? cause.message : "Le catalogue des forfaits ne peut pas être chargé.");
        }
      }
    })();

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [erreurPlans, formulaireOuvert, plansChargees]);

  useEffect(() => {
    if (!formulaireOuvert) return;
    let actif = true;
    const controleur = new AbortController();
    void fetch("/api/admin/development/comptes", { cache: "no-store", signal: controleur.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null) as {
          mode?: { mode?: string };
          comptes?: {
            id?: string;
            mine?: boolean;
            unique?: boolean;
            desactive?: boolean;
            shared?: boolean;
            provider?: string;
            account_login?: string;
            account_name?: string | null;
            team_slug?: string | null;
          }[];
          error?: string;
        } | null;
        if (!actif) return;
        if (!response.ok || !Array.isArray(data?.comptes)) {
          throw new Error(typeof data?.error === "string" ? data.error : "Les comptes fournisseurs sont illisibles.");
        }
        // Mode unique : le serveur publie toujours sur le compte designe.
        const unique = data.mode?.mode === "unique";
        const miens = data.comptes.filter((compte) => unique ? compte.unique : compte.mine && !compte.desactive);
        const github = miens.find((compte) => compte.provider === "github");
        const vercel = miens.find((compte) => compte.provider === "vercel");
        const comptesGitHubDisponibles = data.comptes
          .filter((compte) =>
            compte.provider === "github" &&
            !compte.desactive &&
            (unique ? compte.unique : compte.mine || compte.shared) &&
            typeof compte.id === "string" &&
            typeof compte.account_login === "string",
          )
          .map((compte) => ({
            id: compte.id as string,
            account_login: compte.account_login as string,
            account_name: typeof compte.account_name === "string" ? compte.account_name : null,
          }));
        setComptesGitHub(comptesGitHubDisponibles);
        setCompteGitHubSelectionne((precedent) =>
          comptesGitHubDisponibles.some((compte) => compte.id === precedent)
            ? precedent
            : comptesGitHubDisponibles[0]?.id ?? "",
        );
        setMesComptes({
          github: github?.account_login ?? null,
          vercel: vercel ? vercel.team_slug ?? vercel.account_login ?? null : null,
          unique,
        });
      })
      .catch((cause) => {
        if (actif && !(cause instanceof DOMException && cause.name === "AbortError")) {
          setErreurComptesGitHub(cause instanceof Error ? cause.message : "Les comptes fournisseurs sont illisibles.");
        }
      })
      .finally(() => {
        if (actif) setChargementComptesGitHub(false);
      });
    return () => {
      actif = false;
      controleur.abort();
    };
  }, [formulaireOuvert]);

  useEffect(() => {
    if (!formulaireOuvert || !modeDepotExistant || !compteGitHubSelectionne) return;
    let actif = true;
    const controleur = new AbortController();
    const cleRequete = `${compteGitHubSelectionne}:${pageDepotGitHub}:${revisionChargementDepots}`;
    const params = new URLSearchParams({
      provider: "github",
      compte_id: compteGitHubSelectionne,
      inclure_non_lies: "true",
      github_page: String(pageDepotGitHub),
    });

    void fetch(`/api/admin/development/providers?${params}`, {
      cache: "no-store",
      signal: controleur.signal,
    })
      .then(async (response) => {
        const data = await response.json().catch(() => null) as {
          error?: string;
          github?: {
            items?: unknown;
            next_page?: unknown;
            error?: string | null;
          };
        } | null;
        if (!response.ok) {
          throw new Error(typeof data?.error === "string" ? data.error : "La liste des dépôts GitHub est indisponible.");
        }
        if (typeof data?.github?.error === "string") throw new Error(data.github.error);
        if (!Array.isArray(data?.github?.items)) throw new Error("La réponse des dépôts GitHub est invalide.");
        if (!actif) return;

        const depots = data.github.items.flatMap((item): DepotGitHubDisponible[] => {
          if (!item || typeof item !== "object") return [];
          const depot = item as Record<string, unknown>;
          if (
            typeof depot.id !== "number" ||
            typeof depot.full_name !== "string" ||
            typeof depot.private !== "boolean" ||
            typeof depot.archived !== "boolean" ||
            typeof depot.site_associe !== "boolean"
          ) return [];
          return [{
            id: depot.id,
            full_name: depot.full_name,
            private: depot.private,
            archived: depot.archived,
            default_branch: typeof depot.default_branch === "string" ? depot.default_branch : null,
            pushed_at: typeof depot.pushed_at === "string" ? depot.pushed_at : null,
            site_associe: depot.site_associe,
          }];
        });
        setDepotsGitHubDisponibles((precedents) => {
          if (pageDepotGitHub === 1) return depots;
          const parId = new Map(precedents.map((depot) => [depot.id, depot]));
          for (const depot of depots) parId.set(depot.id, depot);
          return [...parId.values()];
        });
        setPageSuivanteDepotGitHub(
          Number.isSafeInteger(data.github.next_page) && Number(data.github.next_page) > pageDepotGitHub
            ? Number(data.github.next_page)
            : null,
        );
        setErreurDepotsGitHub(null);
        setCleDepotsGitHubCharges(cleRequete);
      })
      .catch((cause) => {
        if (!actif || (cause instanceof DOMException && cause.name === "AbortError")) return;
        setErreurDepotsGitHub(cause instanceof Error ? cause.message : "La liste des dépôts GitHub est indisponible.");
        setCleDepotsGitHubCharges(cleRequete);
      });

    return () => {
      actif = false;
      controleur.abort();
    };
  }, [
    compteGitHubSelectionne,
    formulaireOuvert,
    modeDepotExistant,
    pageDepotGitHub,
    revisionChargementDepots,
  ]);

  // Le statut d'analyse n'a de sens que pour le dépôt sélectionné : il
  // disparaît dès que l'utilisateur en choisit un autre (ou le retire).
  // La réinitialisation vit dans les gestionnaires de sélection, pas dans un
  // effet — un setState dans un effet en cascade déclenche le guard du hook.
  const reinitialiserAnalyse = useCallback(() => {
    analyseRequeteRef.current += 1;
    setAnalyseEnCours(false);
    setAnalyseDepot(null);
    setAnalyseErreur(null);
    setUtiliserAdminDetecte(false);
    setRelierProjetVercel(false);
    if (!siteUrlTouche && siteUrlAuto) {
      setSiteUrl("");
      setSiteUrlAuto(null);
    }
  }, [siteUrlAuto, siteUrlTouche]);

  useEffect(() => {
    onProvisionedRef.current = onProvisioned;
  }, [onProvisioned]);

  useEffect(() => {
    if (!busy) return;
    const debut = Date.now();
    const minuterie = setInterval(() => {
      setSecondesEcoulees(Math.floor((Date.now() - debut) / 1000));
    }, 1000);
    return () => clearInterval(minuterie);
  }, [busy]);

  const verifierEtat = useCallback(async (siteId: string): Promise<EtatDeploiement | null> => {
    setVerificationEtat(true);
    try {
      const response = await fetch(`/api/admin/sites/${siteId}/status`, { cache: "no-store" });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        setErreurVerification("L’état du déploiement ne peut pas être vérifié pour le moment.");
        return null;
      }
      const etat = data as EtatDeploiement;
      setEtatDeploiement(etat);
      setDerniereVerification(new Date());
      setErreurVerification(null);
      if (etat.deployment_status === "ready" || etat.deployment_status === "error") {
        setDeploiement((precedent) => precedent
          ? { ...precedent, deployment_status: etat.deployment_status }
          : precedent);
        if (etat.deployment_status === "ready") setAvertissement(null);
      }
      return etat;
    } catch {
      setErreurVerification("Vercel n’est pas joignable pour le moment. Une nouvelle tentative suivra.");
      return null;
    } finally {
      setVerificationEtat(false);
    }
  }, []);

  useEffect(() => {
    const siteId = credential?.site_id;
    if (!pollingActif || !siteId) return;
    const idSite = siteId;
    let actif = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    let tentatives = 0;
    const maximum = 80;

    async function boucle() {
      if (!actif) return;
      const etat = await verifierEtat(idSite);
      if (!actif) return;
      if (etat?.deployment_status === "ready" || etat?.deployment_status === "error") return;
      if (etat?.vercel_configured === false) {
        setErreurVerification("Vercel n’est pas configuré sur ce serveur : l’état restera en attente.");
        return;
      }
      tentatives += 1;
      if (tentatives < maximum) {
        minuterie = setTimeout(boucle, tentatives < 5 ? 3_000 : 6_000);
      }
    }

    void boucle();
    return () => {
      actif = false;
      if (minuterie) clearTimeout(minuterie);
    };
  }, [pollingActif, credential?.site_id, verifierEtat]);

  useEffect(() => {
    if (!credential || !statutAffiche) return;
    if (statutAffiche === "ready" || statutAffiche === "error") {
      if (statutPrecedent.current !== statutAffiche) {
        statutPrecedent.current = statutAffiche;
        onProvisionedRef.current();
      }
    } else {
      statutPrecedent.current = statutAffiche;
    }
  }, [credential, statutAffiche]);

  const plansCompatibles = useMemo(
    () => plans.filter((plan) => plan.compatible_site_types.includes(siteType)),
    [plans, siteType],
  );
  // Sans choix explicite (ou choix devenu incompatible avec le type), le
  // premier forfait compatible est la valeur affichee : ce qui s'affiche est
  // ce qui part, jamais un plan_id absent que le serveur refuse.
  const planSelectionne = plansCompatibles.find((plan) => plan.id === planId) ?? plansCompatibles[0];

  const nomProjet = nomProjetSite(siteName || name);
  const surMesComptes = Boolean(mesComptes?.github && (mesComptes.unique || publierSurMesComptes));
  const repoGithubPrevu = surMesComptes
    ? `${mesComptes?.github}/${nomProjet || "<nom-projet>"}`
    : nomProjet || "<nom-projet>";
  const urlVercelPrevue = nomProjet ? `https://${nomProjet}.vercel.app` : "https://<nom-projet>.vercel.app";

  function modifierNom(value: string) {
    setName(value);
    if (!siteName) setSiteName(value);
    if (!identifiantClientPersonnalise) setSlug(slugifierSite(value));
  }

  function modifierSiteName(value: string) {
    setSiteName(value);
  }

  function modifierIdentifiantClient(value: string) {
    setIdentifiantClientPersonnalise(true);
    setSlug(slugifierSite(value));
  }

  /**
   * Reprend un nom propose par le serveur quand le nom choisi est deja pris.
   *
   * Le nom du projet pilote le depot GitHub, le projet Vercel et l'adresse
   * publique : on met donc aussi l'identifiant client a jour, sauf s'il a ete
   * personnalise a la main.
   */
  function reprendreNom(suggestion: string) {
    if (!modeDepotExistant) {
      const adresseActualisee = actualiserAdresseVercelPourNom(siteUrl, siteName || name, suggestion);
      if (adresseActualisee !== siteUrl) setSiteUrl(adresseActualisee);
    }
    setSiteName(suggestion);
    if (!identifiantClientPersonnalise) setSlug(slugifierSite(suggestion));
    setError(null);
    setSuggestionsNom([]);
  }

  async function analyserDepot(depotForce?: string) {
    const depot = (depotForce ?? depotGithubExistant).trim();
    if (!depot || analyseEnCours) return;
    const requete = ++analyseRequeteRef.current;
    setAnalyseEnCours(true);
    setAnalyseErreur(null);
    try {
      const params = new URLSearchParams({ repository: depot });
      if (compteGitHubSelectionne) params.set("compte_id", compteGitHubSelectionne);
      const response = await fetchAvecReauthentification(
        `/api/admin/development/providers/github/analyser?${params.toString()}`,
        { cache: "no-store" },
      );
      // Échap : aucun code saisi, l'analyse n'est pas relancée.
      if (estAnnulationStepUp(response)) return;
      const data: unknown = await response.json().catch(() => null);
      if (requete !== analyseRequeteRef.current) return;
      if (!response.ok) {
        const message = estObjet(data) && typeof data.error === "string"
          ? data.error
          : "L’analyse du dépôt a échoué.";
        throw new Error(message);
      }
      const rapport = validerAnalyseDepot(data);
      if (!rapport) {
        throw new Error("La réponse de l’analyse du dépôt est invalide.");
      }
      setAnalyseDepot(rapport);
      // Le type detecte pre-remplit la selection ; sans detection claire
      // (valeur null), la selection reste inchangee.
      if (rapport.typeSite.valeur) {
        setSiteType(rapport.typeSite.valeur);
        if (rapport.typeSite.valeur === "application") setDeployerSurVercel(false);
      }
      const premierEmail = rapport.administrateur.emails[0];
      if (premierEmail) {
        setUtiliserAdminDetecte(true);
        setAdminEmail(premierEmail);
      } else {
        setUtiliserAdminDetecte(false);
      }
      // Relie par defaut : le projet existant devient le projet du client.
      setRelierProjetVercel(
        rapport.vercel.statut === "lie" && rapport.vercel.projet !== null,
      );
      // L'adresse publique suit le projet Vercel lie : elle est pre-remplie
      // (jamais ecrasee si l'humain a tape) ; l'analyse est la source.
      const adresseLiee =
        rapport.vercel.statut === "lie" ? rapport.vercel.projet?.url ?? null : null;
      if (adresseLiee && !siteUrlTouche) {
        const normalisee = /^https?:\/\//i.test(adresseLiee) ? adresseLiee : `https://${adresseLiee}`;
        setSiteUrl(normalisee);
        setSiteUrlAuto(normalisee);
      } else if (!adresseLiee) {
        // L'analyse n'a plus rien deduit : on retire ce que nous avions
        // rempli nous-memes, mais jamais une saisie humaine.
        setSiteUrl((precedent) => (siteUrlAuto && precedent === siteUrlAuto ? "" : precedent));
        setSiteUrlAuto(null);
      }
    } catch (cause) {
      if (requete !== analyseRequeteRef.current) return;
      setAnalyseDepot(null);
      setRelierProjetVercel(false);
      setAnalyseErreur(cause instanceof Error ? cause.message : "L’analyse du dépôt a échoué.");
    } finally {
      if (requete === analyseRequeteRef.current) setAnalyseEnCours(false);
    }
  }

  function fermer() {
    if (busy) return;
    if (onFermer) {
      onFermer();
    } else {
      setOuvertLocal(false);
    }
  }

  async function copierIdentifiants() {
    if (!credential) return;
    const text = `MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError("Copiez les identifiants manuellement depuis la zone de texte.");
    }
  }

  function reinitialiser() {
    if (busy) return;
    setName("");
    setSiteName("");
    setSiteUrl("");
    setSiteUrlTouche(false);
    setSiteUrlAuto(null);
    setSlug("");
    setIdentifiantClientPersonnalise(false);
    setSiteType("boutique");
    setLangageApplication("flutter");
    setAutreLangage("");
    setPlanId("");
    setAdminEmail("");
    setCreerDepotGithub(true);
    setDeployerSurVercel(true);
    setDepotGithubExistant("");
    setCompteGitHubSelectionne("");
    setDepotsGitHubDisponibles([]);
    analyseRequeteRef.current += 1;
    setAnalyseDepot(null);
    setAnalyseEnCours(false);
    setAnalyseErreur(null);
    setUtiliserAdminDetecte(false);
    setRelierProjetVercel(false);
    setRechercheDepotGitHub("");
    setPageDepotGitHub(1);
    setPageSuivanteDepotGitHub(null);
    setCleDepotsGitHubCharges(null);
    setRevisionChargementDepots(0);
    setErreurDepotsGitHub(null);
    setErreurComptesGitHub(null);
    setReposAssezSite(null);
    setCredential(null);
    setCmsProvisionne(null);
    setAccesClient(null);
    setDeploiement(null);
    setDepotGitHubRattache(null);
    setError(null);
    setCopied(false);
    setDeploiementDemande(false);
    setAvertissement(null);
    setEtatDeploiement(null);
    setVerificationEtat(false);
    setDerniereVerification(null);
    setErreurVerification(null);
    setSecondesEcoulees(0);
    statutPrecedent.current = null;
    fermer();
  }

  // Toujours appeler la derniere version de `reinitialiser` depuis le listener
  // clavier enregistre une seule fois (voir l'effet plus haut).
  useEffect(() => {
    reinitialiserRef.current = reinitialiser;
  });

  async function provisionner(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;

    if (!adminEmail.trim()) {
      setError("Veuillez renseigner l’adresse e-mail du responsable.");
      document.getElementById("provisionner-email")?.focus();
      return;
    }
    if (!planSelectionne) {
      setError(plansChargees
        ? plansCompatibles.length === 0
          ? "Aucun forfait compatible pour ce type de site — création impossible."
          : "Veuillez choisir un forfait pour ce site."
        : "Les forfaits sont encore en chargement.");
      document.getElementById("provisionner-plan")?.focus();
      return;
    }
    if (modeDepotExistant && !compteGitHubSelectionne) {
      setError("Connectez ou sélectionnez un compte GitHub accessible avant d’ajouter ce dépôt.");
      document.getElementById("provisionner-compte-github")?.focus();
      return;
    }
    if (modeDepotExistant && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(depotGithubExistant.trim())) {
      setError("Saisissez le dépôt au format propriétaire/dépôt.");
      document.getElementById("provisionner-compte-github")?.focus();
      return;
    }
    if (slug.trim() && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim())) {
      setError("L’identifiant technique doit contenir des minuscules, des chiffres et des tirets.");
      document.getElementById("provisionner-identifiant")?.focus();
      return;
    }
    if (!modeDepotExistant && siteUrl.trim() && !/^https:\/\/.+/.test(siteUrl.trim())) {
      setError("Saisissez une adresse publique commençant par https://.");
      document.getElementById("provisionner-adresse")?.focus();
      return;
    }

    setDeploiementDemande(modeDepotExistant || automatisationDemandee);
    setBusy(true);
    setError(null);
    setSuggestionsNom([]);
    setAvertissement(null);
    setEtatDeploiement(null);
    setDerniereVerification(null);
    setErreurVerification(null);
    setSecondesEcoulees(0);
    setCmsProvisionne(null);

    try {
      // Étape 1 : Création espace & provisionnement
      const response = await fetchAvecReauthentification("/api/admin/sites/provision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || slugifierSite(name),
          site_name: siteName.trim() || name.trim(),
          url: siteUrl.trim(),
          site_type: siteType,
          admin_email: adminEmail.trim().toLowerCase(),
          create_github: modeDepotExistant ? false : creerDepotGithub,
          deploy_vercel: vercelApplicable,
          auto_deploy: vercelApplicable,
          compte_personnel: surMesComptes,
          ...(modeDepotExistant
            ? {
                existing_github_repository: depotGithubExistant.trim(),
                github_compte_id: compteGitHubSelectionne,
              }
            : {}),
          // La plateforme connaît déjà le mapping repo↔projet : on envoie le
          // nom, pas d'identifiant ; elle re-vérifie la liaison côté serveur.
          ...(modeDepotExistant &&
            relierProjetVercel &&
            analyseDepot?.vercel.statut === "lie" &&
            analyseDepot.vercel.projet
            ? { relier_vercel_projet: analyseDepot.vercel.projet.nom }
            : {}),
          ...(siteType === "application" && !modeDepotExistant
            ? {
                programming_language: langageApplication,
                ...(langageApplication === "other" ? { programming_language_other: autreLangage.trim() } : {}),
              }
            : {}),
          plan_id: planSelectionne.id,
        }),
      });

      // Échap : aucun code saisi, rien n'est provisionné et rien n'est dit.
      if (estAnnulationStepUp(response)) return;
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        // Le relais range les champs du refus dans `details` : le plat
        // historique reste lu en premier quand il est present.
        const details = estObjet(data) && estObjet(data.details) ? data.details : null;
        const suggestionsBrutes = Array.isArray(data?.suggestions) ? data.suggestions : details?.suggestions;
        const identifiantsProposes = Array.isArray(suggestionsBrutes)
          ? suggestionsBrutes.filter((valeur: unknown): valeur is string => typeof valeur === "string" && valeur.trim().length > 0)
          : [];
        setSuggestionsNom(identifiantsProposes);
        const siteIdExistant =
          typeof data?.site_id === "string"
            ? data.site_id
            : typeof details?.site_id === "string"
              ? details.site_id
              : null;
        setReposAssezSite(
          estObjet(data) && data.code === "REPOS_ASSEZ_SITE" && siteIdExistant !== null
            ? siteIdExistant
            : null,
        );
        throw new Error(typeof data?.error === "string" ? data.error : "La création a échoué.");
      }

      const nouvelleCredential: Credential = {
        key: data.credential.key,
        secret: data.credential.secret,
        site_id: data.site_id,
      };
      setCredential(nouvelleCredential);
      setCmsProvisionne({
        siteId: nouvelleCredential.site_id,
        siteType: TYPES_INFOS.some((type) => type.id === data.site_type) ? data.site_type : siteType,
        planId: typeof data.subscription?.plan_id === "string" ? data.subscription.plan_id : planSelectionne.id,
        capabilities: validerCapacitesCms(data.capabilities),
        erreurCapacites: typeof data.cms_capability_error === "string" ? data.cms_capability_error : null,
      });
      setAccesClient(data.client_access);
      setDepotGitHubRattache(
        typeof data.github_repository === "string" ? data.github_repository : null,
      );

      if (data.deploiement?.via_projet_existant === true) {
        // Liaison au projet Vercel EXISTANT : les variables MGS_* y ont ete
        // posées, aucun nouveau projet n'a ete cree et aucun deploiement n'a
        // ete demarre.
        setDeploiement({
          github_repository: typeof data.github_repository === "string"
            ? data.github_repository
            : depotGithubExistant.trim(),
          vercel_project: typeof data.deploiement.projet === "string"
            ? data.deploiement.projet
            : null,
          website_url: typeof data.deploiement.url === "string"
            ? data.deploiement.url
            : null,
          deployment_status: null,
          deployment_id: null,
          via_projet_existant: true,
        });
      } else if (data.deploiement) {
        setDeploiement({
          github_repository: data.deploiement.github_repository,
          vercel_project: typeof data.deploiement.vercel_project === "string"
            ? data.deploiement.vercel_project
            : null,
          website_url: typeof data.deploiement.website_url === "string"
            ? data.deploiement.website_url
            : null,
          invitation_sent: data.deploiement.invitation_sent,
          deployment_status: data.deploiement.deployment_status === "queued" ||
            data.deploiement.deployment_status === "ready" ||
            data.deploiement.deployment_status === "error"
            ? data.deploiement.deployment_status
            : null,
          deployment_id: typeof data.deploiement.deployment_id === "string"
            ? data.deploiement.deployment_id
            : null,
          avertissement: typeof data.deploiement.avertissement === "string"
            ? data.deploiement.avertissement
            : null,
        });
      }
      if (data.deploiement_erreur) {
        setAvertissement(data.deploiement
          ? `Les ressources ont été créées, mais une étape signale : ${data.deploiement_erreur}`
          : `L’espace et le site ont été créés, mais la ressource demandée n’a pas pu être créée : ${data.deploiement_erreur}`);
      } else if (data.deploiement?.avertissement) {
        setAvertissement(String(data.deploiement.avertissement));
      }

      onProvisioned();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur est survenue lors de la création.");
      document.getElementById("provisionner-nom-client")?.focus();
    } finally {
      setBusy(false);
    }
  }

  if (!formulaireOuvert || typeof document === "undefined") return null;

  const liaisonVercelReussie = deploiement?.via_projet_existant === true;
  const sousTitreEntete = credential
    ? modeDepotExistant
      ? liaisonVercelReussie
        ? "Le client est créé ; le dépôt existant et le projet Vercel sont reliés."
        : "Le client est créé et le dépôt existant est rattaché."
      : statutAffiche === "ready"
      ? "Espace client, dépôt et déploiement prêts."
      : statutAffiche === "error"
        ? "Espace client créé ; Vercel signale une erreur."
        : "Espace client créé ; vérification du déploiement en cours."
    : modeDepotExistant
      ? "Créez un client à partir d’un dépôt déjà accessible par un compte GitHub connecté."
      : "Créez l’espace client et choisissez ce qu’il faut créer.";
  const depotAffiche = depotGitHubRattache ?? deploiement?.github_repository ?? null;

  return createPortal(
    <div
      className={styles.voile}
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-titre-provision"
      tabIndex={-1}>
      <div className={styles.boite}>
        <header className={styles.entete}>
          <div>
            <h2 id="modal-titre-provision">
              {credential
                ? modeDepotExistant ? "Client créé depuis un dépôt" : "Projet créé"
                : modeDepotExistant ? "Nouveau client depuis un dépôt" : "Nouveau projet"}
            </h2>
            <p>{sousTitreEntete}</p>
          </div>
          <button className={styles.fermer} type="button" onClick={reinitialiser} disabled={busy} aria-label="Fermer">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        <div className={styles.corps}>
          {error && (
            <div className="notice warning" role="alert" id="provisionner-erreur">
              <p>{error}</p>
              <button className="text-button" type="button" disabled={busy} onClick={() => void provisionner()}>
                Réessayer
              </button>
            </div>
          )}
          {reposAssezSite && (
            <div className="notice" role="status">
              Ce dépôt est déjà rattaché à un client existant.{" "}
              <a className="text-button" href="#sites">Ouvrir le site client</a>
              <br />
              ID du site client : {reposAssezSite}.
            </div>
          )}
          {!busy && !credential && vercelApplicable && !chargementComptesGitHub && !mesComptes?.github && comptesGitHub.length === 0 && (
            <div className="notice warning" role="status">
              Aucun connecteur GitHub n’est visible pour cet administrateur : l’hébergement Vercel ne pourra s’activer qu’après l’ajout du connecteur (Déploiements › Comptes fournisseurs, selon le produit), ou avec la configuration serveur du compte unique. Si l’hébergement n’est pas nécessaire, décochez le déploiement sur Vercel.
            </div>
          )}
          {suggestionsNom.length > 0 && (
            <div className="notice" role="status">
              Reprendre un nom disponible :{" "}
              {suggestionsNom.map((suggestion) => (
                <button key={suggestion} type="button" className="text-button" onClick={() => reprendreNom(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          )}
          {avertissement && <div className="notice warning" role="status">{avertissement}</div>}

          {plansEnCours && (
            <ChargementConsole
              variante="ligne"
              titre="Chargement des forfaits"
              description="Lecture du catalogue…"
            />
          )}
          {erreurPlans && (
            <div className="notice warning" role="alert">
              {erreurPlans}{" "}
              <button className="text-button" type="button" onClick={() => setErreurPlans(null)}>
                Réessayer
              </button>
            </div>
          )}

          {busy && (
            <div className={styles.progression} role="status" aria-live="polite">
              <div className={styles.progressionLigne}>
                <Spinner taille={16} libelle="Création du site en cours" />
                <span>
                  {deploiementDemande
                    ? modeDepotExistant
                      ? relierProjetVercel &&
                        analyseDepot?.vercel.statut === "lie" &&
                        analyseDepot.vercel.projet
                        ? "Création du client, rattachement du dépôt et liaison au projet Vercel existant."
                        : "Création du client et rattachement du dépôt GitHub existant."
                      : vercelApplicable
                      ? "Création de l’espace, du dépôt GitHub et du projet Vercel."
                      : "Création de l’espace et du dépôt GitHub."
                    : "Création de l’espace client, du site et des accès sécurisés."}
                </span>
                {secondesEcoulees > 0 && <span className={styles.progressionTemps}>{secondesEcoulees} s</span>}
              </div>
              <p>
                {deploiementDemande
                  ? modeDepotExistant
                    ? relierProjetVercel &&
                      analyseDepot?.vercel.statut === "lie" &&
                      analyseDepot.vercel.projet
                      ? "Le dépôt n’est ni modifié ni déployé ; le projet Vercel existant reçoit uniquement les variables MGS_*."
                      : "Le dépôt n’est ni modifié ni déployé ; seul son rattachement au nouveau client est créé."
                    : vercelApplicable
                    ? "Le build Vercel continue en arrière-plan ; son état se met à jour ci-dessous."
                    : "Le dépôt GitHub est créé sans lancer de déploiement Vercel."
                  : "Les identifiants sécurisés sont générés pendant cette opération."}
              </p>
            </div>
          )}

          {!busy && credential && (
            <div className={styles.succes}>
              <div className={styles.succesBanniere}>
                <span className={`${styles.succesIcone} ${statutAffiche === "error" ? styles.succesIconeErreur : ""}`}>
                  {statutAffiche === "error" ? "!" : "✓"}
                </span>
                <div>
                  <strong>
                    {liaisonVercelReussie
                      ? "Client créé et projet Vercel relié"
                      : depotGitHubRattache
                      ? "Client créé et dépôt GitHub rattaché"
                      : deploiement?.vercel_project
                      ? "Dépôt GitHub et projet Vercel créés"
                      : deploiement
                        ? "Dépôt GitHub créé"
                        : "Espace et site client créés"}
                  </strong>
                  <p>
                    {liaisonVercelReussie
                      ? `Le dépôt existant est associé au nouveau client. Le projet Vercel « ${deploiement?.vercel_project ?? ""} » a reçu les variables MGS_* ; aucun nouveau projet n’a été créé ni déployé.`
                      : depotGitHubRattache
                      ? "Le dépôt existant est associé au nouveau client. Aucun dépôt ni déploiement Vercel n’a été créé."
                      : deploiement?.vercel_project
                      ? statutAffiche === "ready"
                        ? `Le déploiement de « ${name} » est confirmé par Vercel.`
                        : statutAffiche === "error"
                          ? `Vercel signale une erreur pour « ${name} ». Le projet et les ressources sont conservés.`
                          : `Le déploiement de « ${name} » attend la confirmation de Vercel.`
                      : deploiement
                        ? siteType === "application"
                          ? `Dépôt créé pour ${langageApplication === "other" ? autreLangage || "un autre langage" : LANGAGES_APPLICATIONS.find((langage) => langage.id === langageApplication)?.label}. Le code natif reste à initialiser.`
                          : "Le dépôt est prêt. Aucun déploiement Vercel n’a été demandé."
                        : deploiementDemande
                          ? "La création des ressources demandées a échoué ou n’a pas été confirmée ; consultez l’avertissement."
                          : "Aucun dépôt GitHub ni déploiement Vercel n’a été demandé."}
                  </p>
                </div>
              </div>

              {cmsProvisionne && (
                <section className={styles.section} aria-labelledby="provisionner-capacites-cms">
                  <div className={styles.sectionTete}>
                    <h3 id="provisionner-capacites-cms">Capacités CMS du site</h3>
                    <p>
                      Site {cmsProvisionne.siteId} · {TYPES_INFOS.find((item) => item.id === cmsProvisionne.siteType)?.label ?? cmsProvisionne.siteType}
                      {" "}· forfait {plans.find((plan) => plan.id === cmsProvisionne.planId)?.name ?? cmsProvisionne.planId}
                    </p>
                  </div>
                  {cmsProvisionne.capabilities?.reviewRequired ||
                  cmsProvisionne.erreurCapacites === "CMS_ENTITLEMENT_INDISPONIBLE" ? (
                    <p className="notice warning" role="status">
                      Les capacités CMS nécessitent une vérification du type de site ou du forfait. Aucun module n’est présumé actif.
                    </p>
                  ) : cmsProvisionne.capabilities ? (
                    <>
                      <p>
                        Modules résolus par MGS :{" "}
                        {cmsProvisionne.capabilities.modules.length
                          ? cmsProvisionne.capabilities.modules.map((module) => LIBELLES_MODULES_CMS[module]).join(", ")
                          : "aucun module CMS accordé"}
                      </p>
                      {Object.entries(cmsProvisionne.capabilities.limits).length ? (
                        <ul className={styles.liste}>
                          {Object.entries(cmsProvisionne.capabilities.limits).map(([cle, valeur]) => (
                            <li key={cle}>{cle} : {valeur}</li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : (
                    <p className="notice warning" role="status">
                      Le site est créé, mais les capacités CMS n’ont pas pu être lues. Consultez sa fiche avant toute édition.
                    </p>
                  )}
                </section>
              )}

              {deploiement?.vercel_project && !liaisonVercelReussie && (
                <div className={styles.statutLigne} role="status" aria-live="polite">
                  <span className={styles.statutNom}>
                    <span
                      className={`${styles.statutPoint} ${statutAffiche === "ready" ? styles.statutPointPret : statutAffiche === "error" ? styles.statutPointErreur : ""}`}
                      aria-hidden="true"
                    />
                    Déploiement Vercel
                  </span>
                  <span className={styles.statutActions}>
                    <strong>
                      {statutAffiche === "ready" ? "Prêt" : statutAffiche === "error" ? "Erreur" : "En cours"}
                    </strong>
                    <small>
                      {derniereVerification
                        ? `Vérifié à ${derniereVerification.toLocaleTimeString("fr-FR")}`
                        : "Vérification automatique"}
                    </small>
                    <button
                      className="text-button"
                      type="button"
                      disabled={verificationEtat || !credential}
                      onClick={() => {
                        if (credential) void verifierEtat(credential.site_id);
                      }}>
                      {verificationEtat ? "Vérification…" : "Vérifier"}
                    </button>
                  </span>
                </div>
              )}

              {liaisonVercelReussie && (
                <div className={styles.statutLigne} role="status">
                  <span className={styles.statutNom}>
                    <span className={`${styles.statutPoint} ${styles.statutPointPret}`} aria-hidden="true" />
                    Projet Vercel relié
                  </span>
                  <span className={styles.statutActions}>
                    <strong>Variables MGS_* posées</strong>
                    <small>Aucun déploiement déclenché</small>
                  </span>
                </div>
              )}

              {erreurVerification && <div className="notice warning" role="status">{erreurVerification}</div>}

              {depotAffiche && (
                <div className={styles.ressources}>
                  <div className={styles.ressource}>
                    <span className={styles.ressourceLabel}>Dépôt GitHub</span>
                    <code className={styles.ressourceValeur}>{depotAffiche.replace("https://github.com/", "")}</code>
                  </div>
                  {deploiement?.vercel_project && (
                    <>
                      {deploiement.website_url && (
                        <div className={styles.ressource}>
                          <span className={styles.ressourceLabel}>Adresse du site</span>
                          <code className={styles.ressourceValeur}>{deploiement.website_url}</code>
                        </div>
                      )}
                      {etatDeploiement?.deployment_url && etatDeploiement.deployment_url !== deploiement.website_url && (
                        <div className={styles.ressource}>
                          <span className={styles.ressourceLabel}>URL du build</span>
                          <code className={styles.ressourceValeur}>{etatDeploiement.deployment_url.replace(/^https?:\/\//, "")}</code>
                        </div>
                      )}
                      <div className={styles.ressource}>
                        <span className={styles.ressourceLabel}>Projet Vercel</span>
                        <code className={styles.ressourceValeur}>{deploiement.vercel_project}</code>
                      </div>
                    </>
                  )}
                </div>
              )}

              {accesClient && (
                <p className={accesClient.invitation_sent ? styles.note : `${styles.note} ${styles.noteAlerte}`}
                  role={accesClient.invitation_sent ? "status" : "alert"}>
                  {accesClient.invitation_sent
                    ? `Invitation d’administration transmise à ${accesClient.email}.`
                    : accesClient.existing_account
                      ? `Le compte ${accesClient.email} est rattaché, mais aucun lien de connexion n’a été envoyé : son accès n’est pas encore activé.`
                      : `Aucune invitation n’a été confirmée pour ${accesClient.email} : le client ne peut pas encore activer son accès.`}
                </p>
              )}

              <div className={styles.cles}>
                <div className={styles.clesTete}>
                  <label htmlFor="cles-api-site">Clés API du site client</label>
                  <button className="text-button" type="button" onClick={() => void copierIdentifiants()}>
                    {copied ? "✓ Copié" : "Copier"}
                  </button>
                </div>
                <textarea
                  id="cles-api-site"
                  readOnly
                  rows={2}
                  value={`MGS_SITE_KEY=${credential.key}\nMGS_SITE_SECRET=${credential.secret}`}
                  onFocus={(event) => event.currentTarget.select()}
                  className={styles.zoneCles}
                />
                <small>Le secret ne sera plus affiché après fermeture.</small>
              </div>
            </div>
          )}

          {!busy && !credential && (
            <form id="form-provisionner-client" className={styles.formulaire} noValidate onSubmit={(e) => void provisionner(e)}>
              <section className={styles.section}>
                <div className={styles.sectionTete}>
                  <h3>Client</h3>
                  <p>Le nom et la marque servent à créer l’espace et le site.</p>
                </div>
                <div className={styles.grille}>
                  <label className={styles.champ}>
                    Nom du client ou de l’entreprise
                    <input
                      id="provisionner-nom-client"
                      required
                      minLength={2}
                      maxLength={120}
                      aria-invalid={error !== null && name.trim().length < 2}
                      aria-describedby={error !== null && name.trim().length < 2 ? "provisionner-erreur" : undefined}
                      value={name}
                      onChange={(e) => modifierNom(e.target.value)}
                      placeholder="Faso Mode SARL"
                    />
                  </label>
                  <label className={styles.champ}>
                    Nom public du site ou de la marque
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      value={siteName}
                      onChange={(e) => modifierSiteName(e.target.value)}
                      placeholder="Faso Mode"
                    />
                  </label>
                </div>
              </section>

              {modeDepotExistant && (
                <section className={styles.section}>
                  <div className={styles.sectionTete}>
                    <h3>Dépôt GitHub à rattacher</h3>
                    <p>Le dépôt doit être accessible par le compte sélectionné et ne pas être déjà associé à un site.</p>
                  </div>
                  {chargementComptesGitHub && <p className={styles.aide} role="status">Lecture des comptes GitHub accessibles…</p>}
                  {erreurComptesGitHub && <p className="notice warning" role="alert">{erreurComptesGitHub}</p>}
                  {!chargementComptesGitHub && !erreurComptesGitHub && comptesGitHub.length === 0 && (
                    <p className="notice warning" role="status">
                      Aucun connecteur GitHub accessible. Connectez un compte dans Déploiements &gt; Comptes fournisseurs, puis réessayez.
                    </p>
                  )}
                  {comptesGitHub.length > 0 && (
                    <div className={styles.grille}>
                      <label className={styles.champ}>
                        Connecteur GitHub
                        <span className={styles.selecteurNatif}>
                          <select
                            id="provisionner-compte-github"
                            required
                            value={compteGitHubSelectionne}
                            onChange={(event) => {
                              setCompteGitHubSelectionne(event.target.value);
                              setDepotGithubExistant("");
                              setDepotsGitHubDisponibles([]);
                              setRechercheDepotGitHub("");
                              setPageDepotGitHub(1);
                              setPageSuivanteDepotGitHub(null);
                              setCleDepotsGitHubCharges(null);
                              setErreurDepotsGitHub(null);
                              reinitialiserAnalyse();
                            }}>
                            <option value="">Choisir un compte</option>
                            {comptesGitHub.map((compte) => (
                              <option key={compte.id} value={compte.id}>
                                {compte.account_name ? `${compte.account_name} · ` : ""}@{compte.account_login}
                              </option>
                            ))}
                          </select>
                        </span>
                      </label>
                    </div>
                  )}
                  {comptesGitHub.length > 0 && compteGitHubSelectionne && (
                    <div className={styles.pickerDepot}>
                      <label className={styles.champ}>
                        Rechercher un dépôt
                        <input
                          type="search"
                          value={rechercheDepotGitHub}
                          onChange={(event) => setRechercheDepotGitHub(event.target.value)}
                          placeholder="Organisation ou nom du dépôt"
                          autoComplete="off"
                        />
                        <small>La recherche porte sur les dépôts accessibles au connecteur sélectionné.</small>
                      </label>
                      {depotGithubExistant && (
                        <div className={styles.depotSelectionne} role="status">
                          <span>Dépôt sélectionné</span>
                          <code>{depotGithubExistant}</code>
                          <button
                            type="button"
                            onClick={() => {
                              setDepotGithubExistant("");
                              reinitialiserAnalyse();
                            }}>
                            Retirer
                          </button>
                        </div>
                      )}
                      {chargementDepotsGitHub && (
                        <p className={styles.aide} role="status">Lecture des dépôts GitHub…</p>
                      )}
                      {erreurDepotsGitHub && (
                        <div className="notice warning" role="alert">
                          <p>{erreurDepotsGitHub}</p>
                          <button
                            className={styles.boutonReessayer}
                            type="button"
                            onClick={() => setRevisionChargementDepots((revision) => revision + 1)}>
                            Réessayer
                          </button>
                        </div>
                      )}
                      {!chargementDepotsGitHub && !erreurDepotsGitHub && depotsGitHubFiltres.length === 0 && (
                        <p className={styles.aide} role="status">
                          {depotsGitHubDisponibles.length === 0
                            ? "Aucun dépôt accessible n’a été trouvé pour ce compte."
                            : "Aucun dépôt ne correspond à cette recherche parmi les pages chargées."}
                        </p>
                      )}
                      {depotsGitHubFiltres.length > 0 && (
                        <ul className={styles.listeDepots} aria-label="Dépôts GitHub accessibles">
                          {depotsGitHubFiltres.map((depot) => {
                            const selectionne = depotGithubExistant === depot.full_name;
                            return (
                              <li key={depot.id}>
                                <button
                                  className={`${styles.optionDepot} ${selectionne ? styles.optionDepotActive : ""}`}
                                  data-ui="choice"
                                  type="button"
                                  aria-pressed={selectionne}
                                  disabled={depot.site_associe}
                                  onClick={() => {
                                    setDepotGithubExistant(depot.full_name);
                                    reinitialiserAnalyse();
                                    void analyserDepot(depot.full_name);
                                  }}>
                                  <span className={styles.optionDepotTexte}>
                                    <strong>{depot.full_name}</strong>
                                    <small>
                                      {depot.private ? "Privé" : "Public"}
                                      {depot.archived ? " · Archivé" : ""}
                                      {depot.default_branch ? ` · ${depot.default_branch}` : ""}
                                      {depot.pushed_at
                                        ? ` · Activité ${new Date(depot.pushed_at).toLocaleDateString("fr-FR")}`
                                        : ""}
                                    </small>
                                  </span>
                                  <span className={styles.optionDepotEtat}>
                                    {depot.site_associe ? "Déjà rattaché" : selectionne ? "Sélectionné" : "Choisir"}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {pageSuivanteDepotGitHub && !erreurDepotsGitHub && (
                        <button
                          className={styles.chargerDepots}
                          type="button"
                          disabled={chargementDepotsGitHub}
                          onClick={() => setPageDepotGitHub(pageSuivanteDepotGitHub)}>
                          {chargementDepotsGitHub ? "Chargement…" : "Charger plus de dépôts"}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}

              {modeDepotExistant && (
                <section className={styles.section}>
                  <div className={styles.sectionTete}>
                    <h3>Analyse du dépôt</h3>
                    <p>Vérifiez les accès et la configuration avant de créer le client. L’analyse se lance automatiquement dès la sélection d’un dépôt.</p>
                  </div>
                  {!depotGithubExistant ? (
                    <EtatVide
                      titre="Aucun dépôt sélectionné"
                      description="Choisissez un dépôt dans la section « Dépôt GitHub à rattacher » pour lancer l’analyse."
                    />
                  ) : (
                    <div className={styles.analyse}>
                      {analyseEnCours && (
                        <ChargementConsole
                          variante="ligne"
                          titre="Analyse du dépôt en cours"
                          description="Vérification des accès et de la configuration…"
                        />
                      )}
                      {analyseErreur && !analyseEnCours && (
                        <div className="notice warning" role="alert">
                          {analyseErreur}{" "}
                          <button className="text-button" type="button" onClick={() => void analyserDepot()}>
                            Réessayer
                          </button>
                        </div>
                      )}
                      {analyseDepot && !analyseEnCours && (
                        <>
                          {analyseDepot.typeSite.valeur && (
                            <p className={styles.aide} role="status">
                              Type de site détecté :{" "}
                              {TYPES_INFOS.find((item) => item.id === analyseDepot.typeSite.valeur)?.label ?? analyseDepot.typeSite.valeur}
                              {analyseDepot.typeSite.raison ? ` — ${analyseDepot.typeSite.raison}` : ""}.
                              {" "}Sélection modifiable ci-dessous.
                            </p>
                          )}
                          {analyseDepot.checks.length > 0 ? (
                            <ul className={styles.analyseChecks} aria-label="Résultats de l’analyse du dépôt">
                              {analyseDepot.checks.map((check, index) => (
                                <li key={`${index}-${check.libelle}`} className={styles.analyseCheck}>
                                  <span
                                    className={`${styles.analyseCheckIcone} ${check.ok ? styles.analyseCheckOk : styles.analyseCheckKo}`}
                                    aria-hidden="true">
                                    {check.ok ? "✓" : "✗"}
                                  </span>
                                  <span className="visually-hidden">{check.ok ? "Réussi : " : "Échoué : "}</span>
                                  <span className={styles.analyseCheckTexte}>
                                    <strong>{check.libelle}</strong>
                                    {check.detail ? <small>{check.detail}</small> : null}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className={styles.aide} role="status">Aucune vérification n’a été renvoyée pour ce dépôt.</p>
                          )}

                          {analyseDepot.administrateur.emails.length > 0 && (
                            <div className={styles.encartAnalyse} role="status">
                              <div className={styles.encartAnalyseTete}>
                                <span className={styles.encartAnalyseTitre}>
                                  Administrateur détecté : {analyseDepot.administrateur.emails[0]}
                                </span>
                                {analyseDepot.administrateur.source && (
                                  <small>Source : {analyseDepot.administrateur.source}</small>
                                )}
                              </div>
                              <label className={styles.caseAnalyse}>
                                <input
                                  type="checkbox"
                                  checked={utiliserAdminDetecte}
                                  onChange={(event) => {
                                    setUtiliserAdminDetecte(event.target.checked);
                                    if (event.target.checked && analyseDepot) {
                                      setAdminEmail(analyseDepot.administrateur.emails[0]);
                                    }
                                  }}
                                />
                                Utiliser cet administrateur comme compte initial
                              </label>
                              {analyseDepot.administrateur.emails.length > 1 && (
                                <div className={styles.boutonsEmails} aria-label="Autres administrateurs détectés">
                                  {analyseDepot.administrateur.emails.slice(1).map((email) => (
                                    <button
                                      key={email}
                                      type="button"
                                      className={styles.boutonEmail}
                                      onClick={() => {
                                        setAdminEmail(email);
                                        setUtiliserAdminDetecte(false);
                                      }}>
                                      {email}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {analyseDepot.vercel.statut === "lie" && (
                            <div className={styles.encartVercelLie}>
                              <strong>
                                Relier au projet Vercel existant
                                {analyseDepot.vercel.projet ? ` « ${analyseDepot.vercel.projet.nom} »` : ""}
                              </strong>
                              {analyseDepot.vercel.projet?.url && (
                                <a href={analyseDepot.vercel.projet.url} target="_blank" rel="noreferrer noopener">
                                  Ouvrir le projet Vercel
                                </a>
                              )}
                              <label className={styles.caseAnalyse} htmlFor="case-lier-vercel">
                                <input
                                  id="case-lier-vercel"
                                  type="checkbox"
                                  checked={relierProjetVercel}
                                  onChange={(event) => setRelierProjetVercel(event.target.checked)}
                                />
                                Relier automatiquement au projet Vercel
                                {analyseDepot.vercel.projet ? ` « ${analyseDepot.vercel.projet.nom} »` : ""} :
                                les variables MGS_* (plateforme, clé, secret) y seront posées ou remplacées.
                                Aucun nouveau projet n’est créé, renommé ni déployé.
                              </label>
                            </div>
                          )}
                          {analyseDepot.vercel.statut === "non_verifie" && (
                            <div className="notice warning" role="status">
                              {analyseDepot.vercel.raison ?? "Le projet Vercel associé à ce dépôt n’a pas pu être vérifié."}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              <section className={styles.section}>
                <div className={styles.sectionTete}>
                  <h3>Accès</h3>
                  <p>L’identifiant forme l’adresse du projet et le nom du dépôt.</p>
                </div>
                <div className={styles.grille}>
                  <label className={styles.champ}>
                    Identifiant technique
                    <input
                      id="provisionner-identifiant"
                      required
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      aria-invalid={error !== null && slug.trim() !== "" && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim())}
                      aria-describedby={error !== null && slug.trim() !== "" && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim()) ? "provisionner-erreur" : undefined}
                      value={slug}
                      onChange={(e) => modifierIdentifiantClient(e.target.value)}
                      placeholder="faso-mode"
                    />
                  </label>
                  <label className={styles.champ}>
                    E-mail du responsable client
                    <input
                      id="provisionner-email"
                      type="email"
                      required
                      aria-invalid={error !== null && !/^[^\s@]+@[^\s@]+$/.test(adminEmail.trim())}
                      aria-describedby={error !== null && !/^[^\s@]+@[^\s@]+$/.test(adminEmail.trim()) ? "provisionner-erreur" : undefined}
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="directeur@fasomode.com"
                    />
                  </label>
                </div>
                {!vercelApplicable && (
                  <label className={styles.champ}>
                    {modeDepotExistant ? "Adresse publique du site (facultative)" : "Adresse HTTPS du portail client"}
                    <input
                      id="provisionner-adresse"
                      type="url"
                      inputMode="url"
                      autoComplete="url"
                      required={!modeDepotExistant}
                      pattern="https://.+"
                      title="Saisissez une adresse publique commençant par https://."
                      value={siteUrl}
                      onChange={(event) => {
                        setSiteUrl(event.target.value);
                        setSiteUrlTouche(true);
                      }}
                      placeholder="https://exemple.com"
                    />
                    <small>{modeDepotExistant
                      ? siteUrlAuto && siteUrl === siteUrlAuto
                        ? "Remplie à partir du projet Vercel détecté — vous pouvez la modifier."
                        : "Facultative : le dépôt existant ne sera pas déployé ni modifié."
                      : "Cette adresse doit répondre sur /auth/callback. Pour une application mobile, indiquez le portail web client relié à l’application."}</small>
                  </label>
                )}
              </section>

              <section className={styles.section}>
                <div className={styles.sectionTete}>
                  <h3>{modeDepotExistant ? "Type du site existant" : "Modèle de départ"}</h3>
                  <p>{modeDepotExistant
                    ? "Classez le site associé au dépôt. Aucun modèle ne sera copié."
                    : "Choisissez une base adaptée au projet, puis personnalisez-la."}</p>
                </div>
                <div className={styles.filtresModeles} role="group" aria-label="Filtrer les modèles">
                  {FILTRES_MODELES.map((filtre) => (
                    <button
                      key={filtre.id}
                      type="button"
                      className={`${styles.filtreModele} ${filtreModele === filtre.id ? styles.filtreModeleActif : ""}`}
                      data-ui="choice"
                      aria-pressed={filtreModele === filtre.id}
                      onClick={() => {
                        setFiltreModele(filtre.id);
                        if (filtre.id === "mobile" && siteType !== "application") setSiteType("application");
                        if (filtre.id === "web" && siteType === "application") setSiteType("vitrine");
                      }}>
                      {filtre.label}
                    </button>
                  ))}
                </div>
                <div className={styles.types} role="group" aria-label="Modèles de projet" data-filtre={filtreModele}>
                  {TYPES_INFOS.filter((item) =>
                    filtreModele === "tous" ||
                    (filtreModele === "mobile" ? item.id === "application" : item.id !== "application"),
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`${styles.type} ${siteType === item.id ? styles.typeActif : ""}`}
                      data-ui="choice"
                      data-modele={item.id}
                      aria-pressed={siteType === item.id}
                      aria-label={`${item.label}. ${item.desc}`}
                      onClick={() => {
                        setSiteType(item.id);
                        if (item.id === "application") setDeployerSurVercel(false);
                      }}>
                      <span className={styles.typeIcone} aria-hidden="true"><IconeType id={item.id} /></span>
                      <span className={styles.typeTexte}>
                        <span className={styles.typeCategorie}>{item.categorie}</span>
                        <span className={styles.typeNom}>{item.label}</span>
                        <span className={styles.typeDesc}>{item.desc}</span>
                      </span>
                      <span className={styles.typeCase} aria-hidden="true">
                        {siteType === item.id && (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                            <path d="M20 6L9 17l-5-5" />
                          </svg>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
                <p className={styles.aide}>
                  {siteType === "application"
                    ? "Expo est disponible ; les autres langages sont enregistrés pour la suite."
                    : "Les fonctions commerce et métier restent à configurer."}
                </p>
              </section>

              {siteType === "application" && !modeDepotExistant && (
                <section className={styles.section}>
                  <div className={styles.sectionTete}>
                    <h3>Application</h3>
                    <p>
                      Le modèle Expo est disponible ; les autres langages sont conservés comme préférence.
                    </p>
                  </div>
                  <div className={styles.grille}>
                    <label className={styles.champ}>
                      Technologie
                      <span className={styles.selecteurNatif}>
                        <select
                          value={langageApplication}
                          onChange={(event) => setLangageApplication(event.target.value as LangageApplication)}>
                          {LANGAGES_APPLICATIONS.map((langage) => (
                            <option key={langage.id} value={langage.id}>{langage.label}</option>
                          ))}
                        </select>
                      </span>
                    </label>
                    {langageApplication === "other" && (
                      <label className={styles.champ}>
                        Langage précisé
                        <input
                          required
                          minLength={2}
                          maxLength={60}
                          value={autreLangage}
                          onChange={(event) => setAutreLangage(event.target.value)}
                          placeholder="Dart, C# ou Unity"
                        />
                      </label>
                    )}
                  </div>
                </section>
              )}

              {!modeDepotExistant && (
                <section className={styles.section}>
                  <div className={styles.sectionTete}>
                    <h3>Ressources</h3>
                    <p>Chaque ressource est créée séparément et reste facultative.</p>
                  </div>
                  <div className={styles.bascules}>
                  <label className={styles.bascule} htmlFor="switch-github">
                    <span className={styles.basculeTexte}>
                      <span className={styles.basculeTitre}>Dépôt GitHub privé</span>
                      <span className={styles.basculeDesc}>Crée le dépôt du projet dans le compte configuré.</span>
                    </span>
                    <input
                      className={styles.interrupteur}
                      type="checkbox"
                      id="switch-github"
                      checked={creerDepotGithub}
                      onChange={(event) => {
                        setCreerDepotGithub(event.target.checked);
                        if (!event.target.checked) setDeployerSurVercel(false);
                      }}
                    />
                  </label>
                  <label
                    className={`${styles.bascule} ${siteType === "application" || !creerDepotGithub ? styles.basculeDesactive : ""}`}
                    htmlFor="switch-vercel">
                    <span className={styles.basculeTexte}>
                      <span className={styles.basculeTitre}>Projet et déploiement Vercel</span>
                      <span className={styles.basculeDesc}>
                        {siteType === "application"
                          ? "Indisponible pour une application mobile native."
                          : creerDepotGithub
                            ? "Relie le dépôt à Vercel et lance le premier déploiement."
                            : "Active d’abord la création du dépôt GitHub."}
                      </span>
                    </span>
                    <input
                      className={styles.interrupteur}
                      type="checkbox"
                      id="switch-vercel"
                      checked={deployerSurVercel && siteType !== "application"}
                      disabled={siteType === "application" || !creerDepotGithub}
                      onChange={(event) => setDeployerSurVercel(event.target.checked)}
                    />
                  </label>
                </div>
                {mesComptes?.unique && (creerDepotGithub || vercelApplicable) && (
                  <p className={styles.basculeDesc}>
                    Compte unique de la plateforme : GitHub {mesComptes.github ? `@${mesComptes.github}` : "de la plateforme"}
                    {" · "}Vercel {mesComptes.vercel ?? "de la plateforme"}.
                  </p>
                )}
                {!mesComptes?.unique && mesComptes?.github && (creerDepotGithub || vercelApplicable) && (
                  <label className={styles.bascule} htmlFor="switch-comptes-personnels">
                    <span className={styles.basculeTexte}>
                      <span className={styles.basculeTitre}>Publier sur mes comptes</span>
                      <span className={styles.basculeDesc}>
                        GitHub @{mesComptes.github}
                        {" · "}
                        {mesComptes.vercel
                          ? `Vercel ${mesComptes.vercel}`
                          : vercelApplicable
                            ? "compte Vercel personnel non connecté : le déploiement sera refusé"
                            : "sans déploiement Vercel"}
                      </span>
                    </span>
                    <input
                      className={styles.interrupteur}
                      type="checkbox"
                      id="switch-comptes-personnels"
                      checked={publierSurMesComptes}
                      onChange={(event) => setPublierSurMesComptes(event.target.checked)}
                    />
                  </label>
                )}
                  {(creerDepotGithub || vercelApplicable) && (
                    <div className={styles.apercu}>
                      {creerDepotGithub && (
                        <div className={styles.apercuItem}>
                          <span>Dépôt</span>
                          <code>{repoGithubPrevu}</code>
                        </div>
                      )}
                      {vercelApplicable && (
                        <div className={styles.apercuItem}>
                          <span>Vercel</span>
                          <code>{urlVercelPrevue}</code>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {plansChargees && plansCompatibles.length === 0 ? (
                <section className={styles.section}>
                  <div className={styles.sectionTete}>
                    <h3>Abonnement</h3>
                  </div>
                  <div className="notice warning" role="status">
                    Aucun forfait compatible pour ce type de site — création impossible
                  </div>
                </section>
              ) : plansCompatibles.length > 0 && (
                <section className={styles.section}>
                  <div className={styles.sectionTete}>
                    <h3>Abonnement</h3>
                    <p>Requis : le forfait détermine l’abonnement du site.</p>
                  </div>
                  <label className={styles.champ}>
                    Forfait
                    <span className={styles.selecteurNatif}>
                      <select
                        id="provisionner-plan"
                        required
                        aria-invalid={error !== null && !planSelectionne}
                        aria-describedby={error !== null && !planSelectionne ? "provisionner-erreur" : undefined}
                        value={planSelectionne?.id ?? ""}
                        onChange={(e) => setPlanId(e.target.value)}>
                        {plansCompatibles.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.name} · {new Intl.NumberFormat("fr-FR", { style: "currency", currency: plan.currency, maximumFractionDigits: 0 }).format(plan.price_cents / 100)} / {plan.billing_interval === "month" ? "mois" : "an"}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>
                </section>
              )}
            </form>
          )}
        </div>

        <footer className={styles.pied}>
          {credential ? (
            <button className={styles.boutonPrimaire} type="button" onClick={reinitialiser}>
              Terminer
            </button>
          ) : (
            <>
              <span className={styles.piedNote}>Aucun paiement n’est déclenché.</span>
              <button className={styles.boutonSecondaire} type="button" onClick={fermer} disabled={busy}>
                Annuler
              </button>
              <button
                className={styles.boutonPrimaire}
                type="submit"
                form="form-provisionner-client"
                disabled={
                  busy ||
                  !name.trim() ||
                  !adminEmail.trim() ||
                  !planSelectionne ||
                  (modeDepotExistant && (
                    !compteGitHubSelectionne ||
                    !depotGithubExistant.trim() ||
                    chargementComptesGitHub ||
                    comptesGitHub.length === 0
                  ))
                }>
                {busy
                  ? "Création en cours…"
                  : modeDepotExistant
                    ? "Créer le client depuis ce dépôt"
                    : vercelApplicable
                    ? "Créer et déployer"
                    : creerDepotGithub
                      ? "Créer et préparer le dépôt"
                      : "Créer le projet"}
              </button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** Icones de type de projet, tracees au meme trait que le reste de la console. */
function IconeType({ id }: { id: TypeSite }) {
  if (id === "boutique") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M6 8h12l-1 12H7L6 8Z" />
        <path d="M9 8V6a3 3 0 0 1 6 0v2" />
      </svg>
    );
  }
  if (id === "application") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
        <path d="M11 18.5h2" />
      </svg>
    );
  }
  if (id === "custom") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="m7 9 3 3-3 3M13 15h4" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M9 21h6M12 17v4" />
    </svg>
  );
}
