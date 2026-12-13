"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Bouton, BoutonCopie, ChampRecherche, EtatVide, Pagination, Squelette } from "@/components/ui";
import { urlHttpExterne } from "@/lib/http-url";
import type { NiveauAdministration } from "@/lib/niveaux-administration";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { nomProjetSite } from "@/lib/site-naming";
import { adresseCompatibleAvecProjet } from "@/lib/site-provision-policy";

import styles from "./panneau-sites.module.css";
import { badgeExpirationDomaine, displayDate, displayDateSeule, etatSiteBadge, Horodatage } from "./affichage";
import {
  analyserCauseStatutSite,
  doitMasquerBadgeExpirationDomaine,
  estCauseJetonVercelInvalide,
  libelleCauseStatutSite,
  libellesActiviteSite,
  TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE,
  type CauseStatutSite,
} from "./causes-sites";
import {
  inventaireSuspension,
  LIBELLE_APERCU_SUSPENSION,
  LIBELLE_COMMENTAIRE_SUSPENSION,
  LIBELLE_MOTIF_SUSPENSION,
  MOTIFS_SUSPENSION,
} from "./suspension";
import { exporterListeCsv } from "./export-csv";
import { libelleTypeSite } from "./type-site";
import {
  bornerRecherche,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type FiltresSites,
  type Page,
  type Site,
  type Tab,
  type Tenant,
} from "./contrat";
import {
  lireOptionsSuppressionSite,
  optionsConfirmationSuppressionSite,
  type DemandeConfirmation,
  type OptionsSuppressionSite,
} from "./etats";
import { ListeEspaces } from "./liste-espaces";
import { FicheClient, type CibleFicheClient } from "./fiche-client";
import type { SectionFicheSite } from "./fiche-site";
import {
  adressePubliqueInvalide,
  chargerSuggestionsSite,
  corpsLiaisonAdresse,
  corpsLiaisonDepot,
  corpsLiaisonProjet,
  corpsLiaisonSuggestionGithub,
  corpsLiaisonSuggestionVercel,
  decisionLiaisonFournisseur,
  demanderLiaisonDetectee,
  patchLiaisonSite,
  TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE,
  propositionsExecutables,
  type PropositionExecutable,
  type ReponseLiaison,
  type SuggestionsSite,
} from "./liaison-site";
import { libelleStatutDeploiement } from "./integrations";
import { nonRenseigneAccorde } from "./console-pro";
import { demanderPremierDeploiement, demanderRedeploiement } from "./operations-site";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";
import dynamic from "next/dynamic";

/**
 * Fiche site et provisionnement en chargement a la demande.
 *
 * La fiche n'est utile qu'a la premiere ouverture d'un site et le
 * provisionnement qu'au premier clic de creation : en statique, leurs deux
 * modules (plus les sous-panneaux de la fiche) arrivaient avec la liste.
 * Le montage est verrouille des la premiere ouverture (voir les etats
 * `ficheSiteMonte` et `provisionnerMonte`) pour conserver exactement le
 * comportement actuel apres ce premier ouverture : les deux composants
 * restent montes, avec leur etat, jusqu'a la fermeture de l'onglet Sites.
 */
const chargementPanneauSites = () => <p className="muted" role="status">Chargement…</p>;
const FicheSite = dynamic(
  () => import("./fiche-site").then((module) => module.FicheSite),
  { ssr: false, loading: chargementPanneauSites },
);
const ProvisionnerSite = dynamic(
  () => import("./provisionner-site").then((module) => module.ProvisionnerSite),
  { ssr: false, loading: chargementPanneauSites },
);

const ETATS_SITE_DISPONIBILITE = [
  { valeur: "joignable", libelle: "Répond" },
  { valeur: "injoignable", libelle: "Hors ligne" },
  { valeur: "inconnu", libelle: "Non testé" },
] as const;

const ETATS_SITE_ACTIVITE = [
  { valeur: "actif", libelle: "Activité récente" },
  { valeur: "sans-visite", libelle: "Sans activité" },
] as const;

/** Filtre Type (`site_type` cote serveur) : la valeur vide ne part pas dans l'URL. */
const TYPES_SITE_FILTRE = [
  { valeur: "", libelle: "Tous" },
  { valeur: "boutique", libelle: "Boutique" },
  { valeur: "vitrine", libelle: "Vitrine" },
  { valeur: "application", libelle: "Application" },
  { valeur: "custom", libelle: "Sur mesure" },
] as const;

/** Filtre Liaison : `lie` = depot GitHub ET projet Vercel presents, `non-lie` = au moins l'un absent. */
const LIAISONS_SITE_FILTRE = [
  { valeur: "", libelle: "Toutes" },
  { valeur: "lie", libelle: "Lié" },
  { valeur: "non-lie", libelle: "Non lié" },
] as const;

/** Selecteur des elements focalisables, aligne sur le dialogue de code personnel. */
const SELECTEUR_FOCUS_EDITION = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export type IdentifiantsRenouveles = { nom: string; key: string; secret: string };

export type ProjetCree = {
  github_repository: string;
  vercel_project: string;
  website_url: string;
  deployment_status: "queued" | "ready" | "error" | null;
};

export type PropsPanneauSites = {
  sites: Site[];
  siteRechercheId: string | null;
  /** Section de fiche visee par une alerte (deploiement en echec) sur le site cherche. */
  sectionSiteRecherche?: SectionFicheSite | null;
  onSiteRechercheOuvert: () => void;
  espaceRechercheId: string | null;
  onEspaceRechercheOuvert: () => void;
  pagination: Page;
  filtres: FiltresSites;
  onFiltres: (patch: Partial<FiltresSites>) => void;
  erreurSites?: string;
  onReessayerSites: () => void;
  /** Releve l'etat Vercel mise a jour : appele quand la route status a trouve un etat non reçu a verifier. */
  onSynchronisqueSites?: () => void;
  /** Relit la page apres une liaison (adresse, depot, projet) enregistree depuis la liste ou la fiche. */
  onLiaisonMiseAJour?: () => void;
  espaces: Tenant[];
  paginationEspaces: Page;
  filtresEspaces: FiltresEspaces;
  onFiltresEspaces: (patch: Partial<FiltresEspaces>) => void;
  erreurEspaces?: string;
  onReessayerEspaces: () => void;
  busy: boolean;
  role: NiveauAdministration;
  chargement: boolean;
  onRenommer: (site: Site, name: string) => Promise<boolean>;
  onAdresse: (site: Site, url: string) => Promise<boolean>;
  onExpirationDomaine: (site: Site, date: string | null) => Promise<boolean>;
  onRenouvelerCles: (site: Site) => Promise<IdentifiantsRenouveles | null>;
  onCreerProjet: (site: Site) => Promise<{ projet: ProjetCree; identifiants: IdentifiantsRenouveles } | null>;
  onChangerArchive: (site: Site, action: "archiver" | "restaurer" | "reprendre", motif?: string, commentaire?: string) => Promise<boolean>;
  onSupprimerSite: (site: Site, confirmation: string, options?: OptionsSuppressionSite) => Promise<boolean>;
  onSupprimerEspace: (site: Site, confirmation: string) => Promise<boolean>;
  onStatutEspace: (espace: Tenant, statut: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
  onNavigate: (tab: Tab) => void;
};

type NomIcone =
  | "activite"
  | "alerte"
  | "archive"
  | "batiment"
  | "calendrier"
  | "cle"
  | "copie"
  | "eclair"
  | "fichier"
  | "fleche-externe"
  | "globe"
  | "lien"
  | "more"
  | "plus"
  | "restaurer"
  | "stylo"
  | "telecharger"
  | "check";

const TRACES: Record<NomIcone, ReactNode> = {
  activite: <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />,
  alerte: (
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </>
  ),
  archive: (
    <>
      <polyline points="21 8 21 21 3 21 3 8" />
      <rect x="1" y="3" width="22" height="5" />
      <line x1="10" y1="12" x2="14" y2="12" />
    </>
  ),
  batiment: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <path d="M9 22v-4h6v4" />
      <path d="M8 6h.01M16 6h.01M8 10h.01M16 10h.01M8 14h.01M16 14h.01" />
    </>
  ),
  calendrier: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </>
  ),
  cle: <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />,
  copie: (
    <>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  eclair: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
  fichier: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </>
  ),
  "fleche-externe": (
    <>
      <line x1="7" y1="17" x2="17" y2="7" />
      <polyline points="7 7 17 7 17 17" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </>
  ),
  lien: (
    <>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  restaurer: (
    <>
      <polyline points="1 4 1 10 7 10" />
      <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </>
  ),
  stylo: <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />,
  telecharger: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </>
  ),
  check: <polyline points="20 6 9 17 4 12" />,
};

function Icone({ nom, taille = 16 }: { nom: NomIcone; taille?: number }): ReactElement {
  return (
    <svg
      width={taille}
      height={taille}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true">
      {TRACES[nom]}
    </svg>
  );
}

function initialesSite(nom: string): string {
  const mots = nom.trim().split(/[\s._-]+/).filter(Boolean);
  if (mots.length === 0) return "S";
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return `${mots[0][0]}${mots[1][0]}`.toUpperCase();
}

/**
 * L'etat du dernier deploiement, sur une ligne : point, libelle, anciennete.
 *
 * Il etait rendu en seconde pastille sous celle de la disponibilite, suivi de
 * « Mis a jour 7 nov. 2026, 00:22 » : trois blocs pour une information
 * secondaire. Le verdict du site garde la pastille ; le deploiement se lit
 * comme une ligne de liste de deploiements, la date exacte au survol.
 *
 * Sans etat (`statut` null, projet lie), la cause ne vient que du sondage
 * status deja en place : explicite, elle s'affiche en ligne discrete sous
 * « Etat non recu ». Le lien vers les Connexions fournisseurs de la vue
 * Systeme (onglet `development`), reserve au jeton Vercel invalide, est
 * porte par le badge Vercel de la ligne (`decisionLiaisonFournisseur`) pour
 * ne pas le dupliquer.
 * Sans cause renvoyee, le libelle dit honnetement « Etat Vercel non
 * synchronise » : la route status actuelle lit la base et ne peut pas dire
 * davantage, aucune raison n'est inventee ici.
 */
function etatDeploiement(
  statut: "queued" | "building" | "ready" | "error" | "canceled" | null,
  date: string | null,
  cause?: CauseStatutSite | null,
): ReactElement {
  const texteCause = cause ? libelleCauseStatutSite(cause) : null;
  const libelle = statut
    ? libelleStatutDeploiement(statut)
    : cause
      ? "État non reçu"
      : "État Vercel non synchronisé";
  const ton = statut === "ready" ? "vert" : statut === "error" || statut === "canceled" ? "rouge" : "orange";
  return (
    <>
      <span
        className={styles.etatDeploiement}
        data-ton={ton}
        title={
          date
            ? `Dernier état reçu le ${displayDate(date)}`
            : cause
              ? (texteCause ?? "État non reçu")
              : libelle
        }>
        <span className={styles.pointDeploiement} aria-hidden="true" />
        {libelle}
        {date ? <span className={styles.dateMeta}>· <Horodatage valeur={date} /></span> : null}
      </span>
      {statut === null && cause ? (
        <span
          className={styles.causeDeploiement}
          title={cause.message && cause.message !== texteCause ? cause.message : undefined}>
          <span>{texteCause}</span>
        </span>
      ) : null}
    </>
  );
}

/**
 * Badge d'expiration d'une ligne : rien a renouveler pour un sous-domaine
 * `*.vercel.app` sans date (aucun badge), titre explicite pour un domaine
 * custom sans date. Toute valeur non nulle garde exactement
 * `badgeExpirationDomaine`, sans modification. Sans date sur un domaine
 * custom, le badge devient — quand l'edition est autorisee — un bouton
 * discret qui ouvre le dialogue d'edition d'echeance deja cable, prepositionne
 * sur ce site ; sans ce droit, il reste un badge au titre explicite.
 */
function badgeExpirationPourSite(
  site: Site,
  onEditionExpiration?: (site: Site) => void,
): ReactElement | null {
  if (doitMasquerBadgeExpirationDomaine(site.url, site.domain_expires_at)) return null;
  if (site.domain_expires_at) return badgeExpirationDomaine(site.domain_expires_at);
  if (onEditionExpiration) {
    return (
      <button
        className={`ui-badge ui-badge--neutre ${styles.boutonExpirationNonRenseignee}`}
        type="button"
        title={TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE}
        onClick={() => onEditionExpiration(site)}>
        {nonRenseigneAccorde("Échéance")}
      </button>
    );
  }
  return (
    <span title={TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE}>
      {badgeExpirationDomaine(site.domain_expires_at)}
    </span>
  );
}

export function PanneauSites({
  sites,
  pagination,
  filtres,
  onFiltres,
  erreurSites,
  onReessayerSites,
  onSynchronisqueSites,
  onLiaisonMiseAJour,
  espaces,
  paginationEspaces,
  filtresEspaces,
  onFiltresEspaces,
  erreurEspaces,
  onReessayerEspaces,
  busy,
  role,
  chargement,
  onRenommer,
  onAdresse,
  onExpirationDomaine,
  onRenouvelerCles,
  onCreerProjet,
  onChangerArchive,
  onSupprimerSite,
  onSupprimerEspace,
  onStatutEspace,
  confirmer,
  onNavigate,
  siteRechercheId,
  sectionSiteRecherche = null,
  onSiteRechercheOuvert,
  espaceRechercheId,
  onEspaceRechercheOuvert,
}: PropsPanneauSites) {
  const [vueActive, setVueActive] = useState<"sites" | "espaces">("sites");
  const [rechercheEspaceTraitee, setRechercheEspaceTraitee] = useState<string | null>(null);
  if (espaceRechercheId && rechercheEspaceTraitee !== espaceRechercheId) {
    setRechercheEspaceTraitee(espaceRechercheId);
    setVueActive("espaces");
  }
  const [provisionnerOuvert, setProvisionnerOuvert] = useState(false);
  // Changer de vue (actifs/archives/tous) efface le filtre Etat, cache dans
  // la vue archives : la mention le dit au lieu d'effacer en silence, le
  // compteur de filtres tombant seul ne suffisant pas a expliquer le geste.
  const [mentionEtatEfface, setMentionEtatEfface] = useState<string | null>(null);
  const [menuOuvertId, setMenuOuvertId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const [identifiantsRenouveles, setIdentifiantsRenouveles] = useState<IdentifiantsRenouveles | null>(null);
  const [projetCree, setProjetCree] = useState<{ site: Site; projet: ProjetCree } | null>(null);
  const [copie, setCopie] = useState<"renouveles" | "projet" | null>(null);
  const [actionEnCours, setActionEnCours] = useState<string | null>(null);
  // Suggestions detectees par mgs, chargees a la demande (ouverture du menu
  // Options d'une ligne, ou resolution au clic sur l'action primaire) —
  // jamais une requete par ligne au chargement de la liste. Le cache vit
  // pour la page affichee et est oublie apres une correction reussie.
  const [suggestionsParSite, setSuggestionsParSite] = useState<Record<string, SuggestionsSite>>({});
  const [suggestionsChargeesPour, setSuggestionsChargeesPour] = useState<Record<string, boolean>>({});
  const [suggestionsEnChargementPour, setSuggestionsEnChargementPour] = useState<Record<string, boolean>>({});
  const [suggestionsErreurParSite, setSuggestionsErreurParSite] = useState<Record<string, string>>({});
  const suggestionsEnCoursRef = useRef<Map<string, Promise<SuggestionsSite>>>(new Map());
  // Resultat d'une correction executee depuis la liste : le message (et le
  // lien quand mgs en rend un) survit a la relecture de la liste.
  const [correctionResultat, setCorrectionResultat] = useState<{
    site: Site;
    message: string;
    lien: string | null;
    detail: string | null;
  } | null>(null);
  const [correctionErreur, setCorrectionErreur] = useState<string | null>(null);
  // Cause explicite renvoyee par le sondage status de chaque site (« Etat non
  // recu »), memorisee par site : le 200 actuel de mgs n'en porte aucune, le
  // repli « Etat Vercel non synchronise » s'applique alors tel quel.
  const [causesStatutParSite, setCausesStatutParSite] = useState<Record<string, CauseStatutSite>>({});
  // Issue du champ `synchronise` des memes reponses status deja chargees
  // (sondage automatique ou « Resynchroniser »), memorisee par site : vraie
  // seulement quand le fournisseur a repondu avec succes lors de ce sondage.
  // Aucun appel reseau supplementaire — c'est la reponse existante qui est
  // relue, jamais le statut en base de la liste, qui ne prouve pas que le
  // fournisseur repond encore.
  const [synchronisationVercelParSite, setSynchronisationVercelParSite] = useState<Record<string, boolean>>({});
  const [siteFiche, setSiteFiche] = useState<Site | null>(null);
  const [sectionFicheDemandee, setSectionFicheDemandee] = useState<SectionFicheSite | null>(null);
  // Meme patron que la vue espaces ci-dessus : une section visee par une
  // alerte s'applique une fois au site cherche, puis le suivi se rearme —
  // re-cliquer la meme alerte apres fermeture la reapplique.
  const [sectionRechercheTraitee, setSectionRechercheTraitee] = useState<string | null>(null);
  const cleSectionRecherche = sectionSiteRecherche && siteRechercheId
    ? `${siteRechercheId}:${sectionSiteRecherche}`
    : null;
  if (cleSectionRecherche && sectionRechercheTraitee !== cleSectionRecherche) {
    setSectionRechercheTraitee(cleSectionRecherche);
    setSectionFicheDemandee(sectionSiteRecherche);
  } else if (!cleSectionRecherche && sectionRechercheTraitee !== null) {
    setSectionRechercheTraitee(null);
  }
  // Meme montage que le registre et l'onglet Clients : une seule fiche client
  // dans le panneau, ouverte par la liste des espaces sur son responsable.
  const [ficheClientResponsable, setFicheClientResponsable] = useState<CibleFicheClient | null>(null);
  const siteRecherche = siteRechercheId
    ? sites.find((ligne) => ligne.id === siteRechercheId) ?? null
    : null;
  const ficheSiteActive = siteFiche ?? siteRecherche;
  // Verrou de premier montage des panneaux en chargement a la demande
  // (voir l'en-tete des `dynamic` ci-dessus) : faux tant qu'aucune fiche ni
  // aucun provisionnement n'a ete demande, vrai ensuite pour de bon.
  const [ficheSiteMonte, setFicheSiteMonte] = useState(false);
  const [provisionnerMonte, setProvisionnerMonte] = useState(false);
  // Ajustement pendant le rendu (le meme patron que la section demandee de
  // la fiche) : le verrou passe au premier usage, sans effet ni rendu double.
  if (ficheSiteActive && !ficheSiteMonte) setFicheSiteMonte(true);
  if (provisionnerOuvert && !provisionnerMonte) setProvisionnerMonte(true);
  const [edition, setEdition] = useState<{
    site: Site;
    champ: "nom" | "adresse" | "expiration" | "depot" | "projet";
    valeur: string;
    /** Adresse corrigée via la liaison mgs (HTTPS réelle vérifiée), et non via le renommage d'adresse du tableau de bord. */
    viaLiaison?: boolean;
  } | null>(null);
  const [sauvegardeEdition, setSauvegardeEdition] = useState(false);
  const [erreurEdition, setErreurEdition] = useState<string | null>(null);

  // Ancienne boite <dialog> native : en top layer, elle passait au-dessus du
  // code personnel (étape DialogPhraseSecurite, z-index 1400). Le dialogue
  // d'edition est desormais un portail React sous le step-up (z-index 1300).
  const editeurBoiteRef = useRef<HTMLDivElement>(null);
  const boutonMenuActif = useRef<HTMLButtonElement | null>(null);
  const menuActionsActif = useRef<HTMLDivElement | null>(null);

  const fermerFiche = useCallback(() => {
    setSiteFiche(null);
    setSectionFicheDemandee(null);
    onSiteRechercheOuvert();
  }, [onSiteRechercheOuvert]);
  function choisirVue(vue: "sites" | "espaces") {
    setVueActive(vue);
    setRechercheEspaceTraitee(null);
    onEspaceRechercheOuvert();
  }

  useEffect(() => {
    if (!menuOuvertId) return;
    function handlePointerDownOutside(event: PointerEvent) {
      const cible = event.target;
      if (!(cible instanceof Element)) return;
      const boutonSite = cible.closest("[data-menu-site]");
      const menuSite = cible.closest("[data-site-actions-menu]");
      if (
        boutonSite?.getAttribute("data-menu-site") === menuOuvertId ||
        menuSite?.getAttribute("data-site-actions-menu") === menuOuvertId
      ) return;
      boutonMenuActif.current = null;
      menuActionsActif.current = null;
      setMenuOuvertId(null);
    }
    document.addEventListener("pointerdown", handlePointerDownOutside, true);
    return () => document.removeEventListener("pointerdown", handlePointerDownOutside, true);
  }, [menuOuvertId]);

  useEffect(() => {
    if (!menuOuvertId || !boutonMenuActif.current) return;
    const repositionner = () => {
      const bouton = boutonMenuActif.current;
      if (!bouton) return;
      const rect = bouton.getBoundingClientRect();
      const largeur = Math.min(244, window.innerWidth - 24);
      const hauteurMenu = menuActionsActif.current?.getBoundingClientRect().height ?? 460;
      const hauteurDisponible = Math.max(0, window.innerHeight - 24);
      const hauteurBorne = Math.min(hauteurMenu, hauteurDisponible);
      const maxLeft = Math.max(12, window.innerWidth - largeur - 12);
      const left = Math.min(Math.max(12, rect.right - largeur), maxLeft);
      const topSousBouton = rect.bottom + 6;
      const topAuDessus = rect.top - hauteurBorne - 6;
      const topChoisi = topSousBouton + hauteurBorne <= window.innerHeight - 12
        ? topSousBouton
        : topAuDessus;
      const top = Math.max(12, Math.min(topChoisi, window.innerHeight - hauteurBorne - 12));
      setMenuPosition({ top, left });
    };
    repositionner();
    window.addEventListener("scroll", repositionner, true);
    window.addEventListener("resize", repositionner);
    menuActionsActif.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
      ?.focus();
    return () => {
      window.removeEventListener("scroll", repositionner, true);
      window.removeEventListener("resize", repositionner);
    };
  }, [menuOuvertId]);

  // L'edition est rendue dans un portail React (voir plus bas) : plus de
  // showModal/close, l'affichage suit l'etat `edition`. L'effet gere ce que
  // le <dialog> natif assurait : Échap ferme, Tab boucle dans la boite, et
  // le focus revient au declencheur a la fermeture. Si le step-up est ouvert
  // par-dessus, il garde le clavier : on ne ferme et ne detourne rien.
  const editeurOuvert = edition !== null;

  // Synchronisation opportuniste des états Vercel : un site « État non reçu »
  // (statut null, projet lié) — le même état que « PhiliusDev Portfolio », par
  // exemple — interroge la route `/api/admin/sites/{id}/status` qui compare a
  // l'API Vercel ; si elle trouve un état, on notifie le parent qui re-lis les
  // sites, et le suivi montre « Déployé ». L'effet est sans boucle : les sites
  // jusqu'à 10 sont sondés une fois chacun (`sitesSondes` les retire du
  // prochain tour). La cause explicite eventuelle de la meme reponse est
  // memorisee par site pour la ligne ; le bouton « Resynchroniser » rejoue ce
  // meme appel a la demande, sans aucun nouveau sondage automatique.
  const sitesSondes = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (chargement || !sites.length) return;
    const aSynchroniser = sites
      .filter((site) => {
        const deploiement = site.deploiement;
        if (!deploiement) return false;
        return Boolean(deploiement.vercel_project_id) && deploiement.statut === null && !sitesSondes.current.has(site.id);
      })
      .slice(0, 10);
    if (aSynchroniser.length === 0) return;
    for (const site of aSynchroniser) sitesSondes.current.add(site.id);

    let actif = true;
    void Promise.allSettled(
      aSynchroniser.map(async (site): Promise<{ siteId: string; cause: CauseStatutSite | null; synchronise: boolean; synchroniseFournisseur: boolean }> => {
        const response = await fetch(`/api/admin/sites/${site.id}/status`, { cache: "no-store" });
        const corps: unknown = await response.json().catch(() => null);
        const etat = response.ok
          ? (corps as { deployment_status?: unknown } | null)?.deployment_status
          : null;
        // Prolongation sans nouveau polling : la meme reponse status porte,
        // quand mgs la relaie en refus, le code/message explicite par site.
        // Le 200 lu en base n'en a aucun et rend `null` (repli documente).
        // Le champ `synchronise` de cette meme reponse dit si le fournisseur
        // a repondu avec succes : c'est la seule preuve de connexion que le
        // badge Vercel consomme, sans aucun appel supplementaire.
        const synchroniseFournisseur =
          response.ok && (corps as { synchronise?: unknown } | null)?.synchronise === true;
        return { siteId: site.id, cause: analyserCauseStatutSite(corps), synchronise: Boolean(etat), synchroniseFournisseur };
      }),
    ).then((resultats) => {
      if (!actif) return;
      const causes: Record<string, CauseStatutSite> = {};
      const synchronisations: Record<string, boolean> = {};
      for (const resultat of resultats) {
        if (resultat.status === "fulfilled" && resultat.value.cause) {
          causes[resultat.value.siteId] = resultat.value.cause;
        }
        if (resultat.status === "fulfilled") {
          synchronisations[resultat.value.siteId] = resultat.value.synchroniseFournisseur;
        }
      }
      if (Object.keys(causes).length > 0) {
        setCausesStatutParSite((courant) => ({ ...courant, ...causes }));
      }
      if (Object.keys(synchronisations).length > 0) {
        setSynchronisationVercelParSite((courant) => ({ ...courant, ...synchronisations }));
      }
      if (resultats.some((resultat) => resultat.status === "fulfilled" && resultat.value.synchronise)) {
        onSynchronisqueSites?.();
      }
    });
    return () => {
      actif = false;
    };
  }, [chargement, sites, onSynchronisqueSites]);

  useEffect(() => {
    if (!editeurOuvert) return;
    const declencheur = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Le step-up peut recouvrir cette boite : seul le calque le plus haut
    // reagira au clavier (meme test que le tiroir).
    function auDessus(): boolean {
      const boite = editeurBoiteRef.current;
      if (!boite) return false;
      const rect = boite.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      for (const couche of document.elementsFromPoint(x, y)) {
        const modale = couche.closest('[aria-modal="true"]');
        if (modale) return modale === boite;
      }
      return false;
    }

    function surTouche(evenement: KeyboardEvent) {
      if (!auDessus()) return;
      if (evenement.key === "Escape") {
        // Comme le natif : Échap declenche la fermeture (via l'ancien onClose).
        evenement.preventDefault();
        setEdition(null);
        setSauvegardeEdition(false);
        setErreurEdition(null);
        return;
      }
      if (evenement.key !== "Tab") return;
      const boite = editeurBoiteRef.current;
      if (!boite) return;
      const focalisables = Array.from(boite.querySelectorAll<HTMLElement>(SELECTEUR_FOCUS_EDITION))
        .filter((element) => element.tabIndex >= 0
          && !element.closest('[aria-hidden="true"]')
          && element.getClientRects().length > 0);
      if (focalisables.length === 0) {
        evenement.preventDefault();
        boite.focus();
        return;
      }
      const premier = focalisables[0];
      const dernier = focalisables[focalisables.length - 1];
      const actif = document.activeElement;
      if (!boite.contains(actif)) {
        evenement.preventDefault();
        premier.focus();
      } else if (evenement.shiftKey && (actif === premier || actif === boite)) {
        evenement.preventDefault();
        dernier.focus();
      } else if (!evenement.shiftKey && (actif === dernier || actif === boite)) {
        evenement.preventDefault();
        premier.focus();
      }
    }

    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("keydown", surTouche);
      if (declencheur && declencheur.isConnected) declencheur.focus();
    };
  }, [editeurOuvert]);

  function fermerEdition() {
    setEdition(null);
    setSauvegardeEdition(false);
    setErreurEdition(null);
  }

  async function enregistrerEdition(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!edition || sauvegardeEdition) return;
    setSauvegardeEdition(true);
    setErreurEdition(null);
    try {
      const enregistre =
        edition.champ === "depot" || edition.champ === "projet" || (edition.champ === "adresse" && edition.viaLiaison)
          ? await enregistrerLiaisonEdition()
          : edition.champ === "nom"
            ? await onRenommer(edition.site, edition.valeur.trim())
            : edition.champ === "adresse"
              ? await onAdresse(edition.site, edition.valeur.trim())
              : await onExpirationDomaine(edition.site, edition.valeur || null);
      if (enregistre) fermerEdition();
    } catch (cause) {
      setErreurEdition(cause instanceof Error ? cause.message : "La modification n’a pas été enregistrée.");
    } finally {
      setSauvegardeEdition(false);
    }
  }

  /**
   * La correction proposee par la ligne : adresse reelle, depot
   * `proprietaire/depot` ou projet `prj_…`, verifies cote client puis par
   * mgs (`PATCH /v1/admin/sites/{siteId}`). Le refus de l'API remonte tel
   * quel dans la boite ; le succes relit la page, comme tout le reste.
   */
  async function enregistrerLiaisonEdition(): Promise<boolean> {
    if (!edition) return false;
    const corps =
      edition.champ === "adresse"
        ? corpsLiaisonAdresse(edition.valeur)
        : edition.champ === "depot"
          ? corpsLiaisonDepot(edition.valeur)
          : corpsLiaisonProjet(edition.valeur);
    if (!corps) {
      throw new Error(
        edition.champ === "adresse"
          ? "L’adresse publique doit être une URL HTTPS réelle (pas d’adresse en .invalid)."
          : edition.champ === "depot"
            ? "Le dépôt doit être au format propriétaire/dépôt."
            : "L’identifiant du projet Vercel doit commencer par « prj_ ».",
      );
    }
    await patchLiaisonSite(edition.site.id, corps);
    rafraichirApresLiaison();
    return true;
  }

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

  async function renouvelerDepuisFiche(site: Site): Promise<boolean> {
    if (actionEnCours) return false;
    setActionEnCours(site.id);
    try {
      const identifiants = await onRenouvelerCles(site);
      setIdentifiantsRenouveles(identifiants);
      return identifiants !== null;
    } finally {
      setActionEnCours(null);
    }
  }

  async function changerArchivage(site: Site, action: "archiver" | "restaurer", motif?: string, commentaire?: string) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    try {
      if (await onChangerArchive(site, action, motif, commentaire)) {
        setMenuOuvertId(null);
        setIdentifiantsRenouveles(null);
        setProjetCree(null);
      }
    } finally {
      setActionEnCours(null);
    }
  }

  function confirmerArchivage(site: Site) {
    const action = site.archived_at ? "restaurer" : "archiver";
    const urlPubliqueSansProjet = Boolean(site.url && !site.deploiement?.vercel_project_id);
    if (action === "archiver") {
      // L'inventaire s'affiche avant confirmation : l'agent voit les URL
      // qui seront bloquees, puis verifiees par requete HTTP reelle.
      void (async () => {
        const inventaire = await inventaireSuspension(site.id);
        confirmer({
          titre: `Archiver « ${site.name} » ?`,
          description: urlPubliqueSansProjet
            ? "Ce site a une adresse publique sans projet Vercel relié. La demande sera refusée : reliez son projet avant de suspendre son accès public."
            : site.deploiement?.vercel_project_id
              ? "La protection Vercel sera appliquée et relue pour le projet ; ses appels aux API de la plateforme seront refusés ; la variable SITE_SUSPENDED prendra le relais si une URL résiste. Chaque URL listée sera ensuite vérifiée par requête HTTP réelle. Le dépôt, le projet et les données restent conservés."
              : "Le site sera archivé et ses appels à la plateforme seront refusés. Aucun projet ou URL publique n’est relié. Son historique et ses données restent conservés.",
          libelleConfirmer: "Archiver le site",
          selectMotif: {
            libelle: LIBELLE_MOTIF_SUSPENSION,
            libelleCommentaire: LIBELLE_COMMENTAIRE_SUSPENSION,
            options: [...MOTIFS_SUSPENSION],
          },
          apercu: { libelle: LIBELLE_APERCU_SUSPENSION, lignes: inventaire.lignes, enChargement: false },
          action: (_options, motif, commentaire) => changerArchivage(site, "archiver", motif, commentaire),
        });
      })();
      return;
    }
    confirmer({
      titre: `Réactiver « ${site.name} » ?`,
      description: site.public_access_disabled
        ? "Le site sortira des archives et la protection Vercel précédente sera rétablie. L’URL publique sera vérifiée par requête HTTP réelle. Le dépôt, le projet et les données sont conservés."
        : site.url || site.deploiement?.vercel_project_id
          ? "Cette ancienne archive n’a pas enregistré de protection Vercel. L’accès à la plateforme sera rétabli ; vérifiez l’URL publique après réactivation."
          : "Le site sortira des archives. Ses ressources et son historique sont conservés.",
      libelleConfirmer: "Réactiver le site",
      action: () => changerArchivage(site, "restaurer"),
    });
  }

  function confirmerSuppressionEspace(site: Site) {
    const slug = site.tenant?.slug;
    if (!slug) return;
    confirmer({
      titre: `Supprimer définitivement « ${site.tenant?.name ?? site.name} » et tous ses sites ?`,
      description:
        "Cette action supprime l’espace client, tous ses sites archivés et leurs données de plateforme. Les dépôts GitHub et projets Vercel sont supprimés sauf s’ils sont partagés avec un autre espace client ; dans ce cas, l’opération est refusée. Les bases propres aux applications clientes ne sont pas effacées automatiquement ; les comptes d’authentification partagés et le journal d’audit sont conservés. Archivez d’abord tous les sites du client.",
      libelleConfirmer: "Supprimer le client",
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez l’identifiant technique du client : ${slug}`,
        valeur: slug,
      },
      action: () => onSupprimerEspace(site, slug),
    });
  }

  function confirmerSuppressionSite(site: Site) {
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
      action: (options) => onSupprimerSite(site, site.name, lireOptionsSuppressionSite(options)),
    });
  }

  function confirmerCreationProjet(site: Site) {
    const nomProjet = nomProjetSite(site.name);
    if (!nomProjet) return;
    confirmer({
      titre: `Créer le projet de « ${site.name} » ?`,
      description: `GitHub et Vercel vont créer les ressources pour « ${nomProjet} ». Les identifiants existants seront renouvelés et affichés une seule fois. La confirmation finale du déploiement arrivera via le webhook Vercel.`,
      libelleConfirmer: "Créer le projet",
      action: () => reprendreProjet(site),
    });
  }

  async function reprendreProjet(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    setProjetCree(null);
    setIdentifiantsRenouveles(null);
    try {
      const resultat = await onCreerProjet(site);
      if (!resultat) return;
      setProjetCree({ site, projet: resultat.projet });
      setIdentifiantsRenouveles(resultat.identifiants);
      setMenuOuvertId(null);
    } finally {
      setActionEnCours(null);
    }
  }

  function basculerMenu(site: Site, evenement: { currentTarget: HTMLButtonElement }) {
    if (menuOuvertId === site.id) {
      boutonMenuActif.current = null;
      menuActionsActif.current = null;
      setMenuOuvertId(null);
      return;
    }
    boutonMenuActif.current = evenement.currentTarget;
    const rect = evenement.currentTarget.getBoundingClientRect();
    const largeur = Math.min(244, window.innerWidth - 24);
    const maxLeft = Math.max(12, window.innerWidth - largeur - 12);
    const left = Math.min(Math.max(12, rect.right - largeur), maxLeft);
    const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 472));
    setMenuPosition({ top, left });
    setMenuOuvertId(site.id);
    // Detection paresseuse : a l'ouverture du menu seulement, et seulement
    // pour une ligne qui a un projet ou un depot non lie a proposer, avec
    // le droit que la route suggestions exige (`sites.manage`). Aucune
    // requete de suggestions au chargement de la liste.
    const aUnChampNonLie =
      !site.archived_at &&
      (!site.deploiement?.vercel_project_id || !site.deploiement?.github_repository);
    if (
      aUnChampNonLie &&
      roleAutorisePermission(role, "sites.manage") &&
      !suggestionsParSite[site.id]
    ) {
      void chargerSuggestions(site).catch(() => {
        // L'erreur est memorisee pour le menu ; elle s'y affiche telle quelle.
      });
    }
  }

  const peutModifierSites = roleAutorisePermission(role, "sites.manage");
  const peutGererIdentifiants = roleAutorisePermission(role, "secrets.manage");
  const peutProvisionnerSites =
    roleAutorisePermission(role, "sites.provision") && peutGererIdentifiants;
  const peutGererClients = roleAutorisePermission(role, "clients.manage");
  const peutDeployerVercel = roleAutorisePermission(role, "vercel.deploy");

  /**
   * Resynchronise l'etat Vercel d'une ligne : rejoue le meme appel status que
   * l'effet de sondage, memorise la cause explicite eventuelle pour cette
   * ligne (jeton invalide ou autre message serveur tel quel), puis relit la
   * liste via le callback parent existant. Un seul appel par clic, aucun
   * retry automatique ; l'echec reseau remonte en banniere.
   */
  async function resynchroniserStatutSite(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    setCorrectionErreur(null);
    try {
      const response = await fetch(`/api/admin/sites/${site.id}/status`, { cache: "no-store" });
      const corps: unknown = await response.json().catch(() => null);
      const cause = analyserCauseStatutSite(corps);
      if (cause) {
        setCausesStatutParSite((courant) => ({ ...courant, [site.id]: cause }));
      }
      // Meme reponse status, meme lecture que le sondage automatique : le
      // champ `synchronise` decide de la preuve affichee par le badge.
      setSynchronisationVercelParSite((courant) => ({
        ...courant,
        [site.id]: (corps as { synchronise?: unknown } | null)?.synchronise === true,
      }));
      onSynchronisqueSites?.();
    } catch {
      setCorrectionErreur("La resynchronisation de l’état Vercel a échoué.");
    } finally {
      setActionEnCours(null);
    }
  }

  /**
   * Reteste la joignabilite d'une ligne injoignable ou inconnue : un appel
   * direct a la route sonde dediee (`POST /v1/admin/sites/:siteId/sonde`,
   * garde `sites.view` cote mgs), qui sonde immediatement, persiste
   * `reachable`/`probed_at` et rend le resultat reel. Aucun reenregistrement
   * d'adresse : plus aucun PATCH adresse detourne pour un retest, plus
   * d'entree d'audit parasite ni de toast « Adresse modifiee » menteur.
   * La garde du bouton suit le patron le plus proche du panneau, celui de
   * « Resynchroniser » (lecture active de l'etat, meme famille `sites.view`) :
   * la sonde est une lecture active, pas une modification — aucun droit de
   * modification n'est requis, et l'onglet Sites est deja garde par
   * `sites.view`. Le refus serveur (400 sans adresse, 409 site archive)
   * s'affiche tel quel ; le succes relit la liste par le callback parent.
   */
  async function retesterSite(site: Site) {
    if (actionEnCours) return;
    setActionEnCours(site.id);
    setCorrectionErreur(null);
    setCorrectionResultat(null);
    try {
      const response = await fetch(`/api/admin/sites/${encodeURIComponent(site.id)}/sonde`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      const corps = (await response.json().catch(() => null)) as {
        joignable?: unknown;
        reachable?: unknown;
        error?: unknown;
      } | null;
      if (!response.ok) {
        throw new Error(
          typeof corps?.error === "string" && corps.error.trim()
            ? corps.error
            : "La sonde de joignabilité a échoué.",
        );
      }
      const joignable =
        corps?.joignable === "joignable" || corps?.joignable === "injoignable" || corps?.joignable === "inconnu"
          ? corps.joignable
          : corps?.reachable === true
            ? "joignable"
            : corps?.reachable === false
              ? "injoignable"
              : "inconnu";
      setCorrectionResultat({
        site,
        message:
          joignable === "joignable"
            ? `« ${site.name} » joignable — vérifié à l’instant.`
            : joignable === "injoignable"
              ? `« ${site.name} » toujours injoignable — vérifié à l’instant.`
              : `État de « ${site.name} » inconnu après la sonde — vérifié à l’instant.`,
        lien: null,
        detail: null,
      });
      if (onSynchronisqueSites) onSynchronisqueSites();
      else onReessayerSites();
    } catch (cause) {
      setCorrectionErreur(
        cause instanceof Error ? cause.message : "La sonde de joignabilité a échoué.",
      );
    } finally {
      setActionEnCours(null);
    }
  }

  /** Ouvre le dialogue d'edition d'echeance existant, prepositionne sur ce site. */
  function ouvrirEditionExpiration(site: Site) {
    setEdition({ site, champ: "expiration", valeur: site.domain_expires_at ?? "" });
  }

  /**
   * Renvoi de la fiche vers la ligne de la liste : la fiche se ferme, puis le
   * dialogue d'edition d'echeance existant s'ouvre sur ce site. Aucun second
   * dialogue n'est cree dans la fiche.
   */
  function ouvrirEditionExpirationDepuisFiche(site: Site) {
    fermerFiche();
    ouvrirEditionExpiration(site);
  }

  /** La ligne relue apres une liaison reussie : le mecanisme de rechargement deja en place. */
  function rafraichirApresLiaison() {
    if (onLiaisonMiseAJour) onLiaisonMiseAJour();
    else onReessayerSites();
  }

  /**
   * Charge (une fois par site affiche) les suggestions detectees par mgs.
   * Appelee uniquement a l'ouverture du menu Options d'une ligne qui a un
   * champ non lie a proposer, ou au clic sur l'action primaire pas encore
   * resolue — jamais au chargement de la liste. Le refus est leve apres
   * avoir ete memorise pour le menu : l'appelant « resoudre » l'affiche en
   * banniere, l'ouverture du menu le montre dans le menu lui-meme.
   */
  async function chargerSuggestions(site: Site): Promise<SuggestionsSite> {
    const enCache = suggestionsParSite[site.id];
    if (enCache) return enCache;
    const enCours = suggestionsEnCoursRef.current.get(site.id);
    if (enCours) return enCours;
    const promesse = (async (): Promise<SuggestionsSite> => {
      setSuggestionsEnChargementPour((courant) => ({ ...courant, [site.id]: true }));
      setSuggestionsErreurParSite((courant) => {
        const suivant = { ...courant };
        delete suivant[site.id];
        return suivant;
      });
      try {
        const suggestions = await chargerSuggestionsSite(site.id);
        setSuggestionsParSite((courant) => ({ ...courant, [site.id]: suggestions }));
        setSuggestionsChargeesPour((courant) => ({ ...courant, [site.id]: true }));
        return suggestions;
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : "La détection du projet Vercel et du dépôt GitHub a échoué.";
        setSuggestionsErreurParSite((courant) => ({ ...courant, [site.id]: message }));
        setSuggestionsChargeesPour((courant) => ({ ...courant, [site.id]: true }));
        throw new Error(message);
      } finally {
        suggestionsEnCoursRef.current.delete(site.id);
        setSuggestionsEnChargementPour((courant) => ({ ...courant, [site.id]: false }));
      }
    })();
    suggestionsEnCoursRef.current.set(site.id, promesse);
    return promesse;
  }

  /** Apres une correction reussie, la detection de cette ligne repart de zero a la prochaine ouverture. */
  function oublierSuggestions(siteId: string) {
    setSuggestionsParSite((courant) => {
      const suivant = { ...courant };
      delete suivant[siteId];
      return suivant;
    });
    setSuggestionsChargeesPour((courant) => {
      const suivant = { ...courant };
      delete suivant[siteId];
      return suivant;
    });
  }

  function ouvrirFiche(site: Site, section?: SectionFicheSite) {
    setSectionFicheDemandee(section ?? null);
    setSiteFiche(site);
  }

  function iconeProposition(kind: PropositionExecutable["kind"]): NomIcone {
    switch (kind) {
      case "adresse":
        return "alerte";
      case "depot":
        return "lien";
      case "vercel-lier":
        return "lien";
      case "redeployer":
        return "restaurer";
      case "vercel":
        return "eclair";
    }
  }

  /**
   * Execute la correction choisie sur une ligne, sans quitter la liste.
   *
   * Deployer et redeployer passent par les demandeurs partages
   * d'`operations-site.tsx` (meme confirmation, meme code personnel que la
   * fiche) ; lier le projet ou le depot detecte passe par
   * `demanderLiaisonDetectee` (PATCH direct, aucun champ a taper) ; le
   * manuel ouvre la boite d'edition existante, en repli seulement
   * (« saisir un autre »). Tout succes affiche son message — et le lien
   * rendu par mgs quand il y en a un — puis relit la liste ; tout refus
   * s'affiche tel quel, aucun lien n'est invente.
   */
  async function lancerExecutable(site: Site, executable: PropositionExecutable) {
    setMenuOuvertId(null);
    switch (executable.mode) {
      case "deployer":
        demanderPremierDeploiement({
          site: { id: site.id, name: site.name },
          confirmer,
          onDebut: () => {
            setCorrectionResultat(null);
            setCorrectionErreur(null);
          },
          onEnCours: (enCours) => setActionEnCours(enCours ? site.id : null),
          onErreur: (message) => setCorrectionErreur(message),
          onResultat: (resultat) => {
            setCorrectionResultat({
              site,
              message: resultat.already_configured
                ? `Projet déjà configuré pour « ${site.name} ».`
                : `Premier déploiement lancé pour « ${site.name} » sur Vercel.`,
              lien: urlHttpExterne(resultat.website_url),
              detail: resultat.avertissement,
            });
            oublierSuggestions(site.id);
          },
          onSucces: () => rafraichirApresLiaison(),
        });
        return;
      case "redeployer":
        demanderRedeploiement({
          site: { id: site.id, name: site.name },
          confirmer,
          onDebut: () => {
            setCorrectionResultat(null);
            setCorrectionErreur(null);
          },
          onEnCours: (enCours) => setActionEnCours(enCours ? site.id : null),
          onErreur: (message) => setCorrectionErreur(message),
          onResultat: (resultat) =>
            setCorrectionResultat({ site, message: resultat.message, lien: null, detail: null }),
          onSucces: () => rafraichirApresLiaison(),
        });
        return;
      case "lier-detecte": {
        const enCours = (valeur: boolean) => setActionEnCours(valeur ? site.id : null);
        const surSucces = (message: string) => (reponse: ReponseLiaison) => {
          setCorrectionResultat({
            site,
            message,
            lien: urlHttpExterne(reponse.url_publique),
            detail: null,
          });
          oublierSuggestions(site.id);
          rafraichirApresLiaison();
        };
        if (executable.suggestionVercel) {
          const corps = corpsLiaisonSuggestionVercel(executable.suggestionVercel);
          if (!corps) {
            setCorrectionErreur("Le projet Vercel détecté ne peut pas être lié : son identifiant est invalide.");
            return;
          }
          const domaines = executable.suggestionVercel.domaines.length
            ? ` Domaines détectés : ${executable.suggestionVercel.domaines.join(", ")}.`
            : "";
          demanderLiaisonDetectee({
            site: { id: site.id, name: site.name },
            confirmer,
            libelleDetecte: executable.suggestionVercel.nom,
            nature: "Le projet Vercel",
            description: `Le projet Vercel détecté « ${executable.suggestionVercel.nom} » (${executable.suggestionVercel.id}) sera vérifié auprès de Vercel à l’enregistrement, puis relié à ce site.${domaines} Aucun identifiant n’est à saisir.`,
            corps,
            onEnCours: enCours,
            onErreur: setCorrectionErreur,
            onSucces: surSucces(`Projet Vercel détecté lié à « ${site.name} ».`),
          });
          return;
        }
        if (executable.suggestionGithub) {
          const corps = corpsLiaisonSuggestionGithub(executable.suggestionGithub);
          if (!corps) {
            setCorrectionErreur("Le dépôt GitHub détecté ne peut pas être lié : son nom est invalide.");
            return;
          }
          const descriptionDepot = executable.suggestionGithub.description
            ? ` ${executable.suggestionGithub.description}`
            : "";
          demanderLiaisonDetectee({
            site: { id: site.id, name: site.name },
            confirmer,
            libelleDetecte: executable.suggestionGithub.full_name,
            nature: "Le dépôt GitHub",
            description: `Le dépôt GitHub détecté « ${executable.suggestionGithub.full_name} » sera vérifié auprès de GitHub à l’enregistrement, puis relié à ce site.${descriptionDepot} Aucun identifiant n’est à saisir.`,
            corps,
            onEnCours: enCours,
            onErreur: setCorrectionErreur,
            onSucces: surSucces(`Dépôt GitHub détecté lié à « ${site.name} ».`),
          });
          return;
        }
        return;
      }
      case "manuel":
        if (executable.kind === "adresse") {
          setEdition({ site, champ: "adresse", valeur: site.url ?? "", viaLiaison: true });
        } else if (executable.kind === "vercel-lier") {
          setEdition({ site, champ: "projet", valeur: "" });
        } else if (executable.kind === "depot") {
          setEdition({ site, champ: "depot", valeur: "" });
        }
        return;
      case "fiche":
        ouvrirFiche(site, "development");
        return;
      case "resoudre": {
        // Suggestions pas encore chargees : on les charge au clic (une seule
        // ligne, a la demande), puis on lie le candidat detecte ou on
        // renvoie a la fiche. Un refus de detection s'affiche tel quel.
        setActionEnCours(site.id);
        setCorrectionErreur(null);
        try {
          const suggestions = await chargerSuggestions(site);
          if (executable.kind === "vercel-lier" && suggestions.vercel) {
            setActionEnCours(null);
            await lancerExecutable(site, {
              kind: "vercel-lier",
              mode: "lier-detecte",
              libelle: `Lier le projet détecté : ${suggestions.vercel.nom}`,
              suggestionVercel: suggestions.vercel,
            });
            return;
          }
          if (executable.kind === "depot" && suggestions.github) {
            setActionEnCours(null);
            await lancerExecutable(site, {
              kind: "depot",
              mode: "lier-detecte",
              libelle: `Lier ${suggestions.github.full_name}`,
              suggestionGithub: suggestions.github,
            });
            return;
          }
          ouvrirFiche(site, "development");
        } catch (cause) {
          setCorrectionErreur(
            cause instanceof Error ? cause.message : "La détection du projet Vercel et du dépôt GitHub a échoué.",
          );
        } finally {
          setActionEnCours(null);
        }
        return;
      }
    }
  }

  const totalSites = pagination.total || sites.length;
  const sitesSains = sites.filter((site) => !site.archived_at && site.joignable === "joignable").length;
  const sitesDesactives = sites.filter((site) => Boolean(site.archived_at)).length;
  const sitesActifs = sites.filter((site) => !site.archived_at).length;
  const sitesPublicsAverifier = sites.filter(
    (site) => Boolean(site.archived_at && !site.public_access_disabled && (site.url || site.deploiement?.vercel_project_id)),
  ).length;
  const sitesProtectionEnregistree = sites.filter((site) => Boolean(site.archived_at && site.public_access_disabled)).length;
  const sitesAutomatises = sites.filter(
    (site) => Boolean(site.deploiement?.vercel_project_id && site.deploiement?.github_repository),
  ).length;
  const totalEspaces = paginationEspaces.total || espaces.length;
  const tauxEnService = sitesActifs > 0 ? Math.round((sitesSains / sitesActifs) * 100) : 0;
  const filtresActifs =
    (filtres.saisie ? 1 : 0) +
    (filtres.etat ? 1 : 0) +
    (filtres.archive !== "actifs" ? 1 : 0) +
    (filtres.type ? 1 : 0) +
    (filtres.liaison ? 1 : 0);

  function exporterCsv() {
    if (!sites.length) return;
    exporterListeCsv(
      `sites-${filtres.etat || "tous"}`,
      ["Nom", "Espace client", "Adresse", "Échéance du domaine", "Type", "Dernier appel authentifié", "Modèle", "Dépôt"],
      sites.map((site) => [
        site.name,
        site.tenant?.name ?? "",
        site.url ?? "",
        site.domain_expires_at ?? "",
        libelleTypeSite(site.site_type),
        site.last_seen_at ?? "",
        site.template_version,
        site.deploiement?.github_repository ?? "",
      ]),
    );
  }

  return (
    <SuiviDossiers type="site" ids={sites.map((site) => site.id)}>
      <div className={styles.conteneur}>
        <header className={styles.enteteSection}>
          <div className={styles.titreLigne}>
            <div className={styles.titreBloc}>
              <span className={styles.surtitre}>Console · Sites</span>
              <h2>
                Sites &amp; déploiements
                <span className={styles.compteurTitre}>{totalSites}</span>
              </h2>
              <p>
                Pilotez vos sites clients, leurs dépôts GitHub et leurs projets Vercel depuis une vue unique.
              </p>
            </div>
            <div className={styles.actionsEntete}>
              <button
                className={styles.boutonSecondaire}
                type="button"
                disabled={!sites.length || chargement}
                onClick={exporterCsv}>
                <Icone nom="telecharger" taille={15} />
                Exporter cette page en CSV ({sites.length})
              </button>
              {peutProvisionnerSites && (
                <button className={styles.boutonPrimaire} type="button" onClick={() => setProvisionnerOuvert(true)}>
                  <Icone nom="plus" taille={15} />
                  Nouveau site
                </button>
              )}
            </div>
          </div>

          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard}>
              <div className={`${styles.kpiIcone} ${styles.kpiIconeBleu}`}>
                <Icone nom="globe" taille={17} />
              </div>
              <div className={styles.kpiContenu}>
                <span className={styles.kpiEntete}>Sites correspondants</span>
                <strong className={styles.kpiValeur}>{totalSites}</strong>
                <span className={styles.kpiNote}>Selon les filtres appliqués</span>
              </div>
            </div>

            <div className={styles.kpiCard}>
              <div className={`${styles.kpiIcone} ${styles.kpiIconeVert}`}>
                <Icone nom="check" taille={17} />
              </div>
              <div className={styles.kpiContenu}>
                <span className={styles.kpiEntete}>
                  {filtres.archive === "archives" ? "Sites archivés · sur cette page" : "Joignables au dernier test · sur cette page"}
                </span>
                <strong className={styles.kpiValeur}>
                  {filtres.archive === "archives" ? sitesDesactives : sitesSains}
                </strong>
                <span className={styles.kpiNote}>
                  {filtres.archive === "archives"
                    ? `${sitesDesactives} sur cette page · ${sitesProtectionEnregistree} protections Vercel enregistrées, URL à vérifier${sitesPublicsAverifier ? ` · ${sitesPublicsAverifier} anciennes archives à vérifier` : ""}`
                    : sites.length > 0 ? `${tauxEnService}% de la page actuelle` : "Prêts à déployer"}
                </span>
              </div>
            </div>

            <div className={styles.kpiCard}>
              <div className={`${styles.kpiIcone} ${styles.kpiIconeOrange}`}>
                <Icone nom="eclair" taille={17} />
              </div>
              <div className={styles.kpiContenu}>
                <span className={styles.kpiEntete}>Automatisés · sur cette page</span>
                <strong className={styles.kpiValeur}>{sitesAutomatises}</strong>
                <span className={styles.kpiNote}>Dépôt GitHub et projet Vercel présents</span>
              </div>
            </div>

            <div className={styles.kpiCard}>
              <div className={`${styles.kpiIcone} ${styles.kpiIconeNeutre}`}>
                <Icone nom="batiment" taille={17} />
              </div>
              <div className={styles.kpiContenu}>
                <span className={styles.kpiEntete}>Espaces correspondants</span>
                <strong className={styles.kpiValeur}>{totalEspaces}</strong>
                <span className={styles.kpiNote}>Selon les filtres appliqués</span>
              </div>
            </div>
          </div>
        </header>

        <section className={styles.panneau}>
          <div className={styles.barreNavigation}>
            <div className={styles.sousOnglets} role="group" aria-label="Vue des sites">
              <button
                type="button"
                aria-pressed={vueActive === "sites"}
                className={`${styles.sousOnglet} ${vueActive === "sites" ? styles.sousOngletActif : ""}`}
                onClick={() => choisirVue("sites")}>
                Projets &amp; sites web
                <span className={styles.compteurBadge}>{totalSites}</span>
              </button>
              <button
                type="button"
                aria-pressed={vueActive === "espaces"}
                className={`${styles.sousOnglet} ${vueActive === "espaces" ? styles.sousOngletActif : ""}`}
                onClick={() => choisirVue("espaces")}>
                Espaces clients
                <span className={styles.compteurBadge}>{totalEspaces}</span>
              </button>
            </div>

            {vueActive === "sites" && (
              <div className={styles.barreNavigationDroite}>
                <span className={styles.resultatCompteur}>
                  {pagination.total > 0
                    ? `${pagination.total} site${pagination.total > 1 ? "s" : ""}`
                    : "Aucun site"}
                </span>
                {filtresActifs > 0 && (
                  <button
                    className={styles.boutonEffacerFiltres}
                    type="button"
                    onClick={() => onFiltres({ saisie: "", etat: "", archive: "actifs", type: "", liaison: "", page: 1 })}>
                    Effacer les filtres
                    <span className={styles.compteurFiltres}>{filtresActifs}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {vueActive === "sites" && (
            <div className={styles.filtres}>
              <div className={styles.rechercheWrapper} data-champ-recherche="sites">
                <ChampRecherche
                  valeur={filtres.saisie}
                  onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
                  libelle="Rechercher un site"
                  placeholder="Nom, URL ou espace…"
                  onClear={() => onFiltres({ saisie: "" })}
                />
              </div>

              <div className={styles.groupeFiltre}>
                <span className={styles.groupeLabel}>Vue</span>
                <div className={styles.pillsEtats} role="group" aria-label="Archives">
                  {([
                    { valeur: "actifs", libelle: "Actifs" },
                    { valeur: "archives", libelle: "Archives" },
                    { valeur: "tous", libelle: "Tous" },
                  ] as const).map((option) => (
                    <button
                      key={option.valeur}
                      type="button"
                      className={`${styles.pillEtat} ${filtres.archive === option.valeur ? styles.pillEtatActif : ""}`}
                      aria-pressed={filtres.archive === option.valeur}
                      onClick={() => {
                        if (filtres.etat && option.valeur !== filtres.archive) {
                          const libelleEtat = [...ETATS_SITE_DISPONIBILITE, ...ETATS_SITE_ACTIVITE]
                            .find((etat) => etat.valeur === filtres.etat)?.libelle ?? filtres.etat;
                          setMentionEtatEfface(
                            `Filtre État effacé par le changement de vue : « ${libelleEtat} » n’est plus appliqué. Réappliquez-le depuis les filtres État si besoin.`,
                          );
                        } else if (option.valeur !== filtres.archive) {
                          setMentionEtatEfface(null);
                        }
                        onFiltres({ archive: option.valeur, etat: "", page: 1 });
                      }}>
                      {option.libelle}
                    </button>
                  ))}
                </div>
              </div>

              {mentionEtatEfface ? (
                <p className="notice warning" role="status">
                  {mentionEtatEfface}{" "}
                  <button type="button" className="text-button" onClick={() => setMentionEtatEfface(null)}>
                    Fermer
                  </button>
                </p>
              ) : null}

              {filtres.archive !== "archives" && (
                <>
                  <div className={styles.groupeFiltre}>
                    <span className={styles.groupeLabel}>État · un seul filtre à la fois</span>
                    <div className={styles.pillsEtats} role="group" aria-label="État des sites, un seul filtre à la fois">
                      <button
                        type="button"
                        className={`${styles.pillEtat} ${filtres.etat === "" ? styles.pillEtatActif : ""}`}
                        aria-pressed={filtres.etat === ""}
                        onClick={() => { setMentionEtatEfface(null); onFiltres({ etat: "", page: 1 }); }}>
                        Tous
                      </button>
                      {ETATS_SITE_DISPONIBILITE.map((option) => (
                        <button
                          key={option.valeur}
                          type="button"
                          className={`${styles.pillEtat} ${filtres.etat === option.valeur ? styles.pillEtatActif : ""}`}
                          aria-pressed={filtres.etat === option.valeur}
                          onClick={() => { setMentionEtatEfface(null); onFiltres({ etat: option.valeur, page: 1 }); }}>
                          Disponibilité · {option.libelle}
                        </button>
                      ))}
                      {ETATS_SITE_ACTIVITE.map((option) => (
                        <button
                          key={option.valeur}
                          type="button"
                          className={`${styles.pillEtat} ${filtres.etat === option.valeur ? styles.pillEtatActif : ""}`}
                          aria-pressed={filtres.etat === option.valeur}
                          onClick={() => { setMentionEtatEfface(null); onFiltres({ etat: option.valeur, page: 1 }); }}>
                          Activité · {option.libelle}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className={styles.groupeFiltre}>
                <span className={styles.groupeLabel}>Type</span>
                <div className={styles.pillsEtats} role="group" aria-label="Type des sites">
                  {TYPES_SITE_FILTRE.map((option) => (
                    <button
                      key={option.valeur || "tous"}
                      type="button"
                      className={`${styles.pillEtat} ${filtres.type === option.valeur ? styles.pillEtatActif : ""}`}
                      aria-pressed={filtres.type === option.valeur}
                      onClick={() => onFiltres({ type: option.valeur, page: 1 })}>
                      {option.libelle}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.groupeFiltre}>
                <span className={styles.groupeLabel}>Liaison</span>
                <div
                  className={styles.pillsEtats}
                  role="group"
                  aria-label="Liaison des sites : dépôt GitHub et projet Vercel présents ou non"
                  title="Lié : dépôt GitHub et projet Vercel présents. Non lié : au moins l’un des deux absent.">
                  {LIAISONS_SITE_FILTRE.map((option) => (
                    <button
                      key={option.valeur || "toutes"}
                      type="button"
                      className={`${styles.pillEtat} ${filtres.liaison === option.valeur ? styles.pillEtatActif : ""}`}
                      aria-pressed={filtres.liaison === option.valeur}
                      onClick={() => onFiltres({ liaison: option.valeur, page: 1 })}>
                      {option.libelle}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {vueActive === "sites" && erreurSites ? (
          <div className="notice error" role="alert">
            <p>{erreurSites}</p>
            <Bouton variante="secondary" desactive={busy || chargement} onClick={onReessayerSites}>
              Réessayer la lecture
            </Bouton>
          </div>
        ) : null}

        {vueActive === "sites" ? (
          chargement ? (
            <Squelette lignes={6} colonnes={6} />
          ) : sites.length === 0 && erreurSites ? null : sites.length === 0 ? (
            <EtatVide
              titre={
                filtres.saisie || filtres.etat || filtres.type || filtres.liaison || filtres.archive === "archives"
                  ? "Aucun site ne correspond à ces critères."
                  : "Aucun site client enregistré."
              }
              description={
                filtres.saisie || filtres.etat || filtres.type || filtres.liaison || filtres.archive === "archives"
                  ? "Essayez d’effacer vos filtres ou de consulter une autre vue."
                  : "Créez votre premier projet client pour générer le dépôt GitHub et le déploiement Vercel."
              }>
              {filtres.saisie || filtres.etat || filtres.type || filtres.liaison || filtres.archive === "archives" ? (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => onFiltres({ saisie: "", etat: "", archive: "actifs", type: "", liaison: "", page: 1 })}>
                  Effacer les filtres
                </button>
              ) : peutProvisionnerSites ? (
                <button className={styles.boutonPrimaire} type="button" onClick={() => setProvisionnerOuvert(true)}>
                  Créer un site client
                </button>
              ) : null}
            </EtatVide>
          ) : (
            <div className={styles.tableauCarte}>
              <div className={styles.tableauWrapper}>
                <table className={styles.tableau}>
                  <caption className="visually-hidden">Liste des sites clients</caption>
                  <thead>
                    <tr>
                      <th
                        scope="col"
                        aria-sort={
                          filtres.tri === "name" ? (filtres.sens === "desc" ? "descending" : "ascending") : "none"
                        }>
                        <button
                          type="button"
                          className={`${styles.thTri} ${filtres.tri === "name" ? styles.thTriActif : ""}`}
                          onClick={() => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name"))}>
                          Site
                          <span className={styles.flecheTri} aria-hidden="true">
                            {filtres.tri === "name" ? (filtres.sens === "desc" ? "▼" : "▲") : "↕"}
                          </span>
                        </button>
                      </th>
                      <th scope="col">Statut / Liaison</th>
                      <th scope="col">URL / Domaine</th>
                      <th
                        scope="col"
                        aria-sort={
                          filtres.tri === "last_seen_at"
                            ? filtres.sens === "desc"
                              ? "descending"
                              : "ascending"
                            : "none"
                        }>
                        <button
                          type="button"
                          className={`${styles.thTri} ${filtres.tri === "last_seen_at" ? styles.thTriActif : ""}`}
                          onClick={() =>
                            onFiltres(prochainTri(filtres.tri, filtres.sens, "last_seen_at", "name"))
                          }>
                          Dernier appel authentifié
                          <span className={styles.flecheTri} aria-hidden="true">
                            {filtres.tri === "last_seen_at" ? (filtres.sens === "desc" ? "▼" : "▲") : "↕"}
                          </span>
                        </button>
                      </th>
                      <th scope="col" className={styles.colActions}>
                        <span className="visually-hidden">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sites.map((site) => {
                      const urlSite = urlHttpExterne(site.url);
                      const repo = site.deploiement?.github_repository;
                      const menuEstOuvert = menuOuvertId === site.id;
                      const creationPossible =
                        peutProvisionnerSites &&
                        !site.archived_at &&
                        !repo &&
                        !site.deploiement?.vercel_project_id;
                      const urlReelle = !adressePubliqueInvalide(site.url);
                      const suggestionsSite = suggestionsParSite[site.id] ?? null;
                      const executables = propositionsExecutables(
                        site,
                        {
                          peutProvisionner: peutProvisionnerSites,
                          peutModifier: peutModifierSites,
                          peutDeployer: peutDeployerVercel,
                        },
                        suggestionsChargeesPour[site.id] === true,
                        suggestionsSite,
                      );
                      const primaire = executables[0] ?? null;
                      const propositionsSecondaires = executables.slice(1);
                      const activite = libellesActiviteSite(site.actif, site.last_seen_at);
                      // Deux faits distincts par fournisseur : le rattachement
                      // en base (l'identifiant de la ligne) et la connexion
                      // prouvee dans les payloads deja charges. Pour GitHub, la
                      // liste ne charge aucune verification fournisseur : ni
                      // preuve ni cause ne sont donc passees. Pour Vercel, seules
                      // la cause explicite du sondage status et son champ
                      // `synchronise` deja memorises font foi — le statut en
                      // base de la ligne ne prouve pas une connexion recente.
                      const decisionGithub = decisionLiaisonFournisseur({
                        present: Boolean(repo),
                        titreAbsent: "Aucun dépôt GitHub référencé pour ce site",
                        titreLieNonVerifie: repo
                          ? `Dépôt ${repo} référencé pour ce site ; accès et permissions GitHub non vérifiés — ${TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE}`
                          : TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE,
                      });
                      const causeStatutVercel = causesStatutParSite[site.id] ?? null;
                      const decisionVercel = decisionLiaisonFournisseur({
                        present: Boolean(site.deploiement?.vercel_project_id),
                        preuveVerifiee: synchronisationVercelParSite[site.id] === true,
                        causeCourte: causeStatutVercel
                          ? libelleCauseStatutSite(causeStatutVercel)
                          : synchronisationVercelParSite[site.id] === false
                            ? "État Vercel non synchronisé"
                            : null,
                        jetonVercelInvalide: estCauseJetonVercelInvalide(causeStatutVercel),
                        titreAbsent: "Aucun projet Vercel référencé pour ce site",
                        titreLieNonVerifie: site.deploiement?.vercel_project_id
                          ? `Projet Vercel ${site.deploiement.vercel_project_id} référencé pour ce site ; accès, domaine et protection publique non vérifiés — ${TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE}`
                          : TITRE_LIAISON_NON_VERIFIEE_DEPUIS_LISTE,
                        titreConnecte: site.deploiement?.vercel_project_id
                          ? `Projet Vercel ${site.deploiement.vercel_project_id} référencé pour ce site ; fournisseur interrogé avec succès lors de la dernière synchronisation depuis cette liste`
                          : undefined,
                      });

                      return (
                        <tr key={site.id}>
                          <td data-label="Site" className={styles.celluleSite}>
                            <div className={styles.siteCellule}>
                              <span className={styles.avatar} data-type={site.site_type} aria-hidden="true">
                                {initialesSite(site.name)}
                              </span>
                              <div className={styles.siteIdentite}>
                                <span className={styles.nomSite} title={site.name}>
                                  {site.name}
                                </span>
                                <span className={styles.clientSite}>
                                  {site.tenant?.name ?? "Espace client inconnu"}
                                  {site.tenant?.slug ? ` · ${site.tenant.slug}` : ""}
                                </span>
                                {/* La version et le type vivent sous le nom, comme les
                                    metadonnees d'un projet : leur colonne poussait le
                                    tableau hors du cadre a 1440 px, et la colonne
                                    d'actions collee au bord la recouvrait. */}
                                <span className={styles.metaSite}>
                                  <code className={styles.versionCode}>{site.template_version || "—"}</code>
                                  <span className={styles.typePill}>{libelleTypeSite(site.site_type)}</span>
                                </span>
                                {site.archived_at && (
                                  <span className={styles.noteArchive}>
                                    {site.public_access_disabled
                                      ? site.public_access_verified
                                        ? "URL publique bloquée et vérifiée · "
                                        : "Protection Vercel enregistrée · URL à vérifier · "
                                      : site.url || site.deploiement?.vercel_project_id
                                        ? "Ancienne archive · public à vérifier · "
                                        : "Archivé · "}
                                    {displayDate(site.archived_at)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          <td data-label="Statut / Liaison" className={styles.celluleStatut}>
                            <div className={styles.statutEntete}>
                              {etatSiteBadge(site)}
                              {site.deploiement?.vercel_project_id
                                ? etatDeploiement(
                                    site.deploiement.statut,
                                    site.deploiement.updated_at,
                                    causesStatutParSite[site.id] ?? null,
                                  )
                                : null}
                            </div>
                            <div className={styles.liaisonLigne}>
                              <span
                                className={styles.liaisonItem}
                                title={decisionGithub.titre}>
                                <span
                                  className={styles.pointLiaison}
                                  data-ton={decisionGithub.ton}
                                  aria-hidden="true"
                                />
                                GitHub · {decisionGithub.libelle}
                              </span>
                              <span
                                className={styles.liaisonItem}
                                title={decisionVercel.titre}>
                                <span
                                  className={styles.pointLiaison}
                                  data-ton={decisionVercel.ton}
                                  aria-hidden="true"
                                />
                                Vercel · {decisionVercel.libelle}
                                {decisionVercel.lienConnexionsFournisseurs ? (
                                  <button
                                    className={styles.lienCauseDeploiement}
                                    type="button"
                                    onClick={() => onNavigate("development")}>
                                    Voir Connexions fournisseurs
                                  </button>
                                ) : null}
                              </span>
                            </div>
                          </td>

                          <td data-label="URL / Domaine" className={styles.celluleUrl}>
                            {site.url && urlSite && urlReelle ? (
                              <div className={styles.urlBloc}>
                                {site.archived_at ? (
                                  <span className={styles.valeurAbsente}>
                                    {site.url.replace(/^https?:\/\//, "")}
                                    {site.public_access_disabled
                                      ? " · protection Vercel enregistrée, URL à vérifier"
                                      : " · accès public à vérifier"}
                                  </span>
                                ) : (
                                  <div className={styles.urlLigne}>
                                    <a
                                      href={urlSite}
                                      target="_blank"
                                      rel="noreferrer noopener"
                                      className={styles.lienSite}>
                                      {site.url.replace(/^https?:\/\//, "")}
                                      <Icone nom="fleche-externe" taille={12} />
                                    </a>
                                    <BoutonCopie texte={urlSite} libelle="Copier" />
                                  </div>
                                )}
                                <div className={styles.domaineMeta}>
                                  {badgeExpirationPourSite(site, peutModifierSites ? ouvrirEditionExpiration : undefined)}
                                  {/* Sans echeance, la pastille dit deja « Non renseignee » :
                                      la date vide la repetait a cote. */}
                                  {site.domain_expires_at ? (
                                    <span className={styles.dateMeta}>{displayDateSeule(site.domain_expires_at)}</span>
                                  ) : null}
                                </div>
                              </div>
                            ) : site.url ? (
                              <div className={styles.urlBloc}>
                                {/* L'adresse en base, telle quelle — jamais reconstruite ni liee quand elle est fictive. */}
                                <span className={styles.valeurAbsente}>{site.url} · adresse à corriger</span>
                                <div className={styles.domaineMeta}>
                                  {badgeExpirationPourSite(site, peutModifierSites ? ouvrirEditionExpiration : undefined)}
                                  {site.domain_expires_at ? (
                                    <span className={styles.dateMeta}>{displayDateSeule(site.domain_expires_at)}</span>
                                  ) : null}
                                </div>
                              </div>
                            ) : (
                              <div className={styles.urlBloc}>
                                <span className={styles.valeurAbsente}>Adresse non configurée</span>
                                <span className={styles.dateMeta}>Aucun domaine suivi</span>
                              </div>
                            )}
                          </td>

                          <td data-label="Dernier appel authentifié" className={styles.celluleActivite}>
                            <div className={styles.activite}>
                              <span
                                className={`${styles.pointActivite} ${site.actif ? styles.pointActiviteActif : ""}`}
                                aria-hidden="true"
                              />
                              <div className={styles.activiteTexte}>
                                <span className={styles.activiteTitre}>{activite.titre}</span>
                                <span
                                  className={`${styles.activiteDate} ${activite.sousTexte ? styles.activiteSousTexte : ""}`}>
                                  {site.last_seen_at ? (
                                    <Horodatage
                                      valeur={site.last_seen_at}
                                      prefixe={activite.prefixeDate ?? undefined}
                                    />
                                  ) : (
                                    activite.sousTexte
                                  )}
                                </span>
                              </div>
                            </div>
                          </td>


                          <td data-label="Actions" className={styles.celluleActions}>
                            <div className={styles.actionsGroupe}>
                              {site.archived_at && peutModifierSites && (
                                <button
                                  className={styles.boutonFiche}
                                  type="button"
                                  disabled={actionEnCours === site.id}
                                  onClick={() => confirmerArchivage(site)}
                                >
                                  <Icone nom="restaurer" taille={14} />
                                  Réactiver
                                </button>
                              )}
                              {primaire && (
                                <button
                                  className={styles.boutonProposition}
                                  type="button"
                                  disabled={actionEnCours === site.id}
                                  title={`Action proposée pour ${site.name} : ${primaire.libelle}`}
                                  aria-label={`Action proposée pour ${site.name} : ${primaire.libelle}`}
                                  onClick={() => void lancerExecutable(site, primaire)}>
                                  <Icone nom={iconeProposition(primaire.kind)} taille={14} />
                                  {primaire.libelle}
                                </button>
                              )}
                              {site.deploiement?.vercel_project_id && site.deploiement.statut === null && (
                                <button
                                  className={styles.boutonFiche}
                                  type="button"
                                  disabled={actionEnCours === site.id}
                                  title={`Resynchroniser l’état Vercel de ${site.name}`}
                                  onClick={() => void resynchroniserStatutSite(site)}>
                                  <Icone nom="restaurer" taille={14} />
                                  Resynchroniser
                                </button>
                              )}
                              {roleAutorisePermission(role, "sites.view") &&
                                (site.joignable === "injoignable" || site.joignable === "inconnu") && (
                                <button
                                  className={styles.boutonFiche}
                                  type="button"
                                  disabled={actionEnCours === site.id}
                                  title={`Retester la disponibilité de ${site.name} : sonde immédiate, sans modifier l’adresse`}
                                  onClick={() => void retesterSite(site)}>
                                  <Icone nom="activite" taille={14} />
                                  {actionEnCours === site.id ? "Sondage…" : "Retester"}
                                </button>
                              )}
                              {urlSite && urlReelle && !site.archived_at && (
                                <a
                                  href={urlSite}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  className={styles.boutonIcone}
                                  aria-label={`Visiter le site ${site.name}`}
                                  title="Visiter le site">
                                  <Icone nom="fleche-externe" taille={15} />
                                </a>
                              )}
                              <button
                                className={styles.boutonFiche}
                                type="button"
                                onClick={() => ouvrirFiche(site)}>
                                <Icone nom="fichier" taille={14} />
                                Fiche
                              </button>
                              <button
                                className={`${styles.boutonIcone} ${styles.boutonMenuActions}`}
                                ref={menuEstOuvert ? boutonMenuActif : undefined}
                                type="button"
                                data-menu-site={site.id}
                                aria-label={`Actions pour ${site.name}`}
                                title={`Afficher les actions de ${site.name}`}
                                aria-haspopup="menu"
                                aria-expanded={menuEstOuvert}
                                aria-controls={menuEstOuvert ? `menu-actions-${site.id}` : undefined}
                                onClick={(evenement) => basculerMenu(site, evenement)}>
                                <Icone nom="more" taille={17} />
                                <span className={styles.libelleMenuActions}>Options</span>
                              </button>
                            </div>

                            {menuEstOuvert && menuPosition && typeof document !== "undefined" &&
                              createPortal(
                              <div
                                className={styles.menuActionsDropdown}
                                id={`menu-actions-${site.id}`}
                                data-site-actions-menu={site.id}
                                ref={menuActionsActif}
                                style={{ top: menuPosition.top, left: menuPosition.left }}
                                role="menu"
                                aria-label={`Actions pour ${site.name}`}
                                onKeyDown={(event) => {
                                  if (event.key !== "Escape") return;
                                  event.stopPropagation();
                                  boutonMenuActif.current?.focus();
                                  boutonMenuActif.current = null;
                                  menuActionsActif.current = null;
                                  setMenuOuvertId(null);
                                }}>
                                <div className={styles.menuEntete}>
                                  <strong>{site.name}</strong>
                                  <span>{site.tenant?.name ?? "Espace client inconnu"}</span>
                                </div>

                                {suggestionsEnChargementPour[site.id] && (
                                  <p className={styles.menuSuggestionNote} role="status">
                                    Détection du projet Vercel et du dépôt GitHub…
                                  </p>
                                )}
                                {suggestionsErreurParSite[site.id] && (
                                  <p className={styles.menuSuggestionErreur} role="alert">
                                    {suggestionsErreurParSite[site.id]}
                                  </p>
                                )}
                                {suggestionsSite?.avertissements.map((avertissement) => (
                                  <p key={avertissement} className={styles.menuSuggestionNote}>
                                    {avertissement}
                                  </p>
                                ))}

                                <button
                                  className={styles.menuItem}
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMenuOuvertId(null);
                                    ouvrirFiche(site);
                                  }}>
                                  <Icone nom="fichier" taille={14} />
                                  Ouvrir la fiche du site
                                </button>

                                {propositionsSecondaires.map((proposition) => (
                                  <button
                                    key={`${proposition.kind}-${proposition.mode}`}
                                    className={styles.menuItem}
                                    type="button"
                                    role="menuitem"
                                    disabled={actionEnCours === site.id}
                                    onClick={() => void lancerExecutable(site, proposition)}>
                                    <Icone nom={iconeProposition(proposition.kind)} taille={14} />
                                    {proposition.libelle}
                                  </button>
                                ))}

                                {peutModifierSites && !site.archived_at && (
                                  <>
                                    <button
                                      className={styles.menuItem}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setMenuOuvertId(null);
                                        setEdition({ site, champ: "nom", valeur: site.name });
                                      }}>
                                      <Icone nom="stylo" taille={14} />
                                      Renommer
                                    </button>
                                    <button
                                      className={styles.menuItem}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setMenuOuvertId(null);
                                        setEdition({ site, champ: "adresse", valeur: site.url ?? "", viaLiaison: true });
                                      }}>
                                      <Icone nom="lien" taille={14} />
                                      Modifier l’adresse
                                    </button>
                                    <button
                                      className={styles.menuItem}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setMenuOuvertId(null);
                                        setEdition({
                                          site,
                                          champ: "expiration",
                                          valeur: site.domain_expires_at ?? "",
                                        });
                                      }}>
                                      <Icone nom="calendrier" taille={14} />
                                      Échéance du domaine
                                    </button>
                                  </>
                                )}

                                {!site.archived_at && (
                                  <>
                                    {peutGererIdentifiants && (
                                      <button
                                        className={styles.menuItem}
                                        type="button"
                                        role="menuitem"
                                        disabled={actionEnCours === site.id}
                                        onClick={() => {
                                          setMenuOuvertId(null);
                                          confirmer({
                                            titre: `Créer ou renouveler les identifiants de « ${site.name} » ?`,
                                            description: "Le site reçoit une nouvelle clé et un nouveau secret ; les anciens sont immédiatement révoqués. S’il n’en avait pas, la plateforme en crée. Les valeurs sont affichées une seule fois.",
                                            libelleConfirmer: "Créer ou renouveler",
                                            ton: "rouge",
                                            action: () => renouvelerIdentifiants(site),
                                          });
                                        }}>
                                        <Icone nom="cle" taille={14} />
                                        Créer ou renouveler les clés
                                      </button>
                                    )}
                                    {creationPossible && (
                                      <button
                                        className={styles.menuItem}
                                        type="button"
                                        role="menuitem"
                                        disabled={
                                          actionEnCours === site.id ||
                                          !adresseCompatibleAvecProjet(site.url, site.name) ||
                                          !nomProjetSite(site.name)
                                        }
                                        title={
                                          !adresseCompatibleAvecProjet(site.url, site.name)
                                            ? "L’adresse publique actuelle doit être modifiée avant de créer le projet."
                                            : undefined
                                        }
                                        onClick={() => {
                                          setMenuOuvertId(null);
                                          confirmerCreationProjet(site);
                                        }}>
                                        <Icone nom="eclair" taille={14} />
                                        Créer le projet
                                      </button>
                                    )}
                                    {/* Note texte non interactive : elle explique pourquoi « Creer le projet »
                                        est desactive au-dessus, sans se presenter comme une action du menu. */}
                                    {creationPossible && !adresseCompatibleAvecProjet(site.url, site.name) && (
                                      <p className={styles.menuSuggestionNote}>
                                        <Icone nom="alerte" taille={14} /> Adresse existante à conserver — elle ne sera jamais remplacée automatiquement.
                                      </p>
                                    )}
                                  </>
                                )}

                                {(peutModifierSites || roleAutorisePermission(role, "dossier_tracking.view")) && (
                                  <div className={styles.menuSeparateur} aria-hidden="true" />
                                )}

                                {roleAutorisePermission(role, "dossier_tracking.view") && (
                                  <div className={styles.menuSuivi}>
                                    <SelecteurSuivi
                                      id={site.id}
                                      libelle={`le site ${site.name}`}
                                      lectureSeule={!roleAutorisePermission(role, "dossier_tracking.manage")}
                                    />
                                  </div>
                                )}

                                {peutModifierSites && (
                                  <button
                                    className={`${styles.menuItem} ${styles.menuItemDanger}`}
                                    type="button"
                                    role="menuitem"
                                    disabled={actionEnCours === site.id}
                                    onClick={() => {
                                      setMenuOuvertId(null);
                                      confirmerArchivage(site);
                                    }}>
                                    <Icone nom={site.archived_at ? "restaurer" : "archive"} taille={14} />
                                    {site.archived_at ? "Réactiver le site" : "Archiver le site"}
                                  </button>
                                )}
                                {role === "owner" && site.archived_at && (
                                  <button
                                    className={`${styles.menuItem} ${styles.menuItemDanger}`}
                                    type="button"
                                    role="menuitem"
                                    disabled={actionEnCours === site.id}
                                    onClick={() => {
                                      setMenuOuvertId(null);
                                      confirmerSuppressionSite(site);
                                    }}>
                                    <Icone nom="archive" taille={14} />
                                    Supprimer le site définitivement
                                  </button>
                                )}
                                {role === "owner" && site.tenant?.slug && (
                                  <button
                                    className={`${styles.menuItem} ${styles.menuItemDanger}`}
                                    type="button"
                                    role="menuitem"
                                    disabled={actionEnCours === site.id || !site.archived_at}
                                    title={!site.archived_at ? "Archivez d’abord ce site et tous les autres sites de cet espace." : undefined}
                                    onClick={() => {
                                      setMenuOuvertId(null);
                                      confirmerSuppressionEspace(site);
                                    }}>
                                    <Icone nom="archive" taille={14} />
                                    Supprimer le client définitivement
                                  </button>
                                )}

                              </div>,
                              document.body,
                              `menu-site-${site.id}`,
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : (
          <div className={styles.vueEspaces}>
            {erreurEspaces && (
              <div className="notice error" role="alert">
                <p>{erreurEspaces}</p>
                <Bouton
                  variante="secondary"
                  type="button"
                  desactive={busy || chargement}
                  onClick={onReessayerEspaces}
                >
                  Réessayer les espaces
                </Bouton>
              </div>
            )}
            {(!erreurEspaces || espaces.length > 0) && (
              <ListeEspaces
                suffixe="sites"
                filtres={filtresEspaces}
                onFiltres={onFiltresEspaces}
                pagination={paginationEspaces}
                lignes={espaces}
                busy={busy}
                peutGerer={peutGererClients}
                onStatut={onStatutEspace}
                confirmer={confirmer}
                onVoirFicheResponsable={(cible) => setFicheClientResponsable(cible)}
              />
            )}
          </div>
        )}

        {vueActive === "sites" && (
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
        )}

        {identifiantsRenouveles && (
          <div className={styles.banniere} role="status">
            <div className={styles.banniereEntete}>
              <span className={`${styles.banniereIcone} ${styles.banniereIconeOrange}`}>
                <Icone nom="cle" taille={17} />
              </span>
              <div>
                <strong className={styles.banniereTitre}>
                  Nouvelle clé de « {identifiantsRenouveles.nom} »
                </strong>
                <p className={styles.banniereTexte}>
                  Copiez-la maintenant. Les identifiants précédents ont été révoqués et ne sont plus affichables.
                </p>
              </div>
            </div>
            <textarea
              className={styles.champSecrets}
              readOnly
              rows={2}
              value={`MGS_SITE_KEY=${identifiantsRenouveles.key}\nMGS_SITE_SECRET=${identifiantsRenouveles.secret}`}
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className={styles.banniereActions}>
              <button
                className={styles.boutonPrimaire}
                type="button"
                onClick={() => void copierIdentifiants("renouveles", identifiantsRenouveles)}>
                <Icone nom="copie" taille={14} />
                {copie === "renouveles" ? "Copié !" : "Copier les identifiants"}
              </button>
              <button
                className={styles.boutonSecondaire}
                type="button"
                onClick={() => setIdentifiantsRenouveles(null)}>
                Fermer
              </button>
            </div>
          </div>
        )}

        {projetCree && (
          <div className={styles.banniere} role="status">
            <div className={styles.banniereEntete}>
              <span className={`${styles.banniereIcone} ${styles.banniereIconeVert}`}>
                <Icone nom="check" taille={17} />
              </span>
              <div>
                <strong className={styles.banniereTitre}>Projet créé pour « {projetCree.site.name} »</strong>
                <p className={styles.banniereTexte}>
                  {projetCree.projet.deployment_status === "ready"
                    ? "Vercel confirme que le déploiement est prêt."
                    : projetCree.projet.deployment_status === "error"
                      ? "Le projet existe, mais Vercel signale une erreur de déploiement."
                      : projetCree.projet.deployment_status === "queued"
                        ? "Le premier déploiement est en attente de confirmation du webhook Vercel. Le site n’est pas encore annoncé comme prêt."
                        : "Le projet existe, mais aucun statut final de déploiement n’a été confirmé."}
                </p>
              </div>
            </div>
            <div className={styles.banniereLiens}>
              <span>
                Dépôt GitHub : <code>{projetCree.projet.github_repository}</code>
              </span>
              <span>Adresse Vercel : <code>{projetCree.projet.website_url}</code></span>
              <span>Projet Vercel : <code>{projetCree.projet.vercel_project}</code></span>
            </div>
            <div className={styles.banniereActions}>
              <button className={styles.boutonSecondaire} type="button" onClick={() => setProjetCree(null)}>
                Fermer le résultat
              </button>
            </div>
          </div>
        )}

        {correctionResultat && (
          <div className={styles.banniere} role="status">
            <div className={styles.banniereEntete}>
              <span className={`${styles.banniereIcone} ${styles.banniereIconeVert}`}>
                <Icone nom="check" taille={17} />
              </span>
              <div>
                <strong className={styles.banniereTitre}>
                  Correction appliquée pour « {correctionResultat.site.name} »
                </strong>
                <p className={styles.banniereTexte}>{correctionResultat.message}</p>
                {correctionResultat.detail ? (
                  <p className={styles.banniereTexte}>{correctionResultat.detail}</p>
                ) : null}
              </div>
            </div>
            {correctionResultat.lien && (
              <div className={styles.banniereLiens}>
                <span>
                  Lien rendu par la plateforme :{" "}
                  <a href={correctionResultat.lien} target="_blank" rel="noreferrer noopener">
                    {correctionResultat.lien}
                  </a>
                </span>
              </div>
            )}
            <div className={styles.banniereActions}>
              <button
                className={styles.boutonSecondaire}
                type="button"
                onClick={() => setCorrectionResultat(null)}>
                Fermer le résultat
              </button>
            </div>
          </div>
        )}

        {correctionErreur && (
          <div className="notice error" role="alert">
            <p>{correctionErreur}</p>
            <button className={styles.boutonSecondaire} type="button" onClick={() => setCorrectionErreur(null)}>
              Fermer
            </button>
          </div>
        )}

        {provisionnerMonte && (
          <ProvisionnerSite
            ouvert={provisionnerOuvert}
            onFermer={() => setProvisionnerOuvert(false)}
            onProvisioned={() => onFiltres({ page: 1 })}
            confirmer={confirmer}
          />
        )}

        <FicheClient client={ficheClientResponsable} onClose={() => setFicheClientResponsable(null)} />

        {ficheSiteMonte && (
          <FicheSite
            key={ficheSiteActive?.id ?? "aucune-fiche"}
            site={ficheSiteActive}
            sectionInitiale={sectionFicheDemandee}
            onLiaisonMiseAJour={rafraichirApresLiaison}
            onClose={fermerFiche}
            onNavigate={onNavigate}
            role={role}
            confirmer={confirmer}
            onRenouvelerCles={renouvelerDepuisFiche}
            onEditerExpirationDomaine={ouvrirEditionExpirationDepuisFiche}
            onChangerArchive={onChangerArchive}
            onSupprimerSite={onSupprimerSite}
            onSupprimerEspace={onSupprimerEspace}
          />
        )}

        {/* Dialogue d'edition : portail React sous le step-up (jamais en top layer). */}
        {edition && typeof document !== "undefined" && createPortal(
          <div className={styles.editionSiteOverlay}>
            <div
              ref={editeurBoiteRef}
              className={styles.editionSite}
              role="dialog"
              aria-modal="true"
              aria-labelledby="edition-site-titre"
              tabIndex={-1}>
              <form className={styles.dialogueForm} onSubmit={(evenement) => void enregistrerEdition(evenement)}>
              <div className={styles.dialogueEntete}>
                <span className={styles.dialogueIcone}>
                  {edition.champ === "nom" ? (
                    <Icone nom="stylo" taille={17} />
                  ) : edition.champ === "adresse" || edition.champ === "depot" ? (
                    <Icone nom="lien" taille={17} />
                  ) : edition.champ === "projet" ? (
                    <Icone nom="eclair" taille={17} />
                  ) : (
                    <Icone nom="calendrier" taille={17} />
                  )}
                </span>
                <div>
                  <h3 id="edition-site-titre" className={styles.dialogueTitre}>
                    {edition.champ === "nom"
                      ? "Renommer le site"
                      : edition.champ === "depot"
                        ? "Lier un dépôt GitHub"
                        : edition.champ === "projet"
                          ? "Lier un projet Vercel existant"
                          : edition.champ === "adresse"
                            ? edition.viaLiaison
                              ? "Corriger l’adresse publique"
                              : "Modifier l’adresse publique"
                            : "Suivre l’expiration du domaine"}
                  </h3>
                  <p className={styles.dialogueSousTitre}>
                    {edition.site.name} · {edition.site.tenant?.name ?? "Espace client inconnu"}
                  </p>
                </div>
              </div>

              <div className={styles.dialogueCorps}>
                <label className={styles.champLabel} htmlFor="edition-site-valeur">
                  {edition.champ === "nom"
                    ? "Nom affiché"
                    : edition.champ === "depot"
                      ? "Dépôt GitHub"
                      : edition.champ === "projet"
                        ? "Identifiant du projet Vercel"
                        : edition.champ === "adresse"
                          ? "Adresse publique"
                          : "Date d’expiration"}
                </label>
                <input
                  autoFocus
                  id="edition-site-valeur"
                  className={styles.champInput}
                  type={
                    edition.champ === "nom" || edition.champ === "depot" || edition.champ === "projet"
                      ? "text"
                      : edition.champ === "adresse"
                        ? "url"
                        : "date"
                  }
                  required={
                    edition.champ === "nom" ||
                    edition.champ === "depot" ||
                    edition.champ === "projet" ||
                    (edition.champ === "adresse" && edition.viaLiaison === true)
                  }
                  placeholder={
                    edition.champ === "depot"
                      ? "proprietaire/depot"
                      : edition.champ === "projet"
                        ? "prj_…"
                        : edition.champ === "adresse" && edition.viaLiaison
                          ? "https://www.client.com"
                          : undefined
                  }
                  spellCheck={false}
                  value={edition.valeur}
                  onChange={(evenement) => {
                    setEdition({ ...edition, valeur: evenement.target.value });
                    setErreurEdition(null);
                  }}
                  disabled={sauvegardeEdition}
                />
                {(edition.champ === "depot" ||
                  edition.champ === "projet" ||
                  (edition.champ === "adresse" && edition.viaLiaison)) && (
                  <span className={styles.dateMeta}>
                    {edition.champ === "adresse"
                      ? "URL HTTPS réelle, sans .invalid — vérifiée par la plateforme à l’enregistrement."
                      : edition.champ === "depot"
                        ? "Format propriétaire/dépôt — vérifié sur GitHub à l’enregistrement."
                        : "Identifiant prj_… d’un projet existant — vérifié auprès de Vercel à l’enregistrement."}
                  </span>
                )}
                {erreurEdition && <p className={styles.erreurEdition}>{erreurEdition}</p>}
              </div>

              <div className={styles.dialoguePied}>
                <button
                  className={styles.boutonSecondaire}
                  type="button"
                  onClick={fermerEdition}
                  disabled={sauvegardeEdition}>
                  Annuler
                </button>
                <button className={styles.boutonPrimaire} type="submit" disabled={sauvegardeEdition}>
                  {sauvegardeEdition ? "Enregistrement…" : "Enregistrer"}
                </button>
              </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
      </div>
    </SuiviDossiers>
  );
}
