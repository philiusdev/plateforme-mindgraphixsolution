"use client";

import { useEffect, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";

import { Badge, Drawer, EtatVide, Squelette, Spinner } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import type { NiveauAdministration } from "@/lib/niveaux-administration";

import { compter, displayDate, displayDateSeule, displayRelatif, espaceEstActif, etatSiteBadge, libelleStatutEspace, nombre } from "./affichage";
import { etatSonde, instantValideOuNull, normaliserSondes, type HistoriqueSondes } from "@/lib/site-sondes";
import { nonRenseigneAccorde } from "./console-pro";
import {
  inventaireSuspension,
  LIBELLE_APERCU_SUSPENSION,
  LIBELLE_COMMENTAIRE_SUSPENSION,
  LIBELLE_MOTIF_SUSPENSION,
  MOTIFS_SUSPENSION,
} from "./suspension";
import { libelleTypeSite } from "./type-site";
import { libelleFactureAbonnement } from "../admin-billing";
import { ETIQUETTE_PRIORITE_TICKET } from "./panneau-demandes";
import { estCauseJetonVercelInvalide, libelleCauseStatutSite } from "./causes-sites";
import { CauseFournisseur } from "./cause-fournisseur";
import { libelleCible, libelleStatutDeploiement } from "./integrations";
import type { PremierDeploiement } from "./operations-site";
import { estAnnulationStepUp, fetchAvecReauthentification, MESSAGE_SESSION_EXPIREE } from "./reauthentification";
import {
  adressePubliqueInvalide,
  chargerSuggestionsSite,
  decisionLiaisonFournisseur,
  corpsLiaisonAdresse,
  corpsLiaisonDepot,
  corpsLiaisonProjet,
  corpsLiaisonSuggestionGithub,
  corpsLiaisonSuggestionVercel,
  demanderLiaisonDetectee,
  patchLiaisonSite,
  type SuggestionsSite,
} from "./liaison-site";
import { libelleCompteurOnglet, type CompteursFicheSite, type Site, type Tab } from "./contrat";
import { estSectionFicheVisible, sectionsFicheVisibles } from "./sections-fiche-site";
import {
  lireOptionsSuppressionSite,
  optionsConfirmationSuppressionSite,
  type DemandeConfirmation,
  type OptionsSuppressionSite,
} from "./etats";
import type { CibleLogs } from "./panneau-developpement";
import {
  dateDeploiement,
  dateIso,
  latence,
  libelleSupabase,
  statutLisible,
  tonDeploiement,
  tonSupabase,
  type Deployment,
  type Integrations,
} from "./integrations";
import styles from "./fiche-site.module.css";

const EditeurCode = dynamic(
  () => import("./editeur-code").then((module) => module.EditeurCode),
  { ssr: false, loading: () => <div role="status">Chargement de l’éditeur…</div> },
);

/**
 * Sous-panneaux de la fiche en chargement a la demande.
 *
 * Chaque panneau n'est rendu que dans sa section (`section === ...` ci-dessous,
 * `cibleLogs` pour les journaux) : l'import statique chargeait donc boutique,
 * analytics, monitoring, paiements, operations et tout le module developpement
 * des l'ouverture de la fiche, alors que l'overview — la section par defaut —
 * n'en affiche aucun. Meme repli que l'editeur ci-dessus.
 */
const chargementPanneauFiche = () => <p className="muted" role="status">Chargement…</p>;
const OperationsSite = dynamic(
  () => import("./operations-site").then((module) => module.OperationsSite),
  { ssr: false, loading: chargementPanneauFiche },
);
const PanneauSiteAnalytics = dynamic(
  () => import("./panneau-site-analytics").then((module) => module.PanneauSiteAnalytics),
  { ssr: false, loading: chargementPanneauFiche },
);
const PanneauSiteMonitoring = dynamic(
  () => import("./panneau-site-monitoring").then((module) => module.PanneauSiteMonitoring),
  { ssr: false, loading: chargementPanneauFiche },
);
const PanneauSiteBoutique = dynamic(
  () => import("./panneau-site-boutique").then((module) => module.PanneauSiteBoutique),
  { ssr: false, loading: chargementPanneauFiche },
);
const PanneauSitePaiements = dynamic(
  () => import("./panneau-site-paiements").then((module) => module.PanneauSitePaiements),
  { ssr: false, loading: chargementPanneauFiche },
);
const PanneauResumeExecutif = dynamic(
  () => import("./panneau-resume-executif").then((module) => module.PanneauResumeExecutif),
  { ssr: false, loading: chargementPanneauFiche },
);
const JournauxDeploiement = dynamic(
  () => import("./panneau-developpement").then((module) => module.JournauxDeploiement),
  { ssr: false, loading: chargementPanneauFiche },
);

type Section = "overview" | "health" | "domain" | "billing" | "tickets" | "paiements" | "synthese" | "boutique" | "cms" | "technical" | "development";
/** La section dans laquelle la liste demande l'ouverture de la fiche (operations, liaison…). */
export type SectionFicheSite = Section;
type DonneesFiche = {
  site: {
    id: string;
    name: string;
    archived_at: string | null;
    public_access_disabled: boolean;
    public_access_verified: boolean;
    tenant: { name: string; slug: string; status: string } | null;
    url: string | null;
    domain: string | null;
    /** Echeance du domaine quand l'overview la renvoie (present = suivi reel). */
    domain_expires_at?: string | null;
    expiration_tracked: boolean;
    site_type: string;
    template_version: string;
    health: { reachable: boolean | null; probed_at: string | null; last_seen_at: string | null };
    development: {
      github_repository: string | null;
      vercel_project_id: string | null;
      deployment_status: string | null;
      deployment_id: string | null;
      deployment_updated_at: string | null;
    } | null;
  };
  permissions: {
    support: boolean;
    billing: boolean;
    security: boolean;
    development: boolean;
    development_edit: boolean;
    production_deploy: boolean;
    vercel_view: boolean;
    vercel_deploy: boolean;
    sites_manage: boolean;
    secrets_manage: boolean;
    github_manage: boolean;
  };
  tickets: { id: string; subject: string; status: string; priority: string; assigned_to: string | null; created_at: string }[] | null;
  invoices: {
    id: string; number: string; status: string; amount: string; issued_at: string;
    due_at: string | null; paid_at: string | null;
  }[] | null;
  credentials: { created_at: string; rotated_at: string | null; revoked_at: string | null }[] | null;
  /** Totaux reels de l'overview (ajout additif backend) : absents = repli honnete sur la liste tronquee. */
  compteurs?: CompteursFicheSite | null;
};

const SECTIONS: { id: Exclude<Section, "cms">; label: string }[] = [
  { id: "overview", label: "Aperçu" },
  { id: "health", label: "Santé" },
  { id: "domain", label: "Domaine" },
  { id: "billing", label: "Argent" },
  { id: "tickets", label: "Tickets" },
  { id: "paiements", label: "Paiements" },
  { id: "synthese", label: "Synthèse" },
  { id: "boutique", label: "Boutique" },
  { id: "technical", label: "Connexion technique" },
  { id: "development", label: "Déploiements" },
];

const ONGLETS: Partial<Record<Section, Tab>> = {
  billing: "billing",
  tickets: "support",
};

const AdminSiteCms = dynamic(
  () => import("../admin-site-cms").then((module) => module.AdminSiteCms),
  { ssr: false, loading: chargementPanneauFiche },
);

function etatSante(value: boolean | null): string {
  if (value === true) return "Joignable au dernier contrôle";
  if (value === false) return "Injoignable au dernier contrôle";
  return "État de disponibilité inconnu";
}

function StatutTicket({ value }: { value: string }) {
  const labels: Record<string, string> = { ouvert: "Ouvert", en_cours: "En cours", resolu: "Résolu" };
  return <span className="badge">{labels[value] ?? value}</span>;
}

/**
 * Historique borne des controles de disponibilite, dans la section Sante.
 *
 * Lecture seule via le relais console `sondes` (permission `sites.view`,
 * 20 derniers passages demandes), meme patron que le panneau monitoring :
 * un echec degrade en message explicite avec reessai — jamais en liste
 * vide. Une reponse valide sans passage dit « Aucun controle enregistre
 * pour le moment », fait distinct de l'erreur. `unreachable_since` vient
 * de la ligne site (champ additif, absent = aucune ligne) et n'est affiche
 * que si le dernier controle de la fiche dit aussi le site injoignable.
 */
function HistoriqueControles({ siteId, unreachableSince }: { siteId: string; unreachableSince?: string | null }) {
  const [donnees, setDonnees] = useState<HistoriqueSondes | null>(null);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);

  useEffect(() => {
    const controleur = new AbortController();
    async function charger() {
      setChargement(true);
      setErreur(null);
      try {
        const reponse = await fetch(
          `/api/admin/sites/${encodeURIComponent(siteId)}/sondes?limite=20`,
          { credentials: "same-origin", cache: "no-store", signal: controleur.signal },
        );
        const corps = (await reponse.json().catch(() => null)) as unknown;
        const normalise = reponse.ok ? normaliserSondes(corps) : null;
        if (!normalise) {
          throw new Error(
            corps && typeof corps === "object" && "error" in corps && typeof corps.error === "string"
              ? corps.error
              : "L’historique des contrôles de ce site est indisponible.",
          );
        }
        setDonnees(normalise);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "L’historique des contrôles de ce site est indisponible.");
      } finally {
        if (!controleur.signal.aborted) setChargement(false);
      }
    }
    void charger();
    return () => controleur.abort();
  }, [siteId, tentative]);

  const depuis = instantValideOuNull(unreachableSince);

  return (
    <section className={styles.historiqueControles} aria-labelledby="fiche-historique-controles">
      <h4 id="fiche-historique-controles">Historique des contrôles</h4>
      {depuis ? (
        <p className="muted">Injoignable depuis le {displayDate(depuis)} · {displayRelatif(depuis)}</p>
      ) : null}
      {chargement && !donnees ? <Squelette lignes={3} /> : null}
      {erreur ? (
        <div>
          <p className="notice error" role="alert">
            {erreur} L’historique des contrôles est indisponible pour le moment ; le reste de la fiche n’est pas affecté.
          </p>
          <button
            type="button"
            className={styles.action}
            disabled={chargement}
            onClick={() => setTentative((valeur) => valeur + 1)}>
            Réessayer
          </button>
        </div>
      ) : null}
      {donnees && donnees.sondes.length === 0 ? (
        <p className="muted">Aucun contrôle enregistré pour le moment</p>
      ) : null}
      {donnees && donnees.sondes.length > 0 ? (
        <>
          <ul className={styles.listeControles}>
            {donnees.sondes.map((sonde, index) => {
              const etat = etatSonde(sonde);
              return (
                <li key={`${sonde.probed_at}-${index}`}>
                  <Badge ton={etat.ton}>{etat.libelle}</Badge>
                  {sonde.http_status !== null ? <span className={styles.codeHttp}>HTTP {sonde.http_status}</span> : null}
                  <time dateTime={sonde.probed_at} title={displayDate(sonde.probed_at)}>{displayRelatif(sonde.probed_at)}</time>
                </li>
              );
            })}
          </ul>
          {donnees.sondes.length >= 20 ? (
            <p className="muted">Seuls les 20 contrôles les plus récents sont affichés.</p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export function FicheSite({
  site,
  sectionInitiale,
  onLiaisonMiseAJour,
  onClose,
  onNavigate,
  role,
  confirmer,
  onRenouvelerCles,
  onEditerExpirationDomaine,
  onChangerArchive,
  onSupprimerSite,
  onSupprimerEspace,
}: {
  site: Site | null;
  sectionInitiale?: SectionFicheSite | null;
  onLiaisonMiseAJour?: () => void;
  onClose: () => void;
  onNavigate: (tab: Tab) => void;
  role: NiveauAdministration;
  confirmer: (demande: DemandeConfirmation) => void;
  onRenouvelerCles: (site: Site) => Promise<boolean>;
  /** Renvoi a la ligne de la liste : ferme la fiche et ouvre le dialogue d'echeance existant du panneau. */
  onEditerExpirationDomaine?: (site: Site) => void;
  onChangerArchive: (site: Site, action: "archiver" | "restaurer" | "reprendre", motif?: string, commentaire?: string) => Promise<boolean>;
  onSupprimerSite: (site: Site, confirmation: string, options?: OptionsSuppressionSite) => Promise<boolean>;
  onSupprimerEspace: (site: Site, confirmation: string) => Promise<boolean>;
}) {
  const [section, setSection] = useState<Section>(sectionInitiale ?? "overview");
  const [sectionDemandeeAppliquee, setSectionDemandeeAppliquee] = useState<SectionFicheSite | null>(null);

  // La liste demande parfois la fiche directement sur les operations
  // (deployer, redeployer) : la section suit la demande, sans remonter la fiche.
  if (sectionInitiale && sectionInitiale !== sectionDemandeeAppliquee) {
    setSectionDemandeeAppliquee(sectionInitiale);
    setSection(sectionInitiale);
  }
  const [donnees, setDonnees] = useState<DonneesFiche | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tentative, setTentative] = useState(0);
  const [editeurOuvert, setEditeurOuvert] = useState(false);
  const [donneesIntegrations, setDonneesIntegrations] = useState<{
    siteId: string;
    valeur: Integrations;
  } | null>(null);
  const [cibleLogs, setCibleLogs] = useState<CibleLogs | null>(null);
  const [chargementIntegrations, setChargementIntegrations] = useState(false);
  const [erreurIntegrations, setErreurIntegrations] = useState<string | null>(null);
  const [tentativeIntegrations, setTentativeIntegrations] = useState(0);
  /**
   * Lien du premier deploiement lance depuis les operations : il vit ici pour
   * survivre au rechargement de la fiche qui suit le deploiement (le panneau
   * des operations est alors demonter pendant la lecture de l'overview).
   */
  const [premierDeploiement, setPremierDeploiement] = useState<PremierDeploiement | null>(null);
  const [adresseLiaison, setAdresseLiaison] = useState("");
  const [depotLiaison, setDepotLiaison] = useState("");
  const [projetLiaison, setProjetLiaison] = useState("");
  const [sauvegardeLiaison, setSauvegardeLiaison] = useState(false);
  const [erreurLiaison, setErreurLiaison] = useState<string | null>(null);
  const [champErreurLiaison, setChampErreurLiaison] = useState<"adresse" | "depot" | "projet" | null>(null);
  const [infoLiaison, setInfoLiaison] = useState<string | null>(null);
  // Suggestions detectees (projet Vercel / depot GitHub), lues paresseusement
  // a l'ouverture de la section Developpement quand un champ n'est pas lie —
  // comme les integrations, jamais au chargement de la fiche.
  const [suggestionsFiche, setSuggestionsFiche] = useState<{
    siteId: string;
    valeur: SuggestionsSite;
  } | null>(null);
  const [suggestionsFicheEnChargement, setSuggestionsFicheEnChargement] = useState(false);
  const [erreurSuggestionsFiche, setErreurSuggestionsFiche] = useState<string | null>(null);
  const [tentativeSuggestions, setTentativeSuggestions] = useState(0);
  const [liaisonDetecteeEnCours, setLiaisonDetecteeEnCours] = useState(false);

  useEffect(() => {
    if (!site) return;
    const siteId = site.id;
    const controller = new AbortController();
    async function charger() {
      setChargement(true);
      setErreur(null);
      setDonnees(null);
      try {
        const response = await fetch(`/api/admin/sites/${encodeURIComponent(siteId)}/overview`, {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => null) as DonneesFiche | { error?: string } | null;
        if (!response.ok || !payload || !("site" in payload)) {
          throw new Error(payload && "error" in payload ? payload.error : "La fiche du site est indisponible.");
        }
        setDonnees(payload);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreur(cause instanceof Error ? cause.message : "La fiche du site est indisponible.");
      } finally {
        if (!controller.signal.aborted) setChargement(false);
      }
    }
    void charger();
    return () => controller.abort();
  }, [site, tentative]);

  /*
   * Les integrations vivent sur leur propre route et ne sont lues qu'a
   * l'ouverture de la section Developpement : la fiche s'affiche vite, et
   * GitHub, Vercel et Supabase ne sont interroges que si l'operateur les
   * regarde. Le bouton Actualiser relance cette lecture sans recharger la
   * fiche entiere.
   */
  useEffect(() => {
    if (!site || section !== "development" || !donnees?.permissions.development) return;
    const siteId = site.id;
    const controller = new AbortController();

    async function chargerIntegrations() {
      setChargementIntegrations(true);
      setErreurIntegrations(null);
      try {
        const response = await fetch(
          `/api/admin/sites/integrations?site_id=${encodeURIComponent(siteId)}`,
          { credentials: "same-origin", cache: "no-store", signal: controller.signal },
        );
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
              ? payload.error
              : "Les intégrations de ce site sont indisponibles.",
          );
        }
        setDonneesIntegrations({ siteId, valeur: payload as Integrations });
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setErreurIntegrations(
          cause instanceof Error ? cause.message : "Les intégrations de ce site sont indisponibles.",
        );
      } finally {
        if (!controller.signal.aborted) setChargementIntegrations(false);
      }
    }

    void chargerIntegrations();
    return () => controller.abort();
  }, [site, section, donnees?.permissions.development, tentativeIntegrations]);

  const detail = donnees?.site;

  // Les champs de liaison se pre-remplissent depuis le detail charge, et se
  // resynchronisent uniquement quand ce detail change (chargement, recharge
  // apres un enregistrement reussi) — jamais pendant la frappe.
  const urlDetail = detail?.url ?? "";
  const depotDetail = detail?.development?.github_repository ?? "";
  const projetDetail = detail?.development?.vercel_project_id ?? "";
  const [liaisonSynchronisee, setLiaisonSynchronisee] = useState({ url: "", depot: "", projet: "" });
  if (
    liaisonSynchronisee.url !== urlDetail ||
    liaisonSynchronisee.depot !== depotDetail ||
    liaisonSynchronisee.projet !== projetDetail
  ) {
    setLiaisonSynchronisee({ url: urlDetail, depot: depotDetail, projet: projetDetail });
    setAdresseLiaison(urlDetail);
    setDepotLiaison(depotDetail);
    setProjetLiaison(projetDetail);
  }

  /*
   * Les suggestions detectees ne sont lues qu'a l'ouverture de la section
   * Developpement, quand un champ n'est pas lie et que le role peut lier
   * (`sites.manage`, la permission de la route suggestions). Meme paresse
   * que les integrations ci-dessus : la fiche s'affiche sans les payer.
   */
  const siteIdPourSuggestions = site?.id ?? null;
  const manqueProjetPourSuggestions = !detail?.development?.vercel_project_id;
  const manqueDepotPourSuggestions = !detail?.development?.github_repository;
  const peutLierPourSuggestions = donnees?.permissions.sites_manage === true;
  useEffect(() => {
    if (
      !siteIdPourSuggestions ||
      section !== "development" ||
      !peutLierPourSuggestions ||
      (!manqueProjetPourSuggestions && !manqueDepotPourSuggestions)
    ) {
      return;
    }
    let annule = false;
    async function chargerSuggestions() {
      setSuggestionsFicheEnChargement(true);
      setErreurSuggestionsFiche(null);
      try {
        const suggestions = await chargerSuggestionsSite(siteIdPourSuggestions as string);
        if (!annule) setSuggestionsFiche({ siteId: siteIdPourSuggestions as string, valeur: suggestions });
      } catch (cause) {
        if (!annule) {
          setErreurSuggestionsFiche(
            cause instanceof Error ? cause.message : "La détection du projet Vercel et du dépôt GitHub a échoué.",
          );
        }
      } finally {
        if (!annule) setSuggestionsFicheEnChargement(false);
      }
    }
    void chargerSuggestions();
    return () => {
      annule = true;
    };
  }, [
    siteIdPourSuggestions,
    section,
    peutLierPourSuggestions,
    manqueProjetPourSuggestions,
    manqueDepotPourSuggestions,
    tentativeSuggestions,
  ]);

  const suggestionsDuSite =
    suggestionsFiche && site && suggestionsFiche.siteId === site.id ? suggestionsFiche.valeur : null;

  /**
   * Lie la reference detectee proposee par mgs, sans champ a taper : meme
   * PATCH que le formulaire manuel ci-dessous, apres confirmation. Le
   * succes rend le lien de mgs et relit la fiche et la liste ; le refus
   * s'affiche tel quel dans la section liaison.
   */
  function lierSuggestionDetectee(
    corps: Record<string, string> | null,
    libelleDetecte: string,
    nature: string,
    description: string,
    refus: string,
  ) {
    if (!site) return;
    if (!corps) {
      setErreurLiaison(refus);
      return;
    }
    const nomSite = site.name;
    const idSite = site.id;
    setErreurLiaison(null);
    setInfoLiaison(null);
    demanderLiaisonDetectee({
      site: { id: idSite, name: nomSite },
      confirmer,
      libelleDetecte,
      nature,
      description,
      corps,
      onEnCours: setLiaisonDetecteeEnCours,
      onErreur: (message) => setErreurLiaison(message),
      onSucces: (reponse) => {
        setInfoLiaison(
          reponse.url_publique
            ? `Liaison de « ${nomSite} » enregistrée. Adresse publique : ${reponse.url_publique}`
            : `Liaison de « ${nomSite} » enregistrée.`,
        );
        setSuggestionsFiche(null);
        setTentativeSuggestions((valeur) => valeur + 1);
        setTentative((valeur) => valeur + 1);
        onLiaisonMiseAJour?.();
      },
    });
  }

  /**
   * Enregistre la liaison modifiee : seuls les champs changes partent vers
   * `PATCH /v1/admin/sites/{siteId}` de mgs, qui les verifie aupres des
   * fournisseurs. Un champ efface n'est jamais un succes silencieux.
   */
  async function enregistrerLiaison(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!site || !detail || sauvegardeLiaison) return;
    setErreurLiaison(null);
    setChampErreurLiaison(null);
    setInfoLiaison(null);
    const corps: Record<string, string> = {};

    if (adresseLiaison.trim() !== urlDetail.trim()) {
      const construit = corpsLiaisonAdresse(adresseLiaison);
      if (!construit) {
        setErreurLiaison(
          adresseLiaison.trim()
            ? "L’adresse publique doit être une URL HTTPS réelle (pas d’adresse en .invalid)."
            : "L’adresse publique ne peut pas être effacée ici : indiquez la nouvelle adresse HTTPS réelle.",
        );
        setChampErreurLiaison("adresse");
        document.getElementById("liaison-adresse")?.focus();
        return;
      }
      Object.assign(corps, construit);
    }
    if (depotLiaison.trim() !== depotDetail.trim()) {
      const construit = corpsLiaisonDepot(depotLiaison);
      if (!construit) {
        setErreurLiaison(
          depotLiaison.trim()
            ? "Le dépôt doit être au format propriétaire/dépôt."
            : "Le dépôt ne peut pas être effacé ici : indiquez le nouveau dépôt ou laissez la valeur en place.",
        );
        setChampErreurLiaison("depot");
        document.getElementById("liaison-depot")?.focus();
        return;
      }
      Object.assign(corps, construit);
    }
    if (projetLiaison.trim() !== projetDetail.trim()) {
      const construit = corpsLiaisonProjet(projetLiaison);
      if (!construit) {
        setErreurLiaison(
          projetLiaison.trim()
            ? "L’identifiant du projet Vercel doit commencer par « prj_ »."
            : "Le projet Vercel ne peut pas être effacé ici : indiquez le nouvel identifiant ou laissez la valeur en place.",
        );
        setChampErreurLiaison("projet");
        document.getElementById("liaison-projet")?.focus();
        return;
      }
      Object.assign(corps, construit);
    }
    if (Object.keys(corps).length === 0) {
      setErreurLiaison("Aucune modification à enregistrer.");
      document.getElementById("liaison-adresse")?.focus();
      return;
    }

    setSauvegardeLiaison(true);
    try {
      const reponse = await patchLiaisonSite(site.id, corps);
      setInfoLiaison(
        reponse.url_publique
          ? `Liaison de « ${site.name} » enregistrée. Adresse publique : ${reponse.url_publique}`
          : `Liaison de « ${site.name} » enregistrée.`,
      );
      setTentative((valeur) => valeur + 1);
      onLiaisonMiseAJour?.();
    } catch (cause) {
      setErreurLiaison(cause instanceof Error ? cause.message : "La liaison n’a pas été enregistrée.");
      document.getElementById("liaison-adresse")?.focus();
    } finally {
      setSauvegardeLiaison(false);
    }
  }
  /** Les operations n'ont de sens que si la plateforme connait le projet Vercel du site. */
  const vercelProjectIdPourOperations = detail?.development?.vercel_project_id ?? null;
  const [actionDeploymentId, setActionDeploymentId] = useState<string | null>(null);
  const [erreurDeployment, setErreurDeployment] = useState<string | null>(null);
  const [rafraichissementArmed, setRafraichissementArmed] = useState(0);

  /**
   * Apres une operation de deploiement, on reactualise la vue d'integrations
   * plusieurs fois automatiquement (la READY met quelques instants a
   * apparaitre chez Vercel) : 4 relances a 15 s, sans boucle infinie.
   */
  useEffect(() => {
    if (rafraichissementArmed === 0) return;
    let compte = 0;
    const intervalle = window.setInterval(() => {
      compte += 1;
      if (compte > 4) {
        window.clearInterval(intervalle);
        return;
      }
      setTentativeIntegrations((valeur) => valeur + 1);
    }, 15_000);
    return () => window.clearInterval(intervalle);
  }, [rafraichissementArmed]);

  const armerRafraichissement = () => setRafraichissementArmed((valeur) => valeur + 1);

  /** Retablir la production sur un deploiement READY — resout un incident en secondes, sans rebuild. */
  const demanderRetablissementDeploiement = (deploiement: Deployment) => {
    if (!site) return;
    const suffixe = deploiement.id.slice(-6);
    const reference = [deploiement.branch, deploiement.commit].filter(Boolean).join(" · ") || "branche/commit inconnus";
    confirmer({
      titre: `Rétablir la production sur le déploiement …${suffixe} ?`,
      description:
        `Vercel pointera immédiatement le trafic de production de « ${site.name} » sur ce déploiement : ${reference}. Aucun rebuild n’est déclenché : les alias changent, la version actuellement servie reste conservée dans l’historique. Erreur de manipulation possible dans les secondes qui suivent — vérifiez l’URL publique ensuite.`,
      libelleConfirmer: "Rétablir cette version",
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez le nom exact du site : ${site.name}`,
        valeur: site.name,
      },
      action: async () => {
        setActionDeploymentId(deploiement.id);
        setErreurDeployment(null);
        try {
          const reponse = await fetchAvecReauthentification(
            `/api/admin/sites/${encodeURIComponent(site.id)}/deployments/${encodeURIComponent(deploiement.id)}/promote`,
            { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
          );
          // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
          if (estAnnulationStepUp(reponse)) return;
          const corps = (await reponse.json().catch(() => null)) as { error?: unknown } | null;
          if (!reponse.ok) {
            throw new Error(typeof corps?.error === "string" ? corps.error : "Le rétablissement a échoué.");
          }
          setTentativeIntegrations((valeur) => valeur + 1);
          armerRafraichissement();
        } catch (cause) {
          setErreurDeployment(cause instanceof Error ? cause.message : "Le rétablissement a échoué.");
        } finally {
          setActionDeploymentId(null);
        }
      },
    });
  };

  /** Annule un deploiement en cours — irreversible, le build ne reprendra pas. */
  const demanderAnnulationDeploiement = (deploiement: Deployment) => {
    if (!site) return;
    const suffixe = deploiement.id.slice(-6);
    confirmer({
      titre: `Annuler le déploiement …${suffixe} ?`,
      description:
        `La construction (ou la mise en file) de ce déploiement de « ${site.name} » sera stoppée. L’annulation est IRREVERSIBLE : le déploiement ne reprendra pas et devra être relancé. La production actuelle n’est pas touchée.`,
      libelleConfirmer: "Annuler le déploiement",
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez les 6 derniers caractères de l’identifiant : ${suffixe}`,
        valeur: suffixe,
      },
      action: async () => {
        setActionDeploymentId(deploiement.id);
        setErreurDeployment(null);
        try {
          const reponse = await fetchAvecReauthentification(
            `/api/admin/sites/${encodeURIComponent(site.id)}/deployments/${encodeURIComponent(deploiement.id)}/cancel`,
            { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
          );
          // Échap : aucun code saisi, rien n'est fait et rien n'est dit.
          if (estAnnulationStepUp(reponse)) return;
          const corps = (await reponse.json().catch(() => null)) as { error?: unknown } | null;
          if (!reponse.ok) {
            throw new Error(typeof corps?.error === "string" ? corps.error : "L’annulation a échoué.");
          }
          setTentativeIntegrations((valeur) => valeur + 1);
          armerRafraichissement();
        } catch (cause) {
          setErreurDeployment(cause instanceof Error ? cause.message : "L’annulation a échoué.");
        } finally {
          setActionDeploymentId(null);
        }
      },
    });
  };
  const permissions = donnees?.permissions;
  /* Les sections suivent les permissions de l'overview, comme les onglets de
     la navigation principale suivent le role : une section cachee ne mene
     plus a un refus apres coup, et son compteur disparait avec elle. Tant que
     l'overview n'a pas repondu, tout reste visible (voir sections-fiche-site). */
  const sectionsVisibles: { id: Section; label: string }[] = sectionsFicheVisibles(SECTIONS, {
    permissions,
    role,
    siteType: detail?.site_type,
  });
  if (roleAutorisePermission(role, "sites.view")) {
    sectionsVisibles.push({ id: "cms", label: "CMS" });
  }
  // Repli pendant le rendu, comme `sectionDemandeeAppliquee` plus haut : une
  // section demandee mais desormais invisible (permissions relues, type relu)
  // retombe sur l'Apercu au lieu d'afficher un refus apres coup.
  if (
    permissions &&
    detail &&
    !(section === "cms"
      ? roleAutorisePermission(role, "sites.view")
      : estSectionFicheVisible(section, { permissions, role, siteType: detail.site_type }))
  ) {
    setSection("overview");
  }
  /* Compteurs discrets des onglets Facturation et Tickets : `compteurs` de
     l'overview quand il est present, sinon la longueur de la liste tronquee
     lue « 20+ » a la limite serveur (voir `libelleCompteurOnglet`). */
  const libelleCompteurFactures = libelleCompteurOnglet(
    donnees?.compteurs,
    "factures",
    donnees?.invoices?.length ?? 0,
  );
  const libelleCompteurTickets = libelleCompteurOnglet(
    donnees?.compteurs,
    "tickets",
    donnees?.tickets?.length ?? 0,
  );
  /* Garde d'archivage : l'overview renvoie `permissions.sites_manage`, le meme
     droit que la route d'archive exige (plus le code personnel cote console). */
  const peutArchiverSite = permissions?.sites_manage === true;
  const integrationsDuSite =
    donneesIntegrations && donneesIntegrations.siteId === site?.id ? donneesIntegrations.valeur : null;
  // Une adresse fictive (.invalid, illisible) reste affichee telle quelle,
  // mais n'est jamais rendue comme un lien : seul un lien reel est cliquable.
  const urlSite = adressePubliqueInvalide(detail?.url) ? null : urlHttpExterne(detail?.url);
  // Debut d'indisponibilite continue (champ additif de la ligne site) : relu
  // defensivement, et seulement quand le dernier controle dit aussi le site
  // injoignable — jamais deux verdicts contradictoires sur le meme ecran.
  const injoignableDepuis =
    !detail?.archived_at && detail?.health.reachable === false
      ? instantValideOuNull(site?.unreachable_since)
      : null;
  const statutSite = detail?.archived_at
    ? detail.public_access_disabled
      ? detail.public_access_verified
        ? "Suspendu · URL publique bloquée et vérifiée"
        : "Protection Vercel enregistrée · URL publique à vérifier"
      : detail.url || detail.development?.vercel_project_id
        ? "Ancienne archive · accès public à vérifier"
        : "Désactivé · aucun déploiement public relié"
    : detail?.tenant && libelleStatutEspace(detail.tenant.status) === "Suspendu"
      ? "Espace client suspendu · protection de l’URL publique à vérifier"
      : detail?.tenant && espaceEstActif(detail.tenant.status)
        ? "Actif"
        : "État de l’espace client inconnu · accès public à vérifier";
  // Le verdict de la fiche est celui de la liste (`etatSiteBadge`, rendu dans
  // l'en-tete ci-dessous) : une seule formulation de la disponibilite. Le
  // statut de l'espace reste affiche a part, libelle comme tel, dans le
  // detail « Informations du projet ».
  const depotGitHub = integrationsDuSite?.github?.repository ?? null;
  const derniersDeploiements = integrationsDuSite?.vercel?.deployments?.slice(0, 3) ?? [];
  const dernierDeploiementVercel = derniersDeploiements[0] ?? null;
  const supabase = integrationsDuSite?.supabase ?? null;
  // Deux faits par fournisseur, comme dans la liste : le rattachement en base
  // (le detail `development` ci-dessous) et la connexion fournisseur prouvee
  // par les integrations deja chargees pour cette section. Un depot lu
  // (`depotGitHub`) ou une lecture Vercel sans erreur prouve la connexion ;
  // l'erreur explicite des integrations est la cause ; sans integrations
  // chargees, ni preuve ni cause ne sont inventees.
  const decisionGithubFiche = decisionLiaisonFournisseur({
    present: Boolean(detail?.development?.github_repository),
    preuveVerifiee: Boolean(depotGitHub),
    causeCourte: depotGitHub ? null : (integrationsDuSite?.github.error ?? null),
    titreAbsent: "Aucun dépôt GitHub référencé pour ce site",
    titreLieNonVerifie: "Connexion fournisseur non vérifiée depuis cette fiche",
    titreConnecte: "Dépôt GitHub lu avec succès lors du chargement des intégrations",
  });
  const erreurVercelFiche = integrationsDuSite?.vercel?.error ?? null;
  // Archivage, reprise de suspension et restauration d'un site relie a Vercel
  // ecrivent chez le fournisseur : avec une erreur deja lue, ces gestes sont
  // desactives avant la confirmation. Sans projet ni protection sauvegardee,
  // le geste reste local et n'est pas bloque.
  const blocageVercelArchive =
    Boolean(erreurVercelFiche) &&
    (Boolean(detail?.development?.vercel_project_id) || detail?.public_access_disabled === true);
  const decisionVercelFiche = decisionLiaisonFournisseur({
    present: Boolean(detail?.development?.vercel_project_id),
    preuveVerifiee: Boolean(integrationsDuSite) && !erreurVercelFiche,
    causeCourte: erreurVercelFiche
      ? libelleCauseStatutSite({ code: null, message: erreurVercelFiche })
      : null,
    jetonVercelInvalide: estCauseJetonVercelInvalide({ code: null, message: erreurVercelFiche }),
    titreAbsent: "Aucun projet Vercel référencé pour ce site",
    titreLieNonVerifie: "Connexion fournisseur non vérifiée depuis cette fiche",
    titreConnecte: "Projet Vercel interrogé avec succès lors du chargement des intégrations",
  });
  const libelleConnexionGithubFiche =
    decisionGithubFiche.etat === "lie-connecte"
      ? "Connecté"
      : decisionGithubFiche.etat === "lie-a-verifier"
        ? `Connexion à vérifier — ${decisionGithubFiche.causeCourte ?? ""}`
        : "Non vérifiée";
  const libelleConnexionVercelFiche =
    decisionVercelFiche.etat === "lie-connecte"
      ? "Connecté"
      : decisionVercelFiche.etat === "lie-a-verifier"
        ? `Connexion à vérifier — ${decisionVercelFiche.causeCourte ?? ""}`
        : "Non vérifiée";

  return (
    <>
    <Drawer
      open={Boolean(site) && !editeurOuvert}
      size="wide"
      title={site ? `Fiche du site · ${site.name}` : "Fiche du site"}
      description={site?.tenant?.name ?? "Espace client inconnu"}
      onClose={onClose}>
      <div className={styles.contenu}>
        <nav className={styles.navigation} aria-label="Sections de la fiche du site">
          {sectionsVisibles.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={!permissions}
              title={!permissions ? "Chargement des droits d’accès…" : undefined}
              aria-current={section === item.id ? "page" : undefined}
              onClick={() => setSection(item.id)}>
              {item.label}
              {item.id === "billing" && libelleCompteurFactures ? (
                <span className={styles.compteurOnglet}>{libelleCompteurFactures}</span>
              ) : null}
              {item.id === "tickets" && libelleCompteurTickets ? (
                <span className={styles.compteurOnglet}>{libelleCompteurTickets}</span>
              ) : null}
            </button>
          ))}
        </nav>

        {chargement && <Squelette lignes={3} />}
        {erreur && (
          <div>
            <p className="notice error" role="alert">{erreur}</p>
            <button className={styles.action} type="button" onClick={() => setTentative((value) => value + 1)}>
              Réessayer
            </button>
          </div>
        )}

        {!chargement && !erreur && detail && section === "overview" && (
          <section className={styles.panneau} aria-labelledby="fiche-apercu">
            <h3 id="fiche-apercu">Aperçu du site</h3>
            <div className={styles.heroSite}>
              <span className={styles.monogrammeSite} aria-hidden="true">
                {detail.name.trim().charAt(0).toLocaleUpperCase("fr-FR") || "S"}
              </span>
              <div className={styles.identiteSite}>
                <div className={styles.badgesSite}>
                  {site ? etatSiteBadge(site) : null}
                  <span className={styles.typeSite}>{libelleTypeSite(detail.site_type)}</span>
                </div>
                <strong>{detail.name}</strong>
                <span>{detail.tenant?.name ?? "Espace client inconnu"}</span>
                {detail.url ? (
                  <span className={styles.domaineSite}>{detail.url.replace(/^https?:\/\//, "")}</span>
                ) : null}
              </div>
              {urlSite && !detail.archived_at && (
                <a className={styles.lienSite} href={urlSite} target="_blank" rel="noreferrer noopener">
                  Visiter le site <span aria-hidden="true">↗</span>
                </a>
              )}
            </div>
            <section className={styles.panneauActions} aria-labelledby="fiche-resume-sante">
              <h4 id="fiche-resume-sante">Santé du site</h4>
              <p>{detail.archived_at ? statutSite : etatSante(detail.health.reachable)}</p>
              <dl>
                <div><dt>Dernier contrôle de disponibilité</dt><dd>{detail.archived_at ? "Non actualisé pendant l’archivage" : displayDate(detail.health.probed_at)}</dd></div>
                {injoignableDepuis ? (
                  <div><dt>Indisponibilité continue</dt><dd>Injoignable depuis le {displayDate(injoignableDepuis)} · {displayRelatif(injoignableDepuis)}</dd></div>
                ) : null}
                <div><dt>Dernier appel authentifié</dt><dd>{displayDate(detail.health.last_seen_at)}</dd></div>
                <div><dt>Dernier déploiement</dt><dd>{detail.development?.deployment_status ? `${libelleStatutDeploiement(detail.development.deployment_status)} · ${displayDate(detail.development.deployment_updated_at)}` : "Aucun état reçu"}</dd></div>
              </dl>
              <div className={styles.actionsSite}>
                <button className={styles.action} type="button" onClick={() => setSection("health")}>
                  Voir la santé détaillée
                </button>
              </div>
            </section>
            {permissions?.development && detail.development?.github_repository && (
              <section className={styles.panneauActions} aria-labelledby="fiche-acces-developpement">
                <h4 id="fiche-acces-developpement">Code et développement</h4>
                <p>Consultez les fichiers du dépôt et travaillez sur une branche de développement, sans modifier directement la production.</p>
                <button
                  className={styles.action}
                  type="button"
                  onClick={() => setEditeurOuvert(true)}>
                  Ouvrir l’éditeur de code
                </button>
              </section>
            )}
            <h4 className={styles.sousTitreSite}>Informations du projet</h4>
            <dl>
              <div><dt>Espace client</dt><dd>{detail.tenant?.name ?? "Espace client inconnu"}</dd></div>
              <div>
                <dt>État de l’espace</dt>
                <dd>
                  {libelleStatutEspace(detail.tenant?.status)}
                </dd>
              </div>
              <div><dt>Type de site</dt><dd>{libelleTypeSite(detail.site_type)}</dd></div>
              <div><dt>Version du modèle</dt><dd>{detail.template_version || nonRenseigneAccorde("Version")}</dd></div>
              <div><dt>Adresse publique</dt><dd>
                {detail.archived_at
                  ? detail.url
                    ? <>{urlSite ? <a href={urlSite} target="_blank" rel="noreferrer noopener">Vérifier l’URL publique</a> : detail.url} · {detail.public_access_verified ? "blocage public vérifié" : detail.public_access_disabled ? "protection Vercel enregistrée, accès à vérifier" : "accès public à vérifier"}</>
                    : nonRenseigneAccorde("Adresse")
                  : urlSite ? <a href={urlSite} target="_blank" rel="noreferrer noopener">{detail.url}</a> : detail.url ?? nonRenseigneAccorde("Adresse")}
              </dd></div>
              <div><dt>Dernier appel authentifié</dt><dd>{displayDate(detail.health.last_seen_at)}</dd></div>
            </dl>
            <section className={`${styles.panneauActions} ${styles.panneauDangereux}`} aria-labelledby="fiche-actions-site">
              <h4 id="fiche-actions-site">Archiver ou supprimer</h4>
              <p>
                L’archivage bloque les appels à la plateforme et applique la protection Vercel du projet lorsqu’il est relié. Vérifiez l’URL publique après l’opération ; l’archivage ne supprime pas les données, le dépôt GitHub ni le projet Vercel.
                La suppression définitive d’un site archivé est réservée au propriétaire.
              </p>
              <div className={styles.actionsSite}>
                <button
                  className={styles.action}
                  type="button"
                  disabled={!peutArchiverSite || blocageVercelArchive}
                  title={
                    blocageVercelArchive
                      ? "Vercel indisponible : vérifiez les Connexions fournisseurs avant cette action."
                      : peutArchiverSite
                        ? undefined
                        : "Réservé aux rôles autorisés à gérer les sites (sites.manage)"
                  }
                  onClick={() => {
                    if (!site) return;
                    const action = detail.archived_at ? "restaurer" : "archiver";
                    if (action === "archiver") {
                      // Motif ferme + inventaire affiche avant confirmation.
                      void (async () => {
                        const inventaire = await inventaireSuspension(site.id);
                        confirmer({
                          titre: `Archiver « ${site.name} » ?`,
                          description: site.url && !detail.development?.vercel_project_id
                            ? "Aucun projet Vercel n’est relié à cette adresse publique. La demande sera refusée pour éviter de présenter le site comme suspendu alors qu’il peut rester accessible."
                            : detail.development?.vercel_project_id
                              ? "Les appels aux API de la plateforme seront refusés, la protection Vercel sera appliquée au projet relié et la variable SITE_SUSPENDED prendra le relais si une URL résiste. Chaque URL listée sera vérifiée par requête HTTP réelle."
                              : "Les appels aux API de la plateforme seront refusés. Aucun projet ou domaine public n’est relié ; les données et le dépôt restent conservés.",
                          libelleConfirmer: "Archiver le site",
                          selectMotif: {
                            libelle: LIBELLE_MOTIF_SUSPENSION,
                            libelleCommentaire: LIBELLE_COMMENTAIRE_SUSPENSION,
                            options: [...MOTIFS_SUSPENSION],
                          },
                          apercu: { libelle: LIBELLE_APERCU_SUSPENSION, lignes: inventaire.lignes, enChargement: false },
                          action: async (_options, motif, commentaire) => {
                            if (await onChangerArchive(site, "archiver", motif, commentaire)) onClose();
                          },
                        });
                      })();
                      return;
                    }
                    confirmer({
                      titre: `Réactiver « ${site.name} » ?`,
                      description: detail.public_access_disabled
                        ? "Le site sortira des archives et la protection Vercel précédente sera rétablie. L’URL publique sera vérifiée par requête HTTP réelle."
                        : "Le site sortira des archives et les appels à la plateforme seront rétablis. Vérifiez la configuration publique du domaine.",
                      libelleConfirmer: "Réactiver le site",
                      action: async () => {
                        if (await onChangerArchive(site, "restaurer")) onClose();
                      },
                    });
                  }}>
                  {detail.archived_at ? "Réactiver le site" : "Archiver le site"}
                </button>
                {detail.archived_at && !detail.public_access_verified && (
                  <button
                    className={styles.action}
                    type="button"
                    disabled={!peutArchiverSite || blocageVercelArchive}
                    title={
                      blocageVercelArchive
                        ? "Vercel indisponible : vérifiez les Connexions fournisseurs avant cette action."
                        : peutArchiverSite
                          ? undefined
                          : "Réservé aux rôles autorisés à gérer les sites (sites.manage)"
                    }
                    onClick={() => {
                      if (!site) return;
                      confirmer({
                        titre: `Reprendre la suspension de « ${site.name} » ?`,
                        description: "Les couches de blocage seront rejouées (pause, protection SSO, SITE_SUSPENDED) et chaque URL publique sera revérifiée par requête HTTP réelle. Le motif de la suspension d'origine est conservé.",
                        libelleConfirmer: "Reprendre la suspension",
                        action: async () => {
                          if (await onChangerArchive(site, "reprendre")) onClose();
                        },
                      });
                    }}>
                    Reprendre la suspension
                  </button>
                )}
                {role === "owner" && detail.archived_at && (
                  <button
                    className={`${styles.action} ${styles.actionDanger}`}
                    type="button"
                    onClick={() => {
                      if (!site) return;
                      confirmer({
                        titre: `Supprimer définitivement « ${site.name} » ?`,
                        description:
                          "La suppression est définitive ; archivez le site à la place pour une désactivation réversible. Choisissez les ressources à supprimer ou à conserver. Les ressources partagées avec un autre site ne seront jamais supprimées.",
                        libelleConfirmer: "Supprimer le site définitivement",
                        ton: "rouge",
                        options: optionsConfirmationSuppressionSite(),
                        saisieRequise: {
                          libelle: `Saisissez le nom exact du site : ${site.name}`,
                          valeur: site.name,
                        },
                        action: async (options) => {
                          if (await onSupprimerSite(site, site.name, lireOptionsSuppressionSite(options))) onClose();
                        },
                      });
                    }}>
                    Supprimer le site définitivement
                  </button>
                )}
                {role === "owner" && detail.archived_at && (
                  <button
                    className={`${styles.action} ${styles.actionDanger}`}
                    type="button"
                    onClick={() => {
                      if (!site) return;
                      confirmer({
                        titre: `Supprimer la fiche et le dépôt de « ${site.name} » ?`,
                        description:
                          "La fiche et les données de plateforme seront supprimées. Le dépôt GitHub sera supprimé s’il n’est pas partagé. Le projet et les déploiements Vercel ne seront ni vérifiés ni modifiés : l’URL publique peut rester en ligne, mais le dépôt supprimé ne pourra plus alimenter de nouveaux déploiements.",
                        libelleConfirmer: "Supprimer en conservant Vercel",
                        ton: "rouge",
                        options: optionsConfirmationSuppressionSite(true),
                        saisieRequise: {
                          libelle: `Saisissez le nom exact du site : ${site.name}`,
                          valeur: site.name,
                        },
                        action: async (options) => {
                          if (await onSupprimerSite(site, site.name, lireOptionsSuppressionSite(options, true))) onClose();
                        },
                      });
                    }}>
                    Supprimer la fiche et le dépôt, conserver Vercel
                  </button>
                )}
                {role === "owner" && (
                  <button
                    className={`${styles.action} ${styles.actionDanger}`}
                    type="button"
                    disabled={!detail.archived_at || !detail.tenant?.slug}
                    onClick={() => {
                      if (!site || !detail.tenant?.slug) return;
                      const slug = detail.tenant.slug;
                      confirmer({
                        titre: `Supprimer définitivement « ${detail.tenant?.name ?? site.name} » et tous ses sites ?`,
                        description:
                          "Cette action supprime l’espace client, tous ses sites archivés et leurs données dans la console. Les dépôts GitHub et projets Vercel sont supprimés sauf s’ils sont partagés avec un autre espace client ; dans ce cas, l’opération est refusée. Les bases propres aux applications clientes ne sont pas effacées automatiquement ; les comptes de connexion partagés et l’historique sont conservés. Archivez d’abord tous les sites du client.",
                        libelleConfirmer: "Supprimer le client définitivement",
                        ton: "rouge",
                        saisieRequise: {
                          libelle: `Saisissez l’identifiant technique du client : ${slug}`,
                          valeur: slug,
                        },
                        action: async () => {
                          if (await onSupprimerEspace(site, slug)) onClose();
                        },
                      });
                    }}>
                    Supprimer le client définitivement
                  </button>
                )}
              </div>
              {!peutArchiverSite ? (
                <p className="muted">Lecture seule : l’archivage, la restauration et la reprise de suspension exigent le droit de gestion des sites (sites.manage), avec confirmation par code personnel.</p>
              ) : null}
              {!detail.archived_at && role === "owner" && (
                <small className="muted">Archivez ce site avant sa suppression définitive. Les autres projets du client ne seront pas supprimés.</small>
              )}
              {!detail.archived_at && detail.url && !detail.development?.vercel_project_id && (
                <small className="muted">Reliez d’abord le projet Vercel pour sécuriser l’accès public avant l’archivage.</small>
              )}
            </section>
          </section>
        )}

        {!chargement && !erreur && detail && section === "health" && (
          <section className={styles.panneau} aria-labelledby="fiche-sante">
            <h3 id="fiche-sante">Santé et disponibilité</h3>
            <p>{detail.archived_at ? statutSite : etatSante(detail.health.reachable)}</p>
            <dl>
              <div><dt>Dernier contrôle de disponibilité</dt><dd>{detail.archived_at ? "Non actualisé pendant l’archivage" : displayDate(detail.health.probed_at)}</dd></div>
              <div><dt>Dernier appel authentifié</dt><dd>{displayDate(detail.health.last_seen_at)}</dd></div>
            </dl>
            {site && roleAutorisePermission(role, "sites.view") && (
              <HistoriqueControles
                siteId={site.id}
                unreachableSince={injoignableDepuis}
              />
            )}
            {site && <PanneauSiteAnalytics siteId={site.id} />}
            {site && roleAutorisePermission(role, "sites.view") && (
              <PanneauSiteMonitoring
                siteId={site.id}
                peutAcquitter={permissions?.sites_manage === true}
              />
            )}
          </section>
        )}

        {!chargement && !erreur && detail && section === "domain" && (
          <section className={styles.panneau} aria-labelledby="fiche-domaine">
            <h3 id="fiche-domaine">Domaine</h3>
            {(() => {
              const echeanceDomaine = detail.domain_expires_at ?? null;
              const suiviReel = Boolean(echeanceDomaine || detail.expiration_tracked);
              return (
                <>
                  <dl>
                    <div>
                      <dt>Adresse publique</dt>
                      <dd>
                        {detail.url
                          ? urlSite
                            ? <a href={urlSite} target="_blank" rel="noreferrer noopener">{detail.url}</a>
                            : detail.url
                          : nonRenseigneAccorde("Adresse")}
                      </dd>
                    </div>
                    <div>
                      <dt>Domaine</dt>
                      <dd>
                        {detail.domain ??
                          (detail.url
                            ? "L’adresse publique ne permet pas d’identifier un domaine."
                            : "Aucun domaine configuré")}
                      </dd>
                    </div>
                    <div>
                      <dt>Échéance du domaine</dt>
                      <dd>{echeanceDomaine ? displayDateSeule(echeanceDomaine) : nonRenseigneAccorde("Échéance")}</dd>
                    </div>
                    <div>
                      <dt>Suivi de l’échéance</dt>
                      <dd>
                        {suiviReel
                          ? echeanceDomaine
                            ? "Suivie par la plateforme"
                            : "Suivie par la plateforme — date non renvoyée par la fiche"
                          : "Non suivie par la plateforme"}
                      </dd>
                    </div>
                  </dl>
                  {permissions?.sites_manage === true && onEditerExpirationDomaine && site ? (
                    <div className={styles.actionsSite}>
                      <button
                        className={styles.action}
                        type="button"
                        onClick={() => onEditerExpirationDomaine(site)}>
                        Modifier l’échéance depuis la liste
                      </button>
                    </div>
                  ) : (
                    <p className="muted">
                      L’échéance se modifie depuis la ligne du site dans la liste (menu Options → Échéance du domaine), avec le droit de gestion des sites.
                    </p>
                  )}
                  <div className={styles.actionsSite}>
                    <button
                      className={styles.action}
                      type="button"
                      onClick={() => setSection("development")}>
                      Ouvrir Déploiements — domaines Vercel réels
                    </button>
                  </div>
                  <p className="muted">
                    Les domaines rattachés au projet Vercel sont lus dans la section Déploiements de cette fiche, à la demande.
                  </p>
                </>
              );
            })()}
          </section>
        )}

        {!chargement && !erreur && section === "billing" && (
          !permissions?.billing ? (
            <p className="notice warning">Les données de facturation ne sont pas accessibles avec votre rôle.</p>
          ) : donnees?.invoices?.length ? (
            <section className={styles.panneau} aria-labelledby="fiche-facturation">
              <h3 id="fiche-facturation">Factures de l’espace client</h3>
              <p className="muted">Les factures sont rattachées à l’espace client, pas à un site unique.</p>
              <ul className={styles.liste}>
                {donnees.invoices.map((invoice) => (
                  <li key={invoice.id}>
                    <strong>{invoice.number}</strong>
                    <span>Facture d’abonnement · {invoice.amount} · {libelleFactureAbonnement(invoice.status)}</span>
                    <small>Émise le {displayDate(invoice.issued_at)} · Échéance {displayDate(invoice.due_at)}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : <EtatVide titre="Aucune facture trouvée pour l’espace client." />
        )}

        {!chargement && !erreur && section === "tickets" && (
          !permissions?.support ? (
            <p className="notice warning">Les tickets ne sont pas accessibles avec votre rôle.</p>
          ) : donnees?.tickets?.length ? (
            <section className={styles.panneau} aria-labelledby="fiche-tickets">
              <h3 id="fiche-tickets">Tickets associés à ce site</h3>
              <ul className={styles.liste}>
                {donnees.tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <strong>{ticket.subject}</strong>
                    <StatutTicket value={ticket.status} />
                    <small>{(ETIQUETTE_PRIORITE_TICKET as Record<string, string>)[ticket.priority] ?? ticket.priority} · {ticket.assigned_to ?? "Non attribué"} · {displayDate(ticket.created_at)}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : <EtatVide titre="Aucun ticket enregistré pour ce site." />
        )}

        {!chargement && !erreur && detail && site && section === "paiements" && (
          !roleAutorisePermission(role, "sites.view") ? (
            <p className="notice warning">Les moyens de paiement ne sont pas accessibles avec votre rôle.</p>
          ) : (
            <section className={styles.panneau} aria-labelledby="fiche-paiements">
              <h3 id="fiche-paiements">Moyens de paiement du magasin</h3>
              <PanneauSitePaiements siteId={site.id} peutGerer={permissions?.sites_manage === true} />
            </section>
          )
        )}

        {!chargement && !erreur && detail && site && section === "synthese" && (
          !roleAutorisePermission(role, "dashboard.view") ? (
            <p className="notice warning">La synthèse n’est pas accessible avec votre rôle.</p>
          ) : (
            <section className={styles.panneau} aria-labelledby="fiche-synthese">
              <h3 id="fiche-synthese">Synthèse du client</h3>
              <PanneauResumeExecutif tenantSlug={detail.tenant?.slug} />
            </section>
          )
        )}

        {!chargement && !erreur && detail && site && section === "boutique" && (
          detail.site_type === "boutique" ? (
            <section className={styles.panneau}>
              <PanneauSiteBoutique
                siteId={site.id}
                slug={detail.tenant?.slug ?? ""}
                peutGerer={permissions?.sites_manage === true}
                confirmer={confirmer}
              />
            </section>
          ) : (
            <p className="notice warning">Ce site n’est pas de type boutique : aucune opération de boutique n’est disponible dans sa fiche.</p>
          )
        )}

        {!chargement && !erreur && detail && site && section === "cms" && roleAutorisePermission(role, "sites.view") && (
          <AdminSiteCms
            key={`${site.id}:${detail.site_type}`}
            siteId={site.id}
            siteType={detail.site_type}
            capabilities={null}
            canManage={roleAutorisePermission(role, "sites.manage")}
          />
        )}

        {!chargement && !erreur && detail && section === "technical" && (
          !permissions?.security ? (
            <p className="notice warning">Les informations techniques ne sont pas accessibles avec votre rôle.</p>
          ) : (
            <section className={styles.panneau} aria-labelledby="fiche-technique">
              <h3 id="fiche-technique">Connexion technique</h3>
              <p>Les secrets et identifiants ne sont jamais affichés dans cette fiche.</p>
              {/** Deux appels, un libelle juste : on cree lorsqu'il n'existe
                   rien, on renouvelle sinon. Le mecanisme est le meme la ou ce
                   bouton existe deja pour le renouvellement. */}
              {roleAutorisePermission(role, "secrets.manage") && site && (() => {
                const aIdentifiants = Boolean(donnees?.credentials?.length);
                return (
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => confirmer({
                      titre: aIdentifiants
                        ? `Renouveler les identifiants de « ${site.name} » ?`
                        : `Créer les identifiants de « ${site.name} » ?`,
                      description: aIdentifiants
                        ? `Les identifiants techniques de « ${site.name} » seront remplacés et les anciennes clés révoquées immédiatement. Vous devrez mettre à jour ce site avec les nouveaux identifiants affichés une seule fois.`
                        : `« ${site.name} » n'a pour l'instant aucune clé de connexion à la plateforme. Une paire clé / secret sera créée et affichée une seule fois ; le site pourra alors s’identifier.`,
                      libelleConfirmer: aIdentifiants ? "Révoquer et renouveler les identifiants" : "Créer les identifiants",
                      ton: aIdentifiants ? "rouge" : "vert",
                      action: async () => {
                        const succes = await onRenouvelerCles(site);
                        if (succes) onClose();
                      },
                    })}>
                    {aIdentifiants ? "Renouveler les identifiants" : "Créer les identifiants"}
                  </button>
                );
              })()}
              {donnees?.credentials?.length ? (
                <ul className={styles.liste}>
                  {donnees.credentials.map((credential, index) => (
                    <li key={`${credential.created_at}-${index}`}>
                      <strong>{credential.revoked_at ? "Révoqué" : "Actif"}</strong>
                      <small>Créé le {displayDate(credential.created_at)}</small>
                      {credential.rotated_at && <small>Renouvelé le {displayDate(credential.rotated_at)}</small>}
                    </li>
                  ))}
                </ul>
              ) : <EtatVide titre="Aucune clé de connexion enregistrée. Le bouton ci-dessus en crée une." />}

            </section>
          )
        )}

        {!chargement && !erreur && detail && section === "development" && (
          !permissions?.development ? (
            <p className="notice warning">Les intégrations et déploiements ne sont pas accessibles avec votre rôle.</p>
          ) : (
            <section className={styles.panneau} aria-labelledby="fiche-developpement">
              <div className={styles.enteteDeveloppement}>
                <div>
                  <h3 id="fiche-developpement">Déploiements</h3>
                  <p className="muted">
                    Dépôt, déploiements et données du projet partagé, lus à l’ouverture de cette section.
                  </p>
                </div>
                <button
                  className={styles.action}
                  type="button"
                  aria-busy={chargementIntegrations || undefined}
                  onClick={() => setTentativeIntegrations((valeur) => valeur + 1)}
                  disabled={chargementIntegrations}>
                  {chargementIntegrations ? <Spinner taille={14} libelle="Lecture des intégrations" /> : null}
                  {chargementIntegrations ? "Lecture…" : "Actualiser"}
                </button>
              </div>

              <nav className={styles.ancresDeveloppement} aria-label="Sommaire de la section Déploiements">
                <a href="#fiche-liaison">Liaison</a>
                <a href="#fiche-integrations">Intégrations</a>
                <a href="#fiche-operations">Opérations</a>
              </nav>

              {detail.development ? (
                <dl>
                  <div><dt>Dépôt GitHub</dt><dd>{detail.development.github_repository ?? "Non lié"}</dd></div>
                  {detail.development.github_repository ? (
                    <div><dt>Connexion GitHub</dt><dd title={decisionGithubFiche.titre}>{libelleConnexionGithubFiche}</dd></div>
                  ) : null}
                  <div><dt>Projet Vercel</dt><dd>{detail.development.vercel_project_id ?? "Non lié"}</dd></div>
                  {detail.development.vercel_project_id ? (
                    <div><dt>Connexion Vercel</dt><dd title={decisionVercelFiche.titre}>{libelleConnexionVercelFiche}</dd></div>
                  ) : null}
                  <div><dt>Dernier état reçu</dt><dd>{detail.development.deployment_status ? libelleStatutDeploiement(detail.development.deployment_status) : "Aucun état reçu"}{!detail.development.deployment_status && erreurVercelFiche ? <> — <CauseFournisseur cause={{ code: null, message: erreurVercelFiche }} onVoirConnexions={() => onNavigate("development")} /></> : null}</dd></div>
                  <div><dt>Dernière mise à jour</dt><dd>{displayDate(detail.development.deployment_updated_at)}</dd></div>
                </dl>
              ) : (
                <p className="notice warning">Les informations d’intégration sont indisponibles.</p>
              )}

              <section className={styles.panneauActions} aria-labelledby="fiche-liaison">
                <h4 id="fiche-liaison">Liaison du site</h4>
                <p>
                  Corrigez l’adresse publique ou rattachez un dépôt GitHub et un projet Vercel déjà existants.
                  Chaque référence est vérifiée par la plateforme à l’enregistrement ; seuls les champs modifiés sont envoyés.
                </p>
                {permissions?.sites_manage === true && suggestionsFicheEnChargement && !suggestionsDuSite ? (
                  <p className="muted" role="status">
                    Détection du projet Vercel et du dépôt GitHub…
                  </p>
                ) : null}
                {erreurSuggestionsFiche ? (
                  <p className="notice error" role="alert">
                    {erreurSuggestionsFiche}
                    {erreurSuggestionsFiche === MESSAGE_SESSION_EXPIREE ? (
                      <>
                        {" "}
                        <a className="button-secondary" href="/connexion">
                          Se reconnecter
                        </a>
                      </>
                    ) : null}
                  </p>
                ) : null}
                {permissions?.sites_manage === true &&
                suggestionsDuSite?.vercel &&
                !detail.development?.vercel_project_id ? (
                  <div className={styles.suggestionDetectee}>
                    <p>
                      <strong>Détecté : {suggestionsDuSite.vercel.nom}</strong>
                    </p>
                    <p className="muted">
                      Projet Vercel détecté par la plateforme ({suggestionsDuSite.vercel.id})
                      {suggestionsDuSite.vercel.domaines.length
                        ? ` · domaines : ${suggestionsDuSite.vercel.domaines.join(", ")}`
                        : ""}
                      . Liez-le en un clic, sans saisir son identifiant.
                    </p>
                    <div className={styles.actionsSite}>
                      <button
                        className={styles.action}
                        type="button"
                        disabled={sauvegardeLiaison || liaisonDetecteeEnCours || Boolean(erreurVercelFiche)}
                        onClick={() => {
                          const suggestion = suggestionsDuSite.vercel;
                          if (!suggestion) return;
                          lierSuggestionDetectee(
                            corpsLiaisonSuggestionVercel(suggestion),
                            suggestion.nom,
                            "Le projet Vercel",
                            `Le projet Vercel détecté « ${suggestion.nom} » (${suggestion.id}) sera vérifié auprès de Vercel à l’enregistrement, puis relié à ce site. Aucun identifiant n’est à saisir.`,
                            "Le projet Vercel détecté ne peut pas être lié : son identifiant est invalide.",
                          );
                        }}>
                        {liaisonDetecteeEnCours ? "Liaison…" : "Lier ce projet"}
                      </button>
                    </div>
                  </div>
                ) : null}
                {permissions?.sites_manage === true &&
                suggestionsDuSite?.github &&
                !detail.development?.github_repository ? (
                  <div className={styles.suggestionDetectee}>
                    <p>
                      <strong>Détecté : {suggestionsDuSite.github.full_name}</strong>
                    </p>
                    <p className="muted">
                      Dépôt GitHub détecté par la plateforme
                      {suggestionsDuSite.github.description ? ` · ${suggestionsDuSite.github.description}` : ""}
                      . Liez-le en un clic, sans saisir son nom.
                    </p>
                    {(() => {
                      const lienDepot = urlHttpExterne(suggestionsDuSite.github.url);
                      return lienDepot ? (
                        <p className="muted">
                          <a href={lienDepot} target="_blank" rel="noreferrer noopener">
                            {lienDepot}
                          </a>
                        </p>
                      ) : null;
                    })()}
                    <div className={styles.actionsSite}>
                      <button
                        className={styles.action}
                        type="button"
                        disabled={sauvegardeLiaison || liaisonDetecteeEnCours}
                        onClick={() => {
                          const suggestion = suggestionsDuSite.github;
                          if (!suggestion) return;
                          lierSuggestionDetectee(
                            corpsLiaisonSuggestionGithub(suggestion),
                            suggestion.full_name,
                            "Le dépôt GitHub",
                            `Le dépôt GitHub détecté « ${suggestion.full_name} » sera vérifié auprès de GitHub à l’enregistrement, puis relié à ce site. Aucun identifiant n’est à saisir.`,
                            "Le dépôt GitHub détecté ne peut pas être lié : son nom est invalide.",
                          );
                        }}>
                        {liaisonDetecteeEnCours ? "Liaison…" : "Lier ce dépôt"}
                      </button>
                    </div>
                  </div>
                ) : null}
                {suggestionsDuSite?.avertissements.map((avertissement) => (
                  <p key={avertissement} className="muted">
                    {avertissement}
                  </p>
                ))}
                <form className={styles.liaisonFormulaire} noValidate onSubmit={(evenement) => void enregistrerLiaison(evenement)}>
                  <fieldset className={styles.liaisonChamps} disabled={permissions?.sites_manage !== true}>
                    <label className={styles.liaisonChamp} htmlFor="liaison-adresse">
                      <span>Adresse publique</span>
                      <input
                        id="liaison-adresse"
                        type="url"
                        inputMode="url"
                        aria-invalid={champErreurLiaison === "adresse"}
                        aria-describedby={champErreurLiaison === "adresse" ? "liaison-erreur" : undefined}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://www.client.com"
                        value={adresseLiaison}
                        onChange={(evenement) => setAdresseLiaison(evenement.target.value)}
                      />
                    </label>
                    <label className={styles.liaisonChamp} htmlFor="liaison-depot">
                      <span>Dépôt GitHub</span>
                      <input
                        id="liaison-depot"
                        type="text"
                        aria-invalid={champErreurLiaison === "depot"}
                        aria-describedby={champErreurLiaison === "depot" ? "liaison-erreur" : undefined}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="proprietaire/depot"
                        value={depotLiaison}
                        onChange={(evenement) => setDepotLiaison(evenement.target.value)}
                      />
                    </label>
                    <label className={styles.liaisonChamp} htmlFor="liaison-projet">
                      <span>Projet Vercel (identifiant)</span>
                      <input
                        id="liaison-projet"
                        type="text"
                        aria-invalid={champErreurLiaison === "projet"}
                        aria-describedby={champErreurLiaison === "projet" ? "liaison-erreur" : undefined}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="prj_…"
                        value={projetLiaison}
                        onChange={(evenement) => setProjetLiaison(evenement.target.value)}
                      />
                    </label>
                  </fieldset>
                  {erreurLiaison ? <p className="notice error" role="alert" id="liaison-erreur">{erreurLiaison}</p> : null}
                  {infoLiaison ? <p className="notice success" role="status">{infoLiaison}</p> : null}
                  <div className={styles.actionsSite}>
                    <button
                      className={styles.action}
                      type="submit"
                      disabled={permissions?.sites_manage !== true || sauvegardeLiaison}
                      title={
                        permissions?.sites_manage === true
                          ? undefined
                          : "Réservé aux rôles autorisés à gérer les sites (sites.manage)."
                      }>
                      {sauvegardeLiaison ? "Enregistrement…" : "Enregistrer la liaison"}
                    </button>
                  </div>
                  {permissions?.sites_manage !== true ? (
                    <p className="muted">Lecture seule : la liaison du site exige le droit de gestion des sites.</p>
                  ) : null}
                </form>
              </section>

              {chargementIntegrations && !integrationsDuSite ? <Squelette lignes={3} /> : null}
              {erreurIntegrations ? (
                <div className="notice error" role="alert">
                  <p>{erreurIntegrations}</p>
                  {integrationsDuSite ? <p>Les dernières données chargées pour ce site restent affichées.</p> : null}
                  <button
                    className="ui-bouton-fantome"
                    type="button"
                    disabled={chargementIntegrations}
                    onClick={() => setTentativeIntegrations((valeur) => valeur + 1)}>
                    Réessayer les intégrations
                  </button>
                </div>
              ) : null}

              {integrationsDuSite ? (
                <div className={styles.integrations} id="fiche-integrations">
                  <article className={styles.integration}>
                    <header className={styles.integrationEntete}>
                      <h4>GitHub</h4>
                      <Badge ton={depotGitHub ? "vert" : integrationsDuSite.github.error ? "rouge" : "neutre"}>
                        {depotGitHub ? "Connecté" : integrationsDuSite.github.error ? "Indisponible" : "Non configuré"}
                      </Badge>
                    </header>
                    {depotGitHub ? (
                      <>
                        <strong className={styles.lienIntegration}>
                          {depotGitHub.name}
                        </strong>
                        <p className={styles.detailIntegration}>
                          Branche par défaut <strong>{depotGitHub.default_branch ?? "inconnue"}</strong> ·{" "}
                          {compter(depotGitHub.branches.length, "branche", "branches")} ·{" "}
                          {compter(depotGitHub.pull_requests.length, "pull request", "pull requests")}
                        </p>
                        {depotGitHub.commits[0] ? (
                          <p className={styles.detailIntegration}>
                            <strong>
                              {depotGitHub.commits[0].sha}
                            </strong>{" "}
                            {depotGitHub.commits[0].message}
                            <small>{dateIso(depotGitHub.commits[0].committed_at)}</small>
                          </p>
                        ) : (
                          <p className="muted">Aucun commit récent lisible.</p>
                        )}
                      </>
                    ) : (
                      <p className="muted">
                        {integrationsDuSite.github.error ?? "Aucun dépôt GitHub n’est associé à ce site."}
                      </p>
                    )}
                  </article>

                  <article className={styles.integration}>
                    <header className={styles.integrationEntete}>
                      <h4>Vercel</h4>
                      <Badge
                        ton={
                          dernierDeploiementVercel
                            ? tonDeploiement(dernierDeploiementVercel.status)
                            : integrationsDuSite.vercel.error
                              ? "rouge"
                              : "neutre"
                        }>
                        {dernierDeploiementVercel
                          ? statutLisible(dernierDeploiementVercel.status)
                          : integrationsDuSite.vercel.error
                            ? "Indisponible"
                            : "Aucun déploiement"}
                      </Badge>
                    </header>
                    {derniersDeploiements.length ? (
                      <>
                      <ul className={styles.integrationListe}>
                        {derniersDeploiements.map((deploiement) => (
                          <li key={deploiement.id}>
                            <strong className={styles.deploiementRef}>
                              {deploiement.branch ?? "branche inconnue"} · {deploiement.commit ?? "commit inconnu"}
                              {deploiement.url && <> · {deploiement.url.replace(/^https?:\/\//, "")}</>}
                            </strong>
                            <small>
                              <Badge ton={tonDeploiement(deploiement.status)}>{statutLisible(deploiement.status)}</Badge>
                              {" · "}
                              {libelleCible(deploiement.target)}
                              {" · "}
                              {dateDeploiement(deploiement.created_at)}
                            </small>
                            <div className={styles.deploiementActions}>
                              <button
                                type="button"
                                className="ui-bouton-fantome"
                                aria-haspopup="dialog"
                                disabled={!site}
                                onClick={() => {
                                  if (site) setCibleLogs({ site, deployment: deploiement });
                                }}>
                                Lire les logs
                              </button>
                              {deploiement.target === "production" && deploiement.status.toUpperCase() === "READY" && permissions?.production_deploy === true && (
                                <button
                                  type="button"
                                  className="ui-bouton-fantome"
                                  disabled={actionDeploymentId !== null || Boolean(erreurVercelFiche)}
                                  title={erreurVercelFiche ? "Vercel indisponible : vérifiez les Connexions fournisseurs." : "Repinte les alias de production vers ce déploiement — sans rebuild"}
                                  onClick={() => demanderRetablissementDeploiement(deploiement)}>
                                  {actionDeploymentId === deploiement.id ? "Rétablissement…" : "Rétablir"}
                                </button>
                              )}
                              {["QUEUED", "INITIALIZING", "BUILDING"].includes(deploiement.status.toUpperCase()) && permissions?.vercel_deploy === true && (
                                <button
                                  type="button"
                                  className="ui-bouton-fantome"
                                  disabled={actionDeploymentId !== null || Boolean(erreurVercelFiche)}
                                  title={erreurVercelFiche ? "Vercel indisponible : vérifiez les Connexions fournisseurs." : "Stoppe ce déploiement — irréversible"}
                                  onClick={() => demanderAnnulationDeploiement(deploiement)}>
                                  {actionDeploymentId === deploiement.id ? "Annulation…" : "Annuler"}
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                      {erreurDeployment ? (
                        <p className="notice error" role="alert">{erreurDeployment}</p>
                      ) : null}
                      {cibleLogs && (
                        <JournauxDeploiement
                          cible={cibleLogs}
                          onClose={() => setCibleLogs(null)}
                        />
                      )}
                      </>
                    ) : (
                      <p className="muted">
                        {integrationsDuSite.vercel.error ?? "Aucun déploiement Vercel récent pour ce site."}
                      </p>
                    )}
                  </article>

                  <article className={styles.integration}>
                    <header className={styles.integrationEntete}>
                      <h4>Supabase</h4>
                      <Badge ton={tonSupabase(supabase, null)}>{libelleSupabase(supabase, null)}</Badge>
                    </header>
                    {supabase?.error && supabase.configured ? <p className="muted">{supabase.error}</p> : null}
                    {supabase?.configured ? (
                      <>
                        <p className={styles.detailIntegration}>
                          Projet partagé dans le Centre : {supabase.project?.ref ?? supabase.project?.url ?? "—"}{" "}
                          · latence {latence(supabase.latency_ms)}
                        </p>
                        <dl className={styles.compteursSite}>
                          <div><dt>Tickets</dt><dd>{nombre(supabase.counts?.tickets)}</dd></div>
                          <div><dt>Demandes</dt><dd>{nombre(supabase.counts?.requests)}</dd></div>
                          <div><dt>Prospects</dt><dd>{nombre(supabase.counts?.leads)}</dd></div>
                          <div><dt>Déploiements</dt><dd>{nombre(supabase.counts?.deployments)}</dd></div>
                          <div><dt>Clés actives</dt><dd>{nombre(supabase.counts?.credentials)}</dd></div>
                        </dl>
                      </>
                    ) : (
                      <p className="muted">
                        {supabase?.error ?? "Le projet Supabase partagé n’est pas configuré."}
                      </p>
                    )}
                  </article>
                </div>
              ) : null}

              {site ? (
                <div id="fiche-operations">
                <OperationsSite
                  key={site.id}
                  site={{ id: site.id, name: site.name }}
                  vercelProjectId={vercelProjectIdPourOperations}
                  erreurVercel={erreurVercelFiche}
                  onVoirConnexionsFournisseurs={() => onNavigate("development")}
                  permissions={{
                    vercelDeploy: permissions?.vercel_deploy === true,
                    sitesManage: permissions?.sites_manage === true,
                    secretsManage: permissions?.secrets_manage === true,
                    // Les deux droits que la route deploy exige reellement
                    // (sites.provision + secrets.manage, comme le menu du tableau).
                    sitesProvision:
                      roleAutorisePermission(role, "sites.provision") &&
                      roleAutorisePermission(role, "secrets.manage"),
                  }}
                  confirmer={confirmer}
                  premierDeploiement={premierDeploiement}
                  onPremierDeploiementChange={setPremierDeploiement}
                  onOperationsChange={() => {
                    setTentative((valeur) => valeur + 1);
                    setTentativeIntegrations((valeur) => valeur + 1);
                    armerRafraichissement();
                  }}
                />
                </div>
              ) : null}

              {detail.development?.github_repository ? (
                <>
                  <p className="muted">
                    L’éditeur permet de parcourir le dépôt, modifier un fichier et pousser un commit sur une branche
                    de développement. La branche principale reste protégée ; la mise en production passe par une
                    pull request, jamais par un clic dans cette console.
                  </p>
                  <button
                    className={styles.action}
                    type="button"
                    onClick={() => setEditeurOuvert(true)}>
                    Ouvrir l’éditeur de code
                  </button>
                </>
              ) : (
                <p className="notice warning">
                  Aucun dépôt GitHub n’est associé à ce site. Déployez d’abord le site sur Vercel dans les opérations
                  ci-dessus : le dépôt sera créé avec le projet.
                </p>
              )}
            </section>
          )
        )}

        {detail && ONGLETS[section] && (
          <button
            className={styles.action}
            type="button"
            onClick={() => {
              const tab = ONGLETS[section];
              if (tab) onNavigate(tab);
              onClose();
            }}>
            Ouvrir la section complète
          </button>
        )}
      </div>
    </Drawer>
    {editeurOuvert && site && (
      <EditeurCode
        key={site.id}
        site={{ id: site.id, name: site.name }}
        canEdit={permissions?.development_edit === true}
        canMerge={permissions?.production_deploy === true}
        onClose={() => setEditeurOuvert(false)}
        onOuvrirSysteme={() => {
          setEditeurOuvert(false);
          onNavigate("development");
          onClose();
        }}
      />
    )}
    </>
  );
}
