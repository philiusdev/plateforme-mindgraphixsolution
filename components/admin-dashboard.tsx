"use client";

import { Bouton, FilAriane } from "@/components/ui";
import { ChargementConsole, Confirmation, EtatVide, useToast } from "@/components/ui";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import styles from "./admin-dashboard.module.css";
import { AccueilConsole } from "./admin/accueil";
import { AdminRecherche, type ResultatRecherche } from "./admin-recherche";
import { AideRaccourcis } from "./admin/aide-raccourcis";
import { GestionnaireVues } from "./admin/vues";
import { PaletteCommandes } from "./admin/palette-commandes";
import { lireEtatVueSites, ecrireEtatVueSites } from "./admin/etat-vue";
import type { CibleAlerte } from "./admin/cible-alerte";
import { BarreSanteGlobale } from "./admin/barre-sante-globale";
import { CentreNotifications } from "./admin/centre-notifications";
import { MenuCompte } from "./admin/menu-compte";
import { MenuOptions } from "./admin/menu-options";
import { BandeauExpiration } from "./admin/bandeau-expiration";
import {
  ecrireAutoRelecture,
  ecrireIntervalleAuto,
  INTERVALLE_AUTO_S,
  INTERVALLES_AUTO_DISPONIBLES,
  type IntervalleAuto,
  lireAutoRelecture,
  lireIntervalleAuto,
  useActualisationAutomatique,
} from "./admin/actualisation";
import { emettreSon, ecrireSonActif, lireSonActif } from "./admin/son-alertes";
import { construireRapportSante, telechargerRapportSante } from "./admin/rapport-sante";
import {
  CHAMP_RECHERCHE_GLOBALE,
  dialogueModalOuvert,
  estTouchePalette,
  estTouchePleinEcran,
  estToucheSante,
  estToucheSon,
  saisieEnCours,
  useRaccourciActualiser,
  useRaccourciAide,
  useRaccourcisOnglets,
  useRaccourciRecherche,
} from "./admin/clavier";
import {
  FAMILLES_NAVIGATION,
  FILTRES_DEMANDES_DEFAUT,
  FILTRES_ESPACES_DEFAUT,
  FILTRES_SITES_DEFAUT,
  KINDS_CREATION_UNIQUE,
  lireCompteurAttenteReponse,
  ongletDepuisFragment,
  ongletsPrimaires,
  PAGE_VIDE,
  SECTIONS_PAR_KIND,
  SECTIONS_PAR_ONGLET,
  TOUTES_SECTIONS,
  type Dashboard,
  type EtatFacturation,
  type FiltresDevis,
  type FiltresTickets,
  type Section,
  type Site,
  type Tab,
} from "./admin/contrat";
import { bornerPage, demanderSections } from "./admin/donnees";
import { raisonDepuisErreur } from "./admin/raison-erreur";
import {
  patcherFiltres,
  useConfirmation,
  type OptionsSuppressionSite,
} from "./admin/etats";
import { lienOnglet } from "./admin/liens";
import { CODE_PHRASE_SECURITE_INCORRECTE } from "@/lib/admin-step-up-partage";
import { comportementDefilement } from "./admin/motion";
import { useEnLigne } from "./admin/reseau";
import { compteursOnglets, NavigationOnglets, PanneauOnglet, ongletsVisibles } from "./admin/navigation-onglets";
import {
  demanderCreationCodeSecurite,
  demanderModificationPhraseSecurite,
  DialoguePhraseSecurite,
  encoderPhraseSecurite,
  estAnnulationStepUp,
  fetchAvecReauthentification,
  lienSiSessionExpiree,
  MESSAGE_SESSION_EXPIREE,
} from "./admin/reauthentification";
import { TITRE_CONSOLE, titreConsole } from "./admin/titre";

import type { SelectionDemandesRecherche } from "./admin/panneau-demandes";
import type { FactureEpingleeRecherche } from "./admin/panneau-facturation";
import type { BrouillonAnnonce } from "./admin/panneau-annonces";
import type { IdentifiantsRenouveles, ProjetCree } from "./admin/tableau-sites";

/**
 * Chargement a la demande des panneaux d'onglets.
 *
 * La console chargeait le code de ses douze onglets des l'ouverture — le
 * module des preuves, le contenu vitrine, les formulaires de facturation, le
 * module developpement — alors qu'un administrateur en ouvre rarement plus de
 * deux. Chaque panneau n'est desormais telecharge qu'au premier affichage de
 * son onglet ; le premier rendu ne paye que l'accueil et la coquille. Les
 * panneaux restent des composants client de bout en bout : `ssr: false` est
 * le meme choix que pour l'editeur CodeMirror. Le repli est volontairement
 * discret : un spinner, pas un ecran de chargement.
 */
const chargementPanneau = () => <ChargementConsole variante="panneau" titre="Ouverture de l’onglet…" />;
const PanneauResumeExecutif = dynamic(
  () => import("./admin/panneau-resume-executif").then((module) => module.PanneauResumeExecutif),
  { ssr: false, loading: chargementPanneau },
);
const PanneauAssistantProprietaire = dynamic(
  () => import("./admin/panneau-assistant-proprietaire").then((module) => module.PanneauAssistantProprietaire),
  { ssr: false, loading: chargementPanneau },
);
const PanneauSites = dynamic(
  () => import("./admin/tableau-sites").then((module) => module.PanneauSites),
  { ssr: false, loading: chargementPanneau },
);
const PanneauRealisations = dynamic(
  () => import("./admin/panneau-realisations").then((module) => module.PanneauRealisations),
  { ssr: false, loading: chargementPanneau },
);
const PanneauClients = dynamic(
  () => import("./admin/panneau-clients").then((module) => module.PanneauClients),
  { ssr: false, loading: chargementPanneau },
);
const PanneauDeveloppement = dynamic(
  () => import("./admin/panneau-developpement").then((module) => module.PanneauDeveloppement),
  { ssr: false, loading: chargementPanneau },
);
const PanneauCommerce = dynamic(
  () => import("./admin/panneau-commerce").then((module) => module.PanneauCommerce),
  { ssr: false, loading: chargementPanneau },
);
const PanneauDemandes = dynamic(
  () => import("./admin/panneau-demandes").then((module) => module.PanneauDemandes),
  { ssr: false, loading: chargementPanneau },
);
const PanneauFacturation = dynamic(
  () => import("./admin/panneau-facturation").then((module) => module.PanneauFacturation),
  { ssr: false, loading: chargementPanneau },
);
const PanneauAdmins = dynamic(
  () => import("./admin/registre-admins").then((module) => module.PanneauAdmins),
  { ssr: false, loading: chargementPanneau },
);
const PanneauPropositions = dynamic(
  () => import("./admin/panneau-propositions").then((module) => module.PanneauPropositions),
  { ssr: false, loading: chargementPanneau },
);
const PanneauAnnonces = dynamic(
  () => import("./admin/panneau-annonces").then((module) => module.PanneauAnnonces),
  { ssr: false, loading: chargementPanneau },
);
const OngletsPlateforme = dynamic(
  () => import("./admin/onglets-plateforme").then((module) => module.OngletsPlateforme),
  { ssr: false, loading: chargementPanneau },
);
const AdminAgencyPanel = dynamic(
  () => import("./admin-agency").then((module) => module.AdminAgencyPanel),
  { ssr: false, loading: chargementPanneau },
);
const AdminVitrine = dynamic(
  () => import("./admin-vitrine").then((module) => module.AdminVitrine),
  { ssr: false, loading: chargementPanneau },
);
const AdminJournal = dynamic(
  () => import("./admin-journal").then((module) => module.AdminJournal),
  { ssr: false, loading: chargementPanneau },
);
const AdminActiviteClients = dynamic(
  () => import("./admin-activite-clients").then((module) => module.AdminActiviteClients),
  { ssr: false, loading: chargementPanneau },
);
const AdminSecurite = dynamic(
  () => import("./admin-securite").then((module) => module.AdminSecurite),
  { ssr: false, loading: chargementPanneau },
);
// Le guide n'est rendu que dans son onglet (`onglet === "guide"` plus bas) :
// meme traitement que les panneaux ci-dessus, il ne doit pas arriver avec
// la coquille et l'accueil.
const GuideCentreControle = dynamic(
  () => import("./admin/guide-centre-controle").then((module) => module.GuideCentreControle),
  { ssr: false, loading: chargementPanneau },
);

// Ces re-exports gardent l'import unique pour les rares appelants qui cherchaient
// ces types ici. `AgencySettings` a disparu : l'identite de l'agence n'est plus
// lue que par `/api/admin/agency/config`, qui en est aussi le seul ecrivain.
export type { AgencyOffer, AgencyOfferDraft } from "./admin-agency";

/** Le canal de l'inbox « Messages » montre a l'ouverture de l'onglet. */
type VueSupport = "demandes" | "tickets" | "agence";

function sectionsOnglet(onglet: Tab, role: Dashboard["admin_role"]): Section[] {
  // Un role sans `support.view` (comptable, arrive par `agency.view`) ne lit
  // ni les devis vitrine ni les tickets : son inbox ne porte que le canal
  // agence, qui lit sa propre route. Demander ces sections serait une
  // lecture interdite pour un canal qu'il ne verra jamais.
  if (onglet === "support" && !roleAutorisePermission(role, "support.view")) {
    return [];
  }
  const sections = [...SECTIONS_PAR_ONGLET[onglet]];
  if (onglet === "home" && roleAutorisePermission(role, "billing.view")) {
    sections.push("billing");
  }
  return sections;
}

function sectionsNonLues(
  onglet: Tab,
  role: Dashboard["admin_role"],
  lues: ReadonlySet<Section>,
): Section[] {
  return sectionsOnglet(onglet, role).filter((section) => !lues.has(section));
}

/**
 * Onglets dont le panneau lit sa propre route plutot que les sections de
 * `/api/admin` relues par `lire` (Clients, Vitrine, Journal, Activite,
 * Propositions, Registre). Pour eux, relire les sections ne change rien a
 * l'ecran : seul le compteur de relecture passe au panneau le force a relire
 * sa route, comme `relectureSecurite` le fait pour la Securite.
 */
const ONGLETS_ROUTE_PROPRE: Tab[] = [
  "clients",
  "vitrine",
  "journal",
  "client_activity",
  "propositions",
  "registre",
  "realisations",
];

/**
 * Le centre de controle.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER N'EST PLUS QU'UN ASSEMBLAGE
 * ---------------------------------------------------------------------------
 * Il faisait 1 475 lignes, dont sept colonnes de sept onglets, deux listes
 * paginees, sept confirmations, quatre bandeaux de mesures et les regles de tri
 * et de raccourcis. Ce qui restait ici apres le decoupage tient en une liste :
 *
 *   - l'etat des listes paginees, partage par les onglets ;
 *   - le choix de l'onglet, et le moment ou ses sections sont lues ;
 *   - les mutations, avec la liste des sections a relire apres chacune ;
 *   - la session : expiration et deconnexion.
 *
 * Tout le reste a une regle de nommage unique, un etat unique ou un contrat
 * serveur : `contrat.ts` pour les types et les bornes, `affichage.tsx` pour la
 * maniere de nommer une valeur, `donnees.ts` pour l'URL et l'annulation,
 * `etats.ts` pour la file de messages et les confirmations, `clavier.ts` pour le
 * raccourci, et un module par panneau.
 *
 * ---------------------------------------------------------------------------
 * CE QUI EST DELIBEREMENT ABSENT
 * ---------------------------------------------------------------------------
 * Les devis et tickets disposent chacun d'une pagination serveur independante.
 * La recherche locale ne filtre que les lignes de la page courante.
 */

const LIBELLE_ETAT_SUPPRESSION: Record<string, string> = {
  en_attente: "en attente",
  en_cours: "en cours",
  termine: "terminée",
  ignore: "ignorée",
  echec: "échec",
};

/** Codes d'etat de l'etape en FR, sans changer les libelles serveur. */
function libelleEtatSuppression(statut: string | null | undefined): string {
  return (statut && LIBELLE_ETAT_SUPPRESSION[statut]) ?? statut ?? "";
}

export function AdminDashboard({
  debutSessionMs = null,
}: { debutSessionMs?: number | null } = {}) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [charge, setCharge] = useState(true);
  const [expiree, setExpiree] = useState(false);
  // Horodatage de la derniere lecture ou ecriture autorisee reussie : le
  // bandeau d'expiration estime l'echeance a partir de cette activite reelle.
  const [derniereActiviteMs, setDerniereActiviteMs] = useState<number | null>(null);
  const [erreurInitiale, setErreurInitiale] = useState<string | null>(null);
  const [erreurAnnonces, setErreurAnnonces] = useState<string | null>(null);
  const [relectureSecurite, setRelectureSecurite] = useState(0);
  // Meme compteur, pour les panneaux a route propre (`ONGLETS_ROUTE_PROPRE`) :
  // « Actualiser » l'incremente et chaque panneau relit sa propre route.
  const [relecturePanneau, setRelecturePanneau] = useState(0);
  const [securiteEnCours, setSecuriteEnCours] = useState(false);
  // L'onglet vient de l'adresse des le premier rendu client. Le rendu serveur
  // ne montre que l'ecran de chargement, donc les deux marquages coincident
  // malgre des valeurs differentes — l'hydratation ne voit aucune difference.
  const [tab, setTab] = useState<Tab>(() =>
    typeof window === "undefined" ? "home" : ongletDepuisFragment(window.location.hash) ?? "home",
  );
  const [rafraichit, setRafraichit] = useState(false);
  const [busy, setBusy] = useState(false);

  /**
   * La bascule d'actualisation automatique.
   *
   * Eteinte par defaut : la relecture tourne des sondes de joignabilite sur la
   * page de sites affichee, et une console laissee ouverte toute la journee
   * sans etre regardee ne doit pas les payer. L'operateur l'allume quand il
   * attend du nouveau, et l'entete lui montre alors ce qu'il attend exactement.
   */
  const [autoActif, setAutoActif] = useState(() =>
    typeof window === "undefined" ? false : lireAutoRelecture(),
  );
  const [intervalleAuto, setIntervalleAuto] = useState<IntervalleAuto>(() =>
    typeof window === "undefined" ? INTERVALLE_AUTO_S : lireIntervalleAuto(),
  );
  const [sonActif, setSonActif] = useState(() =>
    typeof window === "undefined" ? false : lireSonActif(),
  );
  const [latenceMs, setLatenceMs] = useState<number | null>(null);
  const [pleinEcran, setPleinEcran] = useState(false);
  useEffect(() => {
    ecrireAutoRelecture(autoActif);
  }, [autoActif]);

  /**
   * L'aide des raccourcis, ouverte par « ? » ou par le bouton de l'entete.
   *
   * Elle vit hors de tout panneau : un raccourci ne change pas d'onglet, donc
   * l'aide doit rester lisible par-dessus celui qui est ouvert.
   */
  const [aideOuverte, setAideOuverte] = useState(false);
  const [paletteOuverte, setPaletteOuverte] = useState(false);
  const [retourHautVisible, setRetourHautVisible] = useState(false);
  const [progressionDefilement, setProgressionDefilement] = useState(0);
  const [enteteOmbre, setEnteteOmbre] = useState(false);
  const [navigationRepliee, setNavigationRepliee] = useState(false);

  /**
   * La feuille des sections, sur tablette et mobile.
   *
   * La barre basse ne montre que deux ou trois des quinze onglets : un onglet
   * hors champ n'existait pas pour qui ne pensait pas a faire defiler la barre,
   * et les groupes de la colonne de bureau y disparaissaient. Le bouton deplie
   * la meme liste ARIA, groupee comme sur ordinateur, ou le bouton et le voile
   * sont masques.
   */
  const [feuilleSections, setFeuilleSections] = useState(false);
  const boutonSectionsRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!feuilleSections) return;
    const fenetreMobile = window.matchMedia("(max-width: 900px)");
    const navigation = boutonSectionsRef.current?.closest("aside");
    if (!navigation) return;

    const elementsFocusables = () => Array.from(
      navigation.querySelectorAll<HTMLElement>(
        'button:not(:disabled):not([tabindex="-1"]), a[href]:not([tabindex="-1"]), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);

    navigation.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();

    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        evenement.preventDefault();
        evenement.stopPropagation();
        setFeuilleSections(false);
        boutonSectionsRef.current?.focus();
        return;
      }
      if (evenement.key !== "Tab") return;

      const elements = elementsFocusables();
      const premier = elements[0];
      const dernier = elements.at(-1);
      if (!premier || !dernier) return;
      if (evenement.shiftKey && (document.activeElement === premier || !navigation?.contains(document.activeElement))) {
        evenement.preventDefault();
        dernier.focus();
      } else if (!evenement.shiftKey && (document.activeElement === dernier || !navigation?.contains(document.activeElement))) {
        evenement.preventDefault();
        premier.focus();
      }
    }
    function surChangementFenetre(evenement: MediaQueryListEvent) {
      if (!evenement.matches) setFeuilleSections(false);
    }

    window.addEventListener("keydown", surTouche);
    fenetreMobile.addEventListener("change", surChangementFenetre);
    return () => {
      window.removeEventListener("keydown", surTouche);
      fenetreMobile.removeEventListener("change", surChangementFenetre);
    };
  }, [feuilleSections]);

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    if (typeof window === "undefined") return "dark";
    try {
      const sauve = window.localStorage.getItem("mgs:theme");
      if (sauve === "light" || sauve === "dark") return sauve;
    } catch {
      // ignore
      /* volontaire : best-effort */
      console.debug("[admin-dashboard] Préférence de thème illisible ; thème par défaut appliqué.");
    }
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  });
  const [densite, setDensite] = useState<"confort" | "compact">(() => {
    if (typeof window === "undefined") return "confort";
    try {
      const sauve = window.localStorage.getItem("mgs:densite");
      if (sauve === "confort" || sauve === "compact") return sauve;
    } catch {
      // ignore
      /* volontaire : best-effort */
      console.debug("[admin-dashboard] Préférence de densité illisible ; densité par défaut appliquée.");
    }
    return "confort";
  });

  /**
   * Le nombre d'alertes non lues, tenu par la cloche.
   *
   * La console ne relit pas la route des notifications : elle recoit le compte
   * que la cloche vient de lire, et s'en sert pour le titre du navigateur. Un
   * second sondage depuis ce composant doublerait les requetes et pourrait
   * afficher deux nombres differents dans le meme ecran.
   */
  const [notificationsNonLues, setNotificationsNonLues] = useState(0);

  /** Le poste est-il connecte ? Une relecture hors ligne ne peut pas aboutir. */
  const enLigne = useEnLigne();

  /**
   * Les deux listes paginees, et leur etat de tri.
   *
   * Le tri vit dans le meme objet que la pagination et la recherche, donc il
   * change de page comme eux et survit au changement d'onglet : une liste triee
   * par « Dernier appel » qui se remettrait par ordre de nom au passage sur un
   * autre onglet serait un bug d'etat, pas un detail d'affichage.
   */
  const [filtresSites, setFiltresSites] = useState(() =>
    typeof window === "undefined"
      ? FILTRES_SITES_DEFAUT
      : { ...FILTRES_SITES_DEFAUT, page: 1, ...lireEtatVueSites() },
  );
  const [filtresEspaces, setFiltresEspaces] = useState(FILTRES_ESPACES_DEFAUT);
  const [siteRechercheId, setSiteRechercheId] = useState<string | null>(null);
  const [espaceRechercheId, setEspaceRechercheId] = useState<string | null>(null);
  const [selectionDemandeRecherche, setSelectionDemandeRecherche] = useState<SelectionDemandesRecherche | null>(null);
  // Recherche globale : demande d'agence visee par id, et terme a appliquer
  // a la vue d'activite des clients.
  const [demandeAgenceRechercheId, setDemandeAgenceRechercheId] = useState<string | null>(null);
  // Clic accueil « clients en attente de votre reponse » : incremente a chaque
  // clic, la file agence rouvre filtree meme si le filtre venait d'etre retire.
  const [demandeAgenceAttenteNonce, setDemandeAgenceAttenteNonce] = useState(0);
  // Devis cree depuis le canal « Demandes agence » de Messages : « Devis et prestations »
  // l'ouvre dans son tiroir devis, ou son envoi et sa decision vivent deja.
  const [devisAgenceAOuvrir, setDevisAgenceAOuvrir] = useState<string | null>(null);
  // Section de fiche visee par une alerte (deploiement en echec : `development`).
  const [sectionSiteRecherche, setSectionSiteRecherche] = useState<"development" | null>(null);
  // Client vise depuis une alerte : le panneau clients ouvre sa fiche par user_id.
  const [clientCible, setClientCible] = useState<{ userId: string; libelle?: string } | null>(null);
  const [termeActiviteRecherche, setTermeActiviteRecherche] = useState("");
  // Recherche globale : facture visee par id et par numero. Le panneau de
  // facturation la signale dans les impayees affichees, ou dit qu'elle peut
  // etre payee et donc absente de cette liste.
  const [factureRechercheEpinglee, setFactureRechercheEpinglee] = useState<FactureEpingleeRecherche | null>(null);
  const controleurRecherche = useRef<AbortController | null>(null);
  /**
   * Les filtres des deux files, dans un seul objet par file.
   *
   * Ils decrivent la meme paire de listes que les onglets affichent, donc ils
   * vivent ensemble : changer un filtre d'une file sans toucher a l'autre
   * passe toujours par `patcherDemandes`, jamais par une mutation directe.
   */
  const [filtresDemandes, setFiltresDemandes] = useState(FILTRES_DEMANDES_DEFAUT);
  const filtresActuels = useRef({
    sites: filtresSites,
    espaces: filtresEspaces,
    leads: FILTRES_DEMANDES_DEFAUT.leads,
    tickets: FILTRES_DEMANDES_DEFAUT.tickets,
  });
  const [vueSupport, setVueSupport] = useState<VueSupport>("agence");

  /**
   * L'onglet dont la premiere lecture a echoue.
   *
   * Sans lui, un refus du serveur a l'ouverture d'un onglet laissait le
   * chargement « Ouverture de la section » tourner sans fin : l'effet ne relit
   * qu'au changement d'onglet ou de sections lues, et un echec ne change ni
   * l'un ni l'autre. Le message d'erreur, seul indice, disparaissait avec son
   * toast. L'onglet en echec affiche maintenant la raison et un bouton.
   */
  const [echecOnglet, setEchecOnglet] = useState<Tab | null>(null);

  /**
   * Sections deja lues, pour ne pas les redemander a chaque aller-retour.
   *
   * Le premier appel ne lit que les mesures et le rôle. Les sections du premier
   * onglet sont ensuite demandées avec ce rôle connu, sans requête initiale
   * refusée aux rôles qui n'ont pas accès aux sites.
   */
  const [lues, setLues] = useState<Set<Section>>(new Set());

  /*
   * Les mesures du bandeau, ou rien.
   *
   * Elles font partie de l'entete et ne dependent d'aucun onglet : elles sont
   * lues avec la page d'arrivee, puis reprises par chaque relecture. `null` n'est
   * donc pas une panne, c'est l'etat d'avant la reponse — et le bandeau affiche
   * des « — » plutot que de disparaitre, pour que l'entete ne fasse pas sauter
   * d'une rangee tout ce qui se trouve dessous.
   */
  const mesures = dashboard?.metrics ?? null;

  const { toast } = useToast();
  const ajouter = useCallback(
    (ton: "neutre" | "vert" | "orange" | "rouge" | "bleu", texte: string) =>
      toast(texte, ton, lienSiSessionExpiree(texte)),
    [toast],
  );
  const { demande, enCours, demander, fermer, confirmer } = useConfirmation();

  /**
   * Numero de sequence des relectures.
   *
   * Deux pages demandees coup sur coup peuvent revenir dans l'ordre inverse.
   * Sans ce garde, la reponse la plus lente ecraserait la plus recente, et
   * l'administrateur verrait la page 1 alors qu'il a demande la page 3.
   *
   * Il accompagne `AbortController` sans le remplacer : une reponse deja
   * livree par le navigateur n'est plus annulable, et seul ce numero dit si elle
   * est encore celle qu'on attendait.
   */
  const sequence = useRef(0);
  const annulation = useRef<AbortController | null>(null);

  /**
   * La lecture courante, exposee a l'effet de changement d'onglet.
   *
   * L'effet ne doit se redeclencher que sur un changement d'onglet, mais il a
   * besoin de la fonction la plus recente : la garder dans une reference evite
   * de la mettre en dependance, ce qui ferait relire les sections d'un onglet a
   * chaque frappe dans un filtre. Elle est posee dans un effet, declare AVANT
   * celui qui s'en sert : les effets de rendu dans l'ordre de declaration.
   */
  const lireRef = useRef<((sections?: Section[]) => Promise<boolean>) | null>(null);

  /**
   * L'onglet « Facturation » disparait quand la section a repondu que les tables
   * de facturation n'existent pas dans cette base.
   *
   * Tant que la section n'est pas lue, l'onglet reste visible : le cacher
   * pendant la lecture ferait disparaitre puis revenir un onglet sous le curseur,
   * et l'operateur enverrait un message sur un panneau qu'il n'a jamais ouvert.
   */
  const etatFacturation: EtatFacturation =
    !dashboard
      ? "configuree"
      : !lues.has("billing")
        ? "inconnue"
        : dashboard.billing === null
          ? "absente"
          : "configuree";

  /**
   * L'onglet reellement affiche.
   *
   * L'onglet choisi peut etre celui de la facturation quand la section finit par
   * dire que les tables n'existent pas : on afficherait alors un panneau vide
   * sous une navigation qui ne montre aucun onglet actif. La correction est
   * DERIVEE et non ecrite dans un etat — corriger l'onglet dans un effet
   * provoquerait un second rendu, et le contenu clignoterait entre les deux.
   *
   * La meme regle couvre le registre : un compte sans le niveau requis ne voit
   * pas l'onglet, donc ne peut pas y rester. `tab` reste intact dans les deux
   * cas : si la facturation redevient lisible ou si le role change, l'onglet
   * choisi revient la ou l'operateur l'avait mis.
   */
  const role: Dashboard["admin_role"] = dashboard?.admin_role ?? "read_only";
  const peutRechercherGlobalement = roleAutorisePermission(role, "global_search.view");
  // Memoisee : le raccourci d'onglet et la navigation tabulent une liste
  // stable, pas une liste recreee a chaque frappe dans un filtre.
  const visibles = useMemo(() => ongletsVisibles(etatFacturation, role), [etatFacturation, role]);
  const onglet = visibles.some((item) => item.id === tab) ? tab : visibles[0]?.id ?? "home";
  const libelleOnglet = visibles.find((item) => item.id === onglet)?.label ?? "Centre de contrôle";
  // Fil d'Ariane leger : quand un sous-onglet est ouvert, la famille le nomme
  // (« Argent / Devis et prestations ») ; sur l'entree par defaut, le centre de controle
  // reste le premier niveau. Aucun appel nouveau : les familles viennent du
  // contrat de navigation deja lu par la barre laterale.
  const familleCourante = FAMILLES_NAVIGATION.find((famille) => famille.membres.includes(onglet));
  const filAriane =
    familleCourante && familleCourante.defaut !== onglet
      ? [{ libelle: familleCourante.label }, { libelle: libelleOnglet }]
      : [{ libelle: "Centre de contrôle" }, { libelle: libelleOnglet }];

  /**
   * Le titre du navigateur suit l'onglet et les alertes non lues.
   *
   * Il est restaure au demontage : sans cela, la page de connexion garderait
   * « Sites · 2 notifications » comme titre, alors qu'aucune console n'est
   * ouverte. Le nettoyage s'execute aussi a chaque changement de dependance,
   * mais l'effet suivant repose aussitot le bon titre.
   */
  useEffect(() => {
    document.title = titreConsole(libelleOnglet, notificationsNonLues);
    return () => {
      document.title = TITRE_CONSOLE;
    };
  }, [libelleOnglet, notificationsNonLues]);

  /**
   * Un resultat de recherche globale est un onglet a ouvrir.
   *
   * Le composant de recherche ne connait pas la console et ne change donc aucun
   * onglet : il rend le resultat, la console decide. Le focus suit le changement,
   * sans quoi un resultat choisi au clavier deposerait la personne sur un panneau
   * qu'elle voit mais dans lequel elle n'est pas — elle devrait alors tabuler
   * depuis le bandeau pour retrouver sa place.
   */
  const naviguerVersOnglet = useCallback((cible: Tab, vue: VueSupport = "agence") => {
    const fragment = `#${cible}`;
    if (window.location.hash !== fragment) {
      window.history.pushState(null, "", fragment);
    }
    setVueSupport(vue);
    setTab(cible);
    requestAnimationFrame(() => {
      // Comportement "Vercel / GitHub" : un clic dans la navigation en haut
      // garde le contenu en haut de l'écran. On remonte la page avant de
      // donner le focus au panneau, sans que ce focus ne fasse défiler
      // (preventScroll), sinon la page saute jusqu'au panneau cible.
      window.scrollTo({ top: 0, behavior: "instant" });
      document
        .getElementById(`panneau-${cible}`)
        ?.focus({ preventScroll: true });
    });
  }, []);

  /**
   * Ouvre un onglet puis defile vers une section ancree de cet onglet.
   *
   * La palette et la pastille de sante visent des vues qui vivent dans un
   * onglet existant (diagnostic sur la vue d'ensemble, sessions dans la
   * securite, taches et systeme dans le developpement) : ouvrir l'onglet ne
   * suffit pas, l'operateur doit atterrir sur la section visee. Le defilement
   * attend le rendu du panneau, sans voler le focus que `naviguerVersOnglet`
   * vient de poser.
   */
  const allerSection = useCallback((cible: Tab, ancre: string) => {
    naviguerVersOnglet(cible);
    window.setTimeout(() => {
      document.getElementById(ancre)?.scrollIntoView({ behavior: comportementDefilement(), block: "start" });
    }, 450);
  }, [naviguerVersOnglet]);

  /** Le diagnostic de sante vit sur la vue d'ensemble (voir `accueil.tsx`). */
  const ouvrirSante = useCallback(() => allerSection("home", "titre-sante"), [allerSection]);

  /**
   * Ouvre le dossier vise par une recherche ou une alerte : l'onglet support
   * sur la bonne file, filtree sur l'enregistrement unique, puis le dossier
   * lui-meme quand il est relu.
   */
  function ouvrirDossier(famille: "devis" | "tickets", id: string) {
    controleurRecherche.current?.abort();
    const controleur = new AbortController();
    controleurRecherche.current = controleur;
    setVueSupport(famille === "tickets" ? "tickets" : "demandes");
    patcherDemandes(famille === "devis" ? "leads" : "tickets", { archive: "tous", q: "" });
    naviguerVersOnglet("support", famille === "tickets" ? "tickets" : "demandes");
    void demanderSections(
      filtresActuels.current,
      [famille === "devis" ? "leads" : "tickets"],
      controleur.signal,
      { famille, id },
    ).then((reponse) => {
      if (controleur.signal.aborted) return;
      if (!reponse.ok) {
        if (reponse.sessionExpiree) {
          setExpiree(true);
          setDashboard(null);
          return;
        }
        throw new Error(reponse.message);
      }
      if (famille === "devis") {
        const ligne = reponse.corps.leads?.lignes.find((item) => item.id === id);
        if (!ligne) throw new Error("Cette demande n’est plus disponible.");
        setSelectionDemandeRecherche({ famille: "devis", ligne });
      } else {
        const ligne = reponse.corps.tickets?.lignes.find((item) => item.id === id);
        if (!ligne) throw new Error("Ce ticket n’est plus disponible.");
        setSelectionDemandeRecherche({ famille: "tickets", ligne });
      }
    }).catch((erreur: unknown) => {
      if (!controleur.signal.aborted) {
        ajouter("rouge", raisonDepuisErreur(erreur, "Le résultat sélectionné n’a pas pu être ouvert."));
      }
    });
  }

  /**
   * Un lien direct d'alerte ouvre l'element qu'il designe : la fiche du site
   * pour un site (la liste est filtree sur son nom et la fiche s'ouvre), le
   * dossier pour une demande ou un ticket, le panneau des impayees pour une
   * facture epinglee par id. Sans element precis, l'alerte mene a son onglet.
   */
  function ouvrirCibleAlerte(cible: CibleAlerte) {
    if (cible.famille === "site") {
      setSiteRechercheId(cible.id);
      setSectionSiteRecherche(cible.section ?? null);
      patcherSites({ saisie: cible.libelle ?? "", etat: "", archive: "tous", page: 1 });
      naviguerVersOnglet("sites");
      return;
    }
    if (cible.famille === "agency-request") {
      // Meme mecanisme que la recherche globale : l'inbox « Messages » relit
      // la demande par id dans son canal agence, l'epingle ouverte et son fil
      // de messages s'ouvre pret a repondre. La famille backend reste
      // `agency-request` ; seul l'atterrissage change.
      setDemandeAgenceRechercheId(cible.id);
      naviguerVersOnglet("support", "agence");
      return;
    }
    if (cible.famille === "client") {
      // La fiche client existante, ouverte sur le user_id vise : l'alerte
      // « Nouveau client inscrit » atterrit sur la fiche, pas sur un onglet vague.
      setClientCible({ userId: cible.id, libelle: cible.libelle });
      naviguerVersOnglet("clients");
      return;
    }
    if (cible.famille === "facture") {
      // Meme epinglage que la recherche globale : par id pour signaler la
      // facture dans la page d'impayees, et le libelle eventuel — relu comme
      // numero — amorce la recherche serveur des impayees (numero ou nom
      // d'espace). Le contrat backend ne porte que l'id : sans libelle, la
      // recherche reste vide et le panneau le dit, aucun endpoint invente.
      setFactureRechercheEpinglee({ id: cible.id, numero: cible.libelle });
      allerSection("billing", "factures-impayees");
      return;
    }
    ouvrirDossier(cible.famille === "ticket" ? "tickets" : "devis", cible.id);
  }

  function ouvrirDepuisRecherche(resultat: ResultatRecherche) {
    controleurRecherche.current?.abort();
    controleurRecherche.current = null;
    setSelectionDemandeRecherche(null);
    setSiteRechercheId(null);
    setSectionSiteRecherche(null);
    setEspaceRechercheId(null);
    setDemandeAgenceRechercheId(null);
    setClientCible(null);
    setTermeActiviteRecherche("");
    setFactureRechercheEpinglee(null);
    if (resultat.famille === "sites") {
      setSiteRechercheId(resultat.id);
      patcherSites({ saisie: resultat.titre, etat: "", archive: "tous", page: 1 });
    }
    if (resultat.famille === "espaces") {
      setEspaceRechercheId(resultat.id);
      patcherEspaces({ saisie: resultat.detail || resultat.titre, etat: "", page: 1 });
    }
    if (resultat.famille === "devis" || resultat.famille === "tickets") {
      ouvrirDossier(resultat.famille, resultat.id);
      return;
    }
    if (resultat.famille === "factures") {
      // Le detail d'une facture est le nom de son espace (`detail` cote mgs) :
      // la facturation filtre ses espaces sur ce nom, comme la branche espaces.
      // La facture elle-meme est epinglee par id : si elle est payee, elle
      // n'apparait pas dans les impayees et le panneau le dit au lieu de la
      // laisser invisible sans explication.
      setFactureRechercheEpinglee({
        id: resultat.id,
        numero: resultat.titre,
        espaceNom: resultat.detail || undefined,
      });
      patcherEspaces({ saisie: resultat.detail || resultat.titre, etat: "", page: 1 });
      // Meme forcage que la branche demandes ci-dessous : le champ `onglet`
      // du resultat (contrat backend) peut valoir `agency` alors que la
      // facture se lit dans la facturation, jamais dans l'agence.
      naviguerVersOnglet("billing");
      return;
    }
    if (resultat.famille === "demandes") {
      // Demande d'agence : l'inbox « Messages » relit le dossier exact par id
      // via la route de detail existante et l'epingle ouvert dans son canal.
      // Le champ `onglet` du resultat (contrat backend inchange) est ignore
      // ici : l'atterrissage UI est « Messages », canal agence.
      setDemandeAgenceRechercheId(resultat.id);
      naviguerVersOnglet("support", "agence");
      return;
    }
    if (resultat.famille === "activite") {
      // Vue d'activite pre-filtree par le terme de la recherche globale.
      setTermeActiviteRecherche(resultat.terme?.trim() ? resultat.terme : resultat.titre);
      naviguerVersOnglet(resultat.onglet);
      return;
    }
    naviguerVersOnglet(resultat.onglet);
  }

  useEffect(() => () => controleurRecherche.current?.abort(), []);

  useRaccourciRecherche(onglet, peutRechercherGlobalement);
  // « Alt + 1 » a « Alt + 9 » sautent a l'entree visible correspondante : les
  // sept entrees de familles, dans le meme ordre relatif que leurs premiers
  // onglets. Le focus suit, comme pour un resultat de recherche : un onglet
  // atteint au clavier doit se lire au clavier.
  const entreesVisibles = useMemo(() => ongletsPrimaires(visibles), [visibles]);
  useRaccourcisOnglets(entreesVisibles, naviguerVersOnglet);

  /**
   * « ? » ouvre l'aide, et la referme si elle est deja ouverte.
   *
   * L'aide ne s'ouvre pas par-dessus une autre boite modale : deux dialogues
   * empiles captureraient chacun le focus, et « Echap » ne saurait plus lequel
   * fermer. Le bouton de l'entete reste disponible quand un champ a le focus.
   */
  const basculerAide = useCallback(() => {
    if (aideOuverte) {
      setAideOuverte(false);
      return;
    }
    if (dialogueModalOuvert()) return;
    setAideOuverte(true);
  }, [aideOuverte]);
  useRaccourciAide(basculerAide);
  const paletteOuverteRef = useRef(paletteOuverte);
  const rafraichirRef = useRef<() => void>(() => {});
  const filtrerSitesEtOuvrirRef = useRef<(etat: string) => void>(() => {});
  useEffect(() => {
    paletteOuverteRef.current = paletteOuverte;
  }, [paletteOuverte]);
  useEffect(() => {
    const cible = document.getElementById("contenu");
    if (cible) cible.focus({ preventScroll: true });
  }, [onglet]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("mgs:theme", theme);
    } catch {
      // ignore
      /* volontaire : best-effort */
      console.debug("[admin-dashboard] Préférence de thème non enregistrée ; stockage indisponible.");
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.densite = densite;
    try {
      window.localStorage.setItem("mgs:densite", densite);
    } catch {
      // ignore
      /* volontaire : best-effort */
      console.debug("[admin-dashboard] Préférence de densité non enregistrée ; stockage indisponible.");
    }
  }, [densite]);
  useEffect(() => {
    function surDefilement() {
      setRetourHautVisible(window.scrollY > 400);
      setEnteteOmbre(window.scrollY > 8);
      const hauteur = document.documentElement.scrollHeight - window.innerHeight;
      setProgressionDefilement(hauteur > 0 ? Math.min(1, window.scrollY / hauteur) : 0);
    }
    window.addEventListener("scroll", surDefilement, { passive: true });
    surDefilement();
    return () => window.removeEventListener("scroll", surDefilement);
  }, []);
  // « R » est pose plus bas par `useRaccourciActualiser`, avec ses gardes
  // (repetition de touche, ecriture, confirmation, aide). Un second ecouteur
  // ici declenchait deux lectures par frappe, et une touche maintenue
  // enchainait les relectures malgre la garde de repetition du premier.

  useEffect(() => {
    function surVisibilite() {
      if (document.visibilityState === "visible" && autoActif && enLigne) {
        rafraichirRef.current?.();
      }
    }
    document.addEventListener("visibilitychange", surVisibilite);
    return () => document.removeEventListener("visibilitychange", surVisibilite);
  }, [autoActif, enLigne]);

  /**
   * Le retour de la connexion relit l'onglet ouvert, une fois.
   *
   * Le bandeau hors ligne previent que les donnees peuvent etre anciennes ;
   * sans relecture au retour, elles le restaient jusqu'au prochain clic sur
   * « Actualiser » quand l'actualisation automatique est eteinte — c'est-a-dire
   * par defaut. La reference ignore le premier rendu : une console ouverte en
   * ligne n'a rien a rattraper.
   */
  const enLignePrecedent = useRef(enLigne);
  useEffect(() => {
    const retour = !enLignePrecedent.current && enLigne;
    enLignePrecedent.current = enLigne;
    if (!retour) return;
    ajouter("bleu", "Connexion rétablie : les données de cet onglet sont relues.");
    rafraichirRef.current?.();
  }, [enLigne, ajouter]);

  useEffect(() => {
    function surTouche(e: KeyboardEvent) {
      if (!estTouchePalette(e)) return;
      if (saisieEnCours(e.target)) return;
      // La palette est elle-meme une boite modale : on doit pouvoir la fermer
      // avec le meme raccourci. On ne bloque que si une AUTRE modale est ouverte.
      if (!paletteOuverteRef.current && dialogueModalOuvert()) return;
      e.preventDefault();
      setPaletteOuverte((v) => !v);
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, []);
  const fermerAide = useCallback(() => setAideOuverte(false), []);
  const recevoirNonLues = useCallback((nombre: number) => {
    setNotificationsNonLues(Number.isFinite(nombre) ? Math.max(0, Math.floor(nombre)) : 0);
  }, []);

  /**
   * Copier l'adresse de l'onglet ouvert.
   *
   * Le fragment est deja dans la barre, mais le copier a la main demande de
   * quitter la console du regard. Le bouton fait le geste et confirme dans la
   * file de messages ; si le presse-papiers est interdit, il ne pretend pas
   * avoir copie — l'adresse reste visible dans la barre.
   *
   * Un lien « ?onglet=... » n'est pas supporte : seul le fragment porte
   * l'etat partageable dans cette console a route unique, et le copier tel
   * qu'il apparait evite de creer une seconde forme d'adresse.
   */
  const copierLien = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(lienOnglet(window.location.href, onglet));
      ajouter("vert", "Lien de cette section copié.");
    } catch {
      ajouter("orange", "La copie automatique est désactivée par le navigateur. L’adresse de la barre contient déjà cette section.");
    }
  }, [ajouter, onglet]);

  const basculerPleinEcran = useCallback(() => {
    if (typeof document === "undefined") return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  const basculerSon = useCallback(() => {
    setSonActif((actif) => {
      const suivant = !actif;
      ecrireSonActif(suivant);
      if (suivant) emettreSon("succes");
      return suivant;
    });
  }, []);

  const changerIntervalleAuto = useCallback((nouvelIntervalle: IntervalleAuto) => {
    setIntervalleAuto(nouvelIntervalle);
    ecrireIntervalleAuto(nouvelIntervalle);
    ajouter("bleu", `Cadence de relecture réglée à ${nouvelIntervalle} secondes.`);
  }, [ajouter]);

  const exporterRapportSante = useCallback(() => {
    if (!dashboard) return;
    const rapport = construireRapportSante(dashboard, enLigne, latenceMs);
    telechargerRapportSante(rapport);
    ajouter("vert", "Rapport d’état de la plateforme téléchargé.");
    if (sonActif) emettreSon("succes");
  }, [dashboard, enLigne, latenceMs, ajouter, sonActif]);

  useEffect(() => {
    function surFullscreenChange() {
      setPleinEcran(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", surFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", surFullscreenChange);
  }, []);

  useEffect(() => {
    function surToucheClavier(e: KeyboardEvent) {
      if (saisieEnCours(e.target) || dialogueModalOuvert()) return;
      if (estToucheSon(e)) {
        e.preventDefault();
        basculerSon();
      } else if (estTouchePleinEcran(e)) {
        e.preventDefault();
        basculerPleinEcran();
      } else if (estToucheSante(e)) {
        e.preventDefault();
        ouvrirSante();
      }
    }
    window.addEventListener("keydown", surToucheClavier);
    return () => window.removeEventListener("keydown", surToucheClavier);
  }, [basculerSon, basculerPleinEcran, ouvrirSante]);

  // La session est un cookie `httpOnly` : seule la route serveur peut l'effacer.
  // `replace` et non `push` pour que le bouton « precedent » ne ramene pas au
  // tableau de bord sur une session morte.
  const deconnexion = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/deconnexion", { method: "POST" });
      const resultat = await response.json().catch(() => null);
      if (!response.ok || resultat?.ok !== true) {
        throw new Error(
          typeof resultat?.error === "string"
            ? resultat.error
            : "La déconnexion n’a pas été confirmée. Vérifiez votre connexion puis réessayez.",
        );
      }
      window.location.replace("/connexion");
    } catch (erreur) {
      ajouter(
        "rouge",
        raisonDepuisErreur(erreur, "La déconnexion n’a pas abouti. Vérifiez votre connexion puis réessayez."),
      );
    } finally {
      setBusy(false);
    }
  }, [ajouter]);

  /**
   * L'onglet actif voyage dans le fragment de l'adresse.
   *
   * La console n'a qu'une route : sans ce fragment, un rafraichissement ramenait
   * a l'accueil et un lien partage ouvrait la mauvaise section. La lecture a
   * lieu dans l'initialisation de `tab` ; ici c'est `onglet` qui ecrit, sans
   * jamais relire — une relecture se battrait avec l'ecriture qui vient de la
   * provoquer.
   */
  useEffect(() => {
    const fragment = `#${onglet}`;
    if (window.location.hash !== fragment) {
      window.history.replaceState(null, "", fragment);
    }
  }, [onglet]);

  useEffect(() => {
    function appliquerFragment() {
      const cible = ongletDepuisFragment(window.location.hash);
      if (cible) {
        setTab((actuel) => (actuel === cible ? actuel : cible));
        requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: "instant" });
          document.getElementById(`panneau-${cible}`)?.focus({ preventScroll: true });
        });
      }
    }
    window.addEventListener("hashchange", appliquerFragment);
    return () => window.removeEventListener("hashchange", appliquerFragment);
  }, []);

  /**
   * Lire des sections, ou l'ecran entier.
   *
   * La session vit dans un cookie `httpOnly` : le navigateur ne la lit pas et n'a
   * donc aucun jeton a envoyer. `/api/admin` lit le cookie et le navigateur le
   * joint automatiquement a la requete. C'est ce qui rend la session insensible au
   * vol par un script injecte dans la page.
   */
  const lire = useCallback(
    async (sections?: Section[]) => {
      const litAnnonces = sections === undefined || sections.includes("announcements");
      if (litAnnonces) setErreurAnnonces(null);
      const maSequence = (sequence.current += 1);
      // La lecture precedente est abandonnee : dix mille sites filtres par
      // douze fois pendant qu'on tape feraient douze requetes, dont onze pour un
      // resultat que personne ne verra.
      annulation.current?.abort();
      const controleur = new AbortController();
      annulation.current = controleur;
      setRafraichit(true);
      const debut = typeof performance !== "undefined" ? performance.now() : Date.now();
      try {
        const reponse = await demanderSections(filtresActuels.current, sections, controleur.signal);
        const fin = typeof performance !== "undefined" ? performance.now() : Date.now();
        setLatenceMs(Math.round(fin - debut));
        // Une reponse perimee ne touche pas l'ecran : voir `sequence`.
        if (maSequence !== sequence.current) return true;

        if (!reponse.ok) {
          if (reponse.sessionExpiree) {
            setExpiree(true);
            setDashboard(null);
            setErreurInitiale(null);
            setErreurAnnonces(null);
          } else {
            setErreurInitiale(reponse.message);
            if (litAnnonces) setErreurAnnonces(reponse.message);
            ajouter("rouge", reponse.message);
          }
          return false;
        }

        setExpiree(false);
        setErreurInitiale(null);
        setDerniereActiviteMs(Date.now());
        if (litAnnonces) setErreurAnnonces(null);
        setDashboard((actuel) => {
          // Une lecture ciblee ne renvoie que les sections qu'elle a relues : le
          // reste de l'ecran est conserve tel quel, donc passer un ticket a
          // « resolu » ne fait pas clignoter la liste des boutiques.
          if (!actuel) return reponse.corps as Dashboard;
          return { ...actuel, ...reponse.corps };
        });
        setLues((actuelles) => {
          const reunies = new Set(actuelles);
          for (const section of TOUTES_SECTIONS) {
            if (section in reponse.corps) reunies.add(section);
          }
          return reunies;
        });

        /*
         * Une page hors des bornes n'est pas une erreur cote serveur : elle
         * revient vide, et l'enveloppe renvoie la page telle qu'elle a ete
         * demandee. L'ecran la ramene donc a la derniere page qui existe — une
         * relecture de plus, puis la liste est juste. Sans cela, une liste qui a
         * retreci entre deux lectures afficherait un tableau vide sous une
         * pagination a la page 87 de 3.
         */
        const sitesRecus = reponse.corps.sites?.pagination;
        if (sitesRecus && sitesRecus.page > sitesRecus.pages) {
          const page = bornerPage(sitesRecus.page, sitesRecus.pages);
          const filtres = { ...filtresActuels.current.sites, page };
          filtresActuels.current = { ...filtresActuels.current, sites: filtres };
          setFiltresSites(filtres);
        }
        const espacesRecus = reponse.corps.tenants?.pagination;
        if (espacesRecus && espacesRecus.page > espacesRecus.pages) {
          const page = bornerPage(espacesRecus.page, espacesRecus.pages);
          const filtres = { ...filtresActuels.current.espaces, page };
          filtresActuels.current = { ...filtresActuels.current, espaces: filtres };
          setFiltresEspaces(filtres);
        }
        const filesARelire: ("leads" | "tickets")[] = [];
        for (const liste of ["leads", "tickets"] as const) {
          const pagination = reponse.corps[liste]?.pagination;
          if (pagination && pagination.page > pagination.pages) {
            const pageSure = bornerPage(pagination.page, pagination.pages);
            if (liste === "leads") {
              filtresActuels.current = { ...filtresActuels.current, leads: { ...filtresActuels.current.leads, page: pageSure } };
            } else {
              filtresActuels.current = { ...filtresActuels.current, tickets: { ...filtresActuels.current.tickets, page: pageSure } };
            }
            filesARelire.push(liste);
          }
        }
        if (filesARelire.length) {
          // L'etat suit la borne, sans relecture de plus : la relecture
          // part juste apres, sur les pages ramenees.
          setFiltresDemandes((actuels) => ({
            leads: { ...actuels.leads, page: filtresActuels.current.leads.page },
            tickets: { ...actuels.tickets, page: filtresActuels.current.tickets.page },
          }));
        }
        if (filesARelire.length) void lireRef.current?.(filesARelire);
        return true;
      } catch (erreur) {
        // Une annulation n'est pas une erreur : la lecture qu'elle a interrompue
        // est celle d'un filtre plus recent, dont le resultat va la remplacer.
        if (erreur instanceof DOMException && erreur.name === "AbortError") return true;
        const message = raisonDepuisErreur(erreur, "Chargement impossible.");
        setErreurInitiale(message);
        if (litAnnonces && maSequence === sequence.current) setErreurAnnonces(message);
        ajouter("rouge", message);
        return false;
      } finally {
        if (maSequence === sequence.current) setRafraichit(false);
      }
    },
    [ajouter],
  );

  useEffect(() => {
    lireRef.current = lire;
  }, [lire]);

  // La lecture est interrompue au demontage : sans cela, la reponse arriverait
  // apres le remplacement de `/` par la page de connexion et tenterait de
  // poser un etat sur un composant qui n'existe plus.
  useEffect(() => () => annulation.current?.abort(), []);

  useEffect(() => {
    let active = true;
    // L'appel est encapsule dans une fonction asynchrone : `setState` n'a lieu
    // qu'apres la reponse du reseau, jamais pendant le rendu de l'effet.
    const charger = async () => {
      try {
        await lire(["metrics"]);
      } finally {
        if (active) setCharge(false);
      }
    };
    void charger();
    return () => {
      active = false;
    };
  }, [lire]);

  /**
   * Un onglet n'est demande qu'une fois.
   *
   * L'effet ne depend que de l'onglet et des sections lues : les deux autres
   * entrees entraineraient une lecture par frappe dans un filtre — c'est
   * exactement ce que la reference evite. Le garde des sections lues empeche
   * surtout la boucle : lire declare les sections lues, ce qui redeclenche
   * l'effet, qui relirait donc la page entiere apres chaque onglet ouvert.
   */
  useEffect(() => {
    // La première lecture établit le rôle avant toute section métier. Attendre
    // sa fin évite qu'une lecture ciblée l'annule et perde ces informations.
    if (charge) return;
    const lire_ = lireRef.current;
    if (!lire_) return;
    const sections = sectionsNonLues(onglet, role, lues);
    if (!sections.length) return;
    void lire_(sections).then((reussie) => {
      setEchecOnglet((actuel) => (reussie ? (actuel === onglet ? null : actuel) : onglet));
    }).catch((cause: unknown) => {
      console.error("[admin-dashboard] Relecture des sections de l’onglet échouée.", cause instanceof Error ? cause.message : cause);
    });
  }, [charge, lues, onglet, role]);

  /** Relit les sections manquantes de l'onglet en echec, a la demande. */
  function reessayerOnglet() {
    const sections = sectionsNonLues(onglet, role, lues);
    setEchecOnglet(null);
    if (!sections.length) return;
    void lire(sections).then((reussie) => {
      if (!reussie) setEchecOnglet(onglet);
    });
  }

  function relireApresFiltre(liste: "sites" | "tenants") {
    const sections = new Set<Section>();
    if (charge) {
      sections.add("metrics");
      sections.add("sites");
      sections.add("tenants");
    } else if (liste === "sites") {
      // Un filtre peut être changé pendant la première lecture des sites. Le
      // filtre doit déclencher sa propre lecture, même si `lues` n'a pas encore
      // reçu la réponse de la requête précédente.
      sections.add("sites");
    } else if (liste === "tenants" && lues.has("tenants")) {
      sections.add("tenants");
    }

    if (liste === "tenants") {
      if (lues.has("commerce")) sections.add("commerce");
      if (lues.has("billing")) sections.add("billing");
    }
    if (sections.size) void lire([...sections]);
  }

  /** Un filtre pose ramene a la premiere page : la page 5 d'une liste filtree est vide. */
  function patcherSites(patch: Partial<typeof filtresSites>) {
    const filtres = patcherFiltres(filtresSites, patch);
    filtresActuels.current = { ...filtresActuels.current, sites: filtres };
    setFiltresSites(filtres);
    // La vue est un reglage local, pas une donnee metier : elle survit sur le
    // poste uniquement, sans pagination — un filtre se reprend, une page non.
    ecrireEtatVueSites(filtres);
    void relireApresFiltre("sites");
  }

  /**
   * Ouvre la liste des sites deja filtree sur l'etat d'une mesure.
   *
   * La recherche et l'archive sont remises a zero : la mesure compte les sites
   * actifs de toute la plateforme, et une recherche oubliee ou la vue des
   * archives donnaient une liste qui ne correspondait plus au chiffre clique.
   */
  function filtrerSitesEtOuvrir(etat: string) {
    patcherSites({ etat, saisie: "", archive: "actifs" });
    naviguerVersOnglet("sites");
  }
  useEffect(() => {
    filtrerSitesEtOuvrirRef.current = filtrerSitesEtOuvrir;
  });

  /** Le meme patch sur la liste des espaces, partagee par quatre onglets. */
  function patcherEspaces(patch: Partial<typeof filtresEspaces>) {
    const filtres = patcherFiltres(filtresEspaces, patch);
    filtresActuels.current = { ...filtresActuels.current, espaces: filtres };
    setFiltresEspaces(filtres);
    void relireApresFiltre("tenants");
  }

  /**
   * Un filtre des files support change ramene a la premiere page, jamais deux
   * a la fois : la file concernee seulement.
   *
   * Le serveur filtre AVANT de paginer, donc une page 5 d'une file filtree a
   * trois pages n'existerait pas : la ramener ici evite un ecran vide sous
   * une pagination a la page 87 de 3, comme pour les sites et les espaces.
   * Le patch accepte les cles des deux files ; chaque appelant ne passe que
   * les siennes — `q`, `statut` et `archive` sont communs, `priorite` et
   * `attribution` n'appartiennent qu'aux tickets.
   */
  function patcherDemandes(
    liste: "leads" | "tickets",
    patch: Partial<FiltresDevis & FiltresTickets>,
  ) {
    const toucheFiltre = Object.keys(patch).some((cle) => cle !== "page" && cle !== "taille");
    const remiseAZero = toucheFiltre ? { page: 1 } : {};
    if (liste === "leads") {
      const suivant = { ...filtresActuels.current.leads, ...(patch as Partial<FiltresDevis>), ...remiseAZero };
      filtresActuels.current = { ...filtresActuels.current, leads: suivant };
      setFiltresDemandes((actuels) => ({ ...actuels, leads: suivant }));
    } else {
      const suivant = { ...filtresActuels.current.tickets, ...(patch as Partial<FiltresTickets>), ...remiseAZero };
      filtresActuels.current = { ...filtresActuels.current, tickets: suivant };
      setFiltresDemandes((actuels) => ({ ...actuels, tickets: suivant }));
    }
    void lire([liste]);
  }

  function pageDemandes(liste: "leads" | "tickets", page: number, taille?: number) {
    patcherDemandes(liste, { page, ...(taille === undefined ? {} : { taille }) });
  }

  /**
   * Une ecriture, puis la relecture de ce qu'elle a change.
   *
   * `sections` dit ce qui doit revenir. Sans elle, chaque clic relisait toute la
   * plateforme, et dix tickets corriges relisaient dix fois la base entiere.
   * Avec elle, l'administrateur voit quand meme le resultat de son action : on
   * recharge sa liste, pas seulement l'onglet courant, et la ligne qu'il vient
   * de modifier est donc celle qu'il voit.
   *
   * Elle rend `true` ou `false`, comme avant : c'est la forme que testes dix
   * appels sur douze. Une ecriture rend EN OUTRE un corps utile — le numero
   * d'une facture emise, par exemple — et ce second chemin ne sert qu'ici.
   *
   * `chemin` existe parce que deux routes d'administration ne sont pas des
   * `kind` de `/api/admin` : le renouvellement des cles d'un site et la creation
   * de son projet. Elles passent malgre tout par ici, et non par un `fetch`
   * dans un panneau : c'est ce qui leur donne l'expiration de session, le
   * message d'echec et la relecture des sections, sans quoi une session morte
   * affichait « echec » la ou elle aurait fallu proposer de se reconnecter.
   */
  const ecrire = useCallback(
    async (
      methode: "PATCH" | "POST" | "DELETE",
      corps: Record<string, unknown>,
      sections: Section[],
      chemin = "/api/admin",
    ): Promise<
      | { ok: true; corps: Record<string, unknown> | null; rafraichie: boolean }
      | { ok: false; corps: null; rafraichie: false }
    > => {
      setBusy(true);
      try {
        const response = await fetchAvecReauthentification(chemin, {
          method: methode,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(corps),
        });
        if (estAnnulationStepUp(response)) {
          // Échap / voile : l'utilisateur n'a pas confirmé. On reste sur la
          // page, sans message, sans relecture, sans terminer l'action.
          return { ok: false, corps: null, rafraichie: false };
        }
        const resultat = await response.json().catch(() => null);
        if (response.status === 401) {
          setExpiree(true);
          setDashboard(null);
          throw new Error(MESSAGE_SESSION_EXPIREE);
        }
        if (!response.ok) {
          // Refus partiel (suspension d'espace ou de site) : le statut a deja
          // change cote serveur, la liste doit etre relue avant le message
          // rouge, sinon elle affiche l'ancien etat a cote du partiel nomme.
          const details = (resultat as { details?: { status?: unknown } } | null)?.details;
          if (details?.status === "partial") {
            await lire(sections).catch(() => false);
          }
          throw new Error(resultat?.error ?? "Opération non effectuée.");
        }
        // L'ecriture reussie est aussi une activite reelle : meme horodatage
        // que les lectures pour le bandeau d'expiration.
        setDerniereActiviteMs(Date.now());
        const rafraichie = await lire(sections);
        return {
          ok: true,
          rafraichie,
          corps:
            resultat && typeof resultat === "object" && !Array.isArray(resultat)
              ? (resultat as Record<string, unknown>)
              : null,
        };
      } catch (erreur) {
        ajouter("rouge", raisonDepuisErreur(erreur, "Opération non effectuée."));
        return { ok: false, corps: null, rafraichie: false };
      } finally {
        setBusy(false);
      }
    },
    [ajouter, lire],
  );

  /** Ecriture dont la seule information utile est « c'est fait ». */
  const ecrireSimple = useCallback(
    async (methode: "PATCH" | "POST" | "DELETE", corps: Record<string, unknown>, sections: Section[], succes?: string) => {
      const reponse = await ecrire(methode, corps, sections);
      if (reponse.ok && succes) {
        ajouter(
          reponse.rafraichie ? "vert" : "orange",
          reponse.rafraichie
            ? succes
            : `${succes} L’affichage n’a pas pu être actualisé ; utilisez « Actualiser » pour vérifier les données.`,
        );
      }
      return reponse.ok;
    },
    [ajouter, ecrire],
  );

  /**
   * Renouveler les cles d'un site, et rendre la nouvelle paire.
   *
   * Les cles ne sont renvoyees qu'une fois : le panneau doit donc les recevoir
   * pour les afficher, et il ne peut pas les redemander a la route. La reponse
   * est donc relue champ par champ plutot que jugee sur son seul code : un
   * `200` sans couple `key`/`secret` ne laisserait aucun moyen de transmettre
   * les cles au client, et un secret perdu se lirait comme un echec alors qu'il
   * vient d'etre change.
   */
  const renouvelerCles = useCallback(
    async (site: Site): Promise<IdentifiantsRenouveles | null> => {
      const reponse = await ecrire("POST", { site_id: site.id }, SECTIONS_PAR_KIND.site, "/api/admin/sites/credential");
      if (!reponse.ok) return null;
      const credential = reponse.corps?.credential as { key?: unknown; secret?: unknown } | undefined;
      if (typeof credential?.key !== "string" || typeof credential.secret !== "string") {
        ajouter("orange", "Les identifiants ont été renouvelés, mais le renvoi est incomplet. Recommencez pour les afficher.");
        return null;
      }
      ajouter("vert", `Identifiants de « ${site.name} » renouvelés. Les anciennes clés sont révoquées.`);
      return { nom: site.name, key: credential.key, secret: credential.secret };
    },
    [ajouter, ecrire],
  );

  /**
   * Creer le projet GitHub/Vercel d'un site qui n'en a pas.
   *
   * La route renouvelle le secret elle-meme et le renvoie : la reprise n'a donc
   * rien a lui fournir, et c'est ce qui la distingue du provisionnement. Les
   * identifiants sont affiches au panneau parce que le client en aura besoin
   * pour appeler la plateforme.
   */
  const creerProjet = useCallback(
    async (site: Site): Promise<{ projet: ProjetCree; identifiants: IdentifiantsRenouveles } | null> => {
      const reponse = await ecrire("POST", { site_id: site.id, reprise: true }, SECTIONS_PAR_KIND.site, "/api/admin/sites/deploy");
      const corps = reponse.corps;
      if (!reponse.ok || !corps) return null;
      const credential = corps.credential as { key?: unknown; secret?: unknown } | undefined;
      const projet: ProjetCree = {
        github_repository: String(corps.github_repository ?? ""),
        vercel_project: String(corps.vercel_project ?? ""),
        website_url: String(corps.website_url ?? ""),
        deployment_status: corps.deployment_status === "queued" || corps.deployment_status === "ready" || corps.deployment_status === "error"
          ? corps.deployment_status
          : null,
      };
      if (!projet.github_repository || !projet.vercel_project || !projet.website_url) {
        ajouter("orange", "Le projet a été créé, mais le tableau de bord n’a pas reçu ses liens. Consultez GitHub et Vercel.");
      }
      if (typeof credential?.key !== "string" || typeof credential.secret !== "string") {
        ajouter("rouge", "Le projet a peut-être été créé, mais les identifiants renouvelés n’ont pas été reçus. Vérifiez le site avant toute nouvelle reprise.");
        return null;
      }
      return { projet, identifiants: { nom: site.name, key: credential.key, secret: credential.secret } };
    },
    [ajouter, ecrire],
  );

  const changerArchiveSite = useCallback(
    async (site: Site, action: "archiver" | "restaurer" | "reprendre", motif?: string, commentaire?: string): Promise<boolean> => {
      const corps: Record<string, unknown> = { site_id: site.id, action };
      if (action === "archiver") {
        corps.raison = motif;
        corps.commentaire = commentaire;
      }
      const reponse = await ecrire(
        "POST",
        corps,
        SECTIONS_PAR_KIND.site,
        "/api/admin/sites/archive",
      );

      if (!reponse.ok) return false;
      const verification = Array.isArray(reponse.corps?.verification) ? (reponse.corps?.verification as unknown[]).length : null;
      const resumeUrls = verification !== null ? ` ${verification} URL(s) vérifiée(s) bloquée(s).` : "";
      const succes = action === "archiver"
        ? reponse.corps?.public_access_verified === true
          ? site.url
            ? `« ${site.name} » suspendu et vérifié : chaque URL publique a été sondée après l’application des couches de blocage.${resumeUrls}`
            : `« ${site.name} » suspendu et vérifié auprès de Vercel ; aucune URL publique n’est enregistrée pour une sonde HTTP.${resumeUrls}`
          : `« ${site.name} » archivé ; aucun projet ou URL public n’était relié.`
        : action === "reprendre"
          ? `« ${site.name} » : la suspension a été reprise et chaque URL revérifiée.${resumeUrls}`
          : site.public_access_disabled
            ? site.url
              ? `« ${site.name} » réactivé et vérifié : l’URL publique répond de nouveau.`
              : `« ${site.name} » réactivé ; l’état Vercel a été restauré et confirmé.`
            : `« ${site.name} » réactivé. Ses ressources et son historique sont conservés.`;
      ajouter(
        reponse.rafraichie ? "vert" : "orange",
        reponse.rafraichie
          ? succes
          : `${succes} L’affichage n’a pas pu être actualisé ; utilisez « Actualiser » pour vérifier les données.`,
      );
      return true;
    },
    [ajouter, ecrire],
  );

  const supprimerEspaceClient = useCallback(
    async (site: Site, confirmation: string): Promise<boolean> => {
      const reponse = await ecrire(
        "POST",
        { site_id: site.id, confirmation, portee: "client" },
        SECTIONS_PAR_KIND.tenant,
        "/api/admin/sites/suppression",
      );
      if (!reponse.ok) return false;
      ajouter(
        reponse.rafraichie ? "vert" : "orange",
        reponse.rafraichie
          ? `L’espace client « ${site.tenant?.name ?? site.name} », ses sites archivés et leurs dépôts GitHub, projets et déploiements Vercel ont été supprimés. Les bases des clients, les comptes de connexion partagés et l’historique sont gardés.`
          : "La suppression est terminée, mais la liste n’a pas pu être actualisée. Utilisez « Actualiser » pour vérifier.",
      );
      return true;
    },
    [ajouter, ecrire],
  );

  const supprimerSite = useCallback(
    async (
      site: Site,
      confirmation: string,
      options: OptionsSuppressionSite = {
        supprimer_projet_vercel: true,
        action_depot_github: "supprimer",
        supprimer_donnees: true,
      },
    ): Promise<boolean> => {
      const reponse = await ecrire(
        "POST",
        {
          site_id: site.id,
          confirmation,
          portee: "site",
          supprimer_projet_vercel: options.supprimer_projet_vercel,
          conserver_projet_vercel: !options.supprimer_projet_vercel,
          action_depot_github: options.action_depot_github,
          supprimer_donnees: options.supprimer_donnees,
        },
        SECTIONS_PAR_KIND.site,
        "/api/admin/sites/suppression",
      );
      if (!reponse.ok) return false;
      const progression = Array.isArray(reponse.corps?.etapes)
        ? reponse.corps.etapes
            .filter((etape): etape is { libelle: string; detail?: string; statut: string } =>
              Boolean(etape) &&
              typeof etape === "object" &&
              "libelle" in etape &&
              typeof etape.libelle === "string" &&
              "statut" in etape &&
              typeof etape.statut === "string",
            )
            .map((etape) => `${etape.libelle} : ${etape.detail ?? libelleEtatSuppression(etape.statut)}`)
            .join(" · ")
        : "";
      ajouter(
        reponse.rafraichie ? "vert" : "orange",
        reponse.rafraichie
          ? reponse.corps?.site_supprime === true
            ? `Le site « ${site.name} » et les étapes sélectionnées ont été traités. ${progression}`
            : `Les étapes sélectionnées pour « ${site.name} » sont terminées ; les données du site sont conservées. ${progression}`
          : "La suppression est terminée, mais la liste n’a pas pu être actualisée. Utilisez « Actualiser » pour vérifier.",
      );
      return true;
    },
    [ajouter, ecrire],
  );

  /**
   * Les kinds a creation unique sont des POST. Les autres sont des PATCH, sauf
   * les offres et abonnements qui utilisent le meme kind a la creation et a la
   * modification : leur presence d'un identifiant distingue les deux schemas.
   *
   * Le schema serveur reste la source de verite : `billing_subscription` sans
   * `id` contient `tenant_id` et `plan_id`, donc doit passer par createSchema.
   * Meme forme pour l'emission de facture (`billing_invoice` sans `id`) :
   * l'encaissement, lui, porte l'`id` et reste un PATCH.
   */
  function methodeDe(corps: Record<string, unknown>): "POST" | "PATCH" {
    const kind = String(corps.kind ?? "");
    return (
      KINDS_CREATION_UNIQUE.has(kind) ||
      (kind === "offer" && !corps.id) ||
      (kind === "billing_subscription" && !corps.id) ||
      (kind === "billing_invoice" && !corps.id)
    )
      ? "POST"
      : "PATCH";
  }

  /** Sections a relire apres une ecriture de ce `kind`. */
  function sectionsDe(corps: Record<string, unknown>): Section[] {
    return SECTIONS_PAR_KIND[String(corps.kind ?? "")] ?? TOUTES_SECTIONS;
  }

  /** Sections reellement necessaires au contenu de l'onglet ouvert. */
  function sectionsOuvertes(): Section[] {
    return sectionsNonLues(onglet, role, lues);
  }

  const rafraichir = useCallback(() => {
    if (onglet === "security") {
      setRelectureSecurite((numero) => numero + 1);
      return;
    }
    // Panneau a route propre : les sections relues ci-dessous ne le concernent
    // pas, seul le compteur passe en prop le force a relire sa route.
    if (ONGLETS_ROUTE_PROPRE.includes(onglet)) {
      setRelecturePanneau((numero) => numero + 1);
    }
    void lire([...sectionsOnglet(onglet, role), "metrics"]);
  }, [lire, onglet, role]);
  const actualisationEnCours = rafraichit || (onglet === "security" && securiteEnCours);
  useEffect(() => {
    rafraichirRef.current = rafraichir;
  });

  /**
   * Les commandes de la palette, construites a chaque rendu depuis l'etat reel
   * (role, onglets affiches, bascules). La liste deploie exactement le jeu
   * d'onglets visibles : un role restreint ne se voit proposer aucun raccourci
   * vers un ecran qu'il n'a pas. Aucune commande d'action precise (suspendre
   * un site, publier la vitrine) : la palette ne peut pas viser une cible sans
   * ambiguite, et une action sur la mauvaise ligne serait pire que l'absence
   * de commande.
   */
  const commandesPalette = useMemo(
    () => [
      ...visibles.map((item) => ({
        id: `onglet-${item.id}`,
        label: `Ouvrir ${item.label}`,
        groupe: "Navigation",
        executer: () => naviguerVersOnglet(item.id),
      })),
      ...(visibles.some((item) => item.id === "home")
        ? [
            {
              id: "action-sante",
              label: "Santé : ouvrir le diagnostic de la plateforme",
              groupe: "Navigation",
              raccourci: "H",
              executer: ouvrirSante,
            },
          ]
        : []),
      ...(visibles.some((item) => item.id === "security") && roleAutorisePermission(role, "security.view")
        ? [
            {
              id: "action-sessions",
              label: "Sécurité : afficher les sessions actives",
              groupe: "Navigation",
              executer: () => allerSection("security", "vue-sessions"),
            },
          ]
        : []),
      ...(visibles.some((item) => item.id === "development")
        ? [
            {
              id: "action-taches",
              label: "Développement : afficher les tâches en arrière-plan",
              groupe: "Navigation",
              executer: () => allerSection("development", "vue-taches"),
            },
            ...(roleAutorisePermission(role, "security.view")
              ? [
                  {
                    id: "action-systeme",
                    label: "Développement : afficher la charge du serveur",
                    groupe: "Navigation",
                    executer: () => allerSection("development", "vue-systeme"),
                  },
                ]
              : []),
          ]
        : []),
      ...(peutRechercherGlobalement
        ? [
            {
              id: "action-recherche-globale",
              label: "Aller à la recherche globale",
              groupe: "Navigation",
              raccourci: "Ctrl/Cmd+K",
              executer: () => {
                const champ = document
                  .querySelector<HTMLElement>(`[data-champ-recherche="${CHAMP_RECHERCHE_GLOBALE}"]`)
                  ?.querySelector<HTMLInputElement>("input[type='search']");
                champ?.focus();
                champ?.select();
              },
            },
          ]
        : []),
      {
        id: "action-bascule-navigation",
        label: navigationRepliee ? "Étendre la navigation latérale" : "Réduire la navigation latérale",
        groupe: "Affichage",
        executer: () => setNavigationRepliee((valeur) => !valeur),
      },
      {
        id: "action-actualiser",
        label: "Actualiser les données",
        groupe: "Actions",
        raccourci: "R",
        executer: () => void rafraichirRef.current(),
      },
      {
        id: "action-copier-lien",
        label: "Copier le lien de cette section",
        groupe: "Actions",
        executer: () => void copierLien(),
      },
      {
        id: "action-rapport-sante",
        label: "Télécharger le rapport d’état complet (JSON)",
        groupe: "Actions",
        executer: exporterRapportSante,
      },
      {
        id: "action-imprimer",
        label: "Imprimer la vue courante",
        groupe: "Actions",
        raccourci: "⌘P",
        executer: () => window.print(),
      },
      {
        id: "action-basculer-auto",
        label: autoActif ? "Désactiver l'actualisation automatique" : "Activer l'actualisation automatique",
        groupe: "Actualisation",
        executer: () => setAutoActif((v) => !v),
      },
      {
        id: "action-cadence-15s",
        label: "Cadence de relecture : 15 secondes (Surveillance active)",
        groupe: "Actualisation",
        executer: () => changerIntervalleAuto(15),
      },
      {
        id: "action-cadence-30s",
        label: "Cadence de relecture : 30 secondes",
        groupe: "Actualisation",
        executer: () => changerIntervalleAuto(30),
      },
      {
        id: "action-cadence-60s",
        label: "Cadence de relecture : 60 secondes (Défaut)",
        groupe: "Actualisation",
        executer: () => changerIntervalleAuto(60),
      },
      {
        id: "action-cadence-120s",
        label: "Cadence de relecture : 2 minutes (Éco)",
        groupe: "Actualisation",
        executer: () => changerIntervalleAuto(120),
      },
      {
        id: "action-plein-ecran",
        label: pleinEcran ? "Quitter le plein écran" : "Passer en mode plein écran / Kiosk",
        groupe: "Affichage",
        raccourci: "F",
        executer: basculerPleinEcran,
      },
      {
        id: "action-bascule-son",
        label: sonActif ? "Couper le son des alertes" : "Activer le son des alertes",
        groupe: "Affichage",
        raccourci: "M",
        executer: basculerSon,
      },
      {
        id: "action-bascule-theme",
        label: theme === "dark" ? "Passer en thème clair" : "Passer en thème sombre",
        groupe: "Affichage",
        // L'effet du theme ecrit deja le stockage et l'attribut du document.
        executer: () => setTheme((valeur) => (valeur === "dark" ? "light" : "dark")),
      },
      {
        id: "action-bascule-densite",
        label: densite === "confort" ? "Passer en densité compacte" : "Passer en densité confort",
        groupe: "Affichage",
        executer: () => setDensite((valeur) => (valeur === "confort" ? "compact" : "confort")),
      },
      ...(visibles.some((item) => item.id === "sites")
        ? [
            {
              id: "action-filtrer-injoignables",
              label: "Sites : afficher les sites injoignables",
              groupe: "Navigation",
              executer: () => filtrerSitesEtOuvrirRef.current("injoignable"),
            },
            {
              id: "action-filtrer-sans-visite",
              label: "Sites : afficher les sites sans activité récente",
              groupe: "Navigation",
              executer: () => filtrerSitesEtOuvrirRef.current("sans-visite"),
            },
          ]
        : []),
      ...(visibles.some((item) => item.id === "support")
        ? [
            {
              id: "action-ouvrir-tickets",
              label: "Support : ouvrir les tickets clients",
              groupe: "Navigation",
              executer: () => naviguerVersOnglet("support", "tickets"),
            },
            {
              id: "action-ouvrir-demandes",
              label: "Support : ouvrir les demandes de devis",
              groupe: "Navigation",
              executer: () => naviguerVersOnglet("support", "demandes"),
            },
          ]
        : []),
      {
        id: "action-aide",
        label: "Ouvrir l'aide des raccourcis",
        groupe: "Aide",
        raccourci: "?",
        executer: basculerAide,
      },
      {
        id: "action-retour-haut",
        label: "Retour en haut de la page",
        groupe: "Navigation",
        executer: () => window.scrollTo({ top: 0, behavior: comportementDefilement() }),
      },
      {
        id: "action-deconnexion",
        label: "Se déconnecter",
        groupe: "Session",
        // La meme porte que le menu du compte : une seconde copie de la
        // deconnexion avait deja diverge (messages, etat occupe).
        executer: () => void deconnexion(),
      },
    ],
    [
      visibles,
      naviguerVersOnglet,
      copierLien,
      basculerAide,
      autoActif,
      theme,
      densite,
      deconnexion,
      exporterRapportSante,
      changerIntervalleAuto,
      basculerPleinEcran,
      basculerSon,
      pleinEcran,
      sonActif,
      role,
      ouvrirSante,
      allerSection,
      peutRechercherGlobalement,
      navigationRepliee,
    ],
  );

  /**
   * Le compte a rebours de l'actualisation automatique.
   *
   * Porte sur l'onglet ouvert, pas sur la plateforme entiere : la bascule
   * allumee sur « Devis et prestations » ne doit pas relire dix mille boutiques, et une
   * ecriture en cours, ou une lecture en vol, ajourne le declenchement au
   * cycle suivant. Voir `actualisation.ts` pour les trois gardes.
   */
  const secondesRestantes = useActualisationAutomatique(
    autoActif && enLigne,
    rafraichir,
    busy || rafraichit,
    intervalleAuto,
  );

  // « R » relit l'onglet et les mesures, sauf pendant une saisie, une modale,
  // une ecriture ou une lecture deja en vol. Le bouton reste la reference pour
  // les personnes qui ne connaissent pas la touche.
  useRaccourciActualiser(rafraichir, !rafraichit && !busy && !demande && !aideOuverte);

  const modifierPhraseSecurite = useCallback(async () => {
    const changement = await demanderModificationPhraseSecurite();
    if (!changement || typeof changement === "string") return;
    try {
      const response = await fetchAvecReauthentification("/api/admin/security-phrase", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-admin-security-phrase": encoderPhraseSecurite(changement.anciennePhrase),
        },
        body: JSON.stringify({ phrase: changement.nouvellePhrase }),
      });
      const resultat = await response.json().catch(() => null) as { error?: unknown; code?: unknown } | null;
      if (estAnnulationStepUp(response)) return;
      if (!response.ok) {
        if (resultat?.code === CODE_PHRASE_SECURITE_INCORRECTE) {
          throw new Error("Le code actuel est incorrect.");
        }
        throw new Error(typeof resultat?.error === "string" ? resultat.error : "La phrase n’a pas pu être modifiée.");
      }
      ajouter("vert", "Votre code de sécurité a été modifié.");
    } catch (error) {
      ajouter("rouge", raisonDepuisErreur(error, "La phrase n’a pas pu être modifiée."));
    }
  }, [ajouter]);

  const configurerCodeSecurite = useCallback(async () => {
    const code = await demanderCreationCodeSecurite();
    if (!code) return;
    try {
      const response = await fetch("/api/admin/security-phrase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phrase: code }),
      });
      const resultat = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        throw new Error(typeof resultat?.error === "string" ? resultat.error : "Le code n’a pas pu être enregistré.");
      }
      ajouter("vert", "Votre code de sécurité personnel à 8 caractères est configuré.");
    } catch (error) {
      ajouter("rouge", raisonDepuisErreur(error, "Le code n’a pas pu être enregistré."));
    }
  }, [ajouter]);

/**
   * Un onglet qui disparait sous les doigts ne laisse pas l'ecran vide.
   *
   * L'onglet choisi peut etre celui de la facturation quand la section finit par
   * dire que les tables n'existent pas : il faut alors revenir a un onglet qui
   * existe, sinon le contenu reste vide et la navigation ne montre plus aucun
   * onglet actif.
   */

  // La garde porte sur `dashboard` et non sur une combinaison : c'est ce qui
  // permet a TypeScript de savoir que les donnees existent plus bas, sans
  // Nullable sur chaque acces.
  if (!dashboard) {
    if (charge && !expiree) {
      return (
        <main className="chargement-route" id="contenu" aria-busy="true">
          <ChargementConsole
            variante="plein"
            titre="Préparation de votre espace"
            description="Chargement sécurisé du centre de contrôle…"
          />
        </main>
      );
    }

    return (
      <main className="auth-shell" id="contenu">
        <section className="auth-card">
          <p className="eyebrow">MINDGRAPHIXSOLUTION · ESPACE PRIVÉ</p>
          <h1 className="auth-titre">Votre activité, au même endroit.</h1>
          <p className="muted" role="status">
            {expiree
              ? "Votre session a expiré. Demandez un nouveau lien pour reprendre là où vous en étiez."
              : erreurInitiale
                ? `Le centre de contrôle n’a pas pu être chargé : ${erreurInitiale}`
                : "Connexion requise."}
          </p>
          {erreurInitiale && !expiree ? (
            <button
              type="button"
              disabled={charge}
              onClick={() => {
                setCharge(true);
                void lire(["metrics"]).finally(() => setCharge(false));
              }}>
              {charge ? "Nouvelle tentative…" : "Réessayer"}
            </button>
          ) : null}
          {
            /* Le formulaire de connexion vit sur sa propre page : `/connexion`.
               Le dupliquer ici obligerait le composant a manipuler la session
               dans le navigateur, ce que le cookie `httpOnly` interdit. */
            <p className="stack">
              <a className="button-secondary" href="/connexion">Recevoir mon lien de connexion</a>
            </p>
          }
          <p className="auth-bas">Accès réservé à l’administrateur</p>
        </section>
      </main>
    );
  }

  /**
   * Un panneau n'est monte que si ses sections ont ete lues.
   *
   * Les sections sont lues une par onglet, a l'ouverture : au clic,
   * `dashboard.commerce` n'existe donc pas encore. Les quatre panneaux qui
   * lisaient leur section sans test faisaient `.lignes` ou `.map` sur
   * `undefined` — ce qui ne cassait pas le panneau mais TOUTE la console,
   * faute d'error boundary pour rattraper l'exception. Les onglets qui
   * fonctionnaient sont precisement ceux qui testent deja : `sites` demarre
   * charge, `agency` teste `offres ?`, `billing` teste `dashboard.billing`.
   *
   * Le test porte donc sur la condition de rendu, ce qui laisse les panneaux
   * intacts : ils continuent d'afficher un squelette pendant leur propre
   * relecture, comme ils le font deja.
   */
  // Porte sur les sections REELLEMENT lues pour ce role : un comptable sans
  // `support.view` n'a aucune section support lue (canal agence seul, lu par
  // sa propre route) — exiger leads/tickets ici le bloquait en chargement
  // perpetuel (every sur des sections jamais demandees).
  const pret = (onglet: Tab) => sectionsOnglet(onglet, role).every((section) => lues.has(section));

  /**
   * L'onglet ouvert attend encore ses sections.
   *
   * Sans cet etat, le clic sur un onglet non lu ne montait aucun panneau : le
   * titre changeait, le contenu restait vide, et la console semblait avoir
   * perdu la section demandee. La facturation garde son propre repli de
   * chargement, deja porte par son panneau.
   */
  const ongletEnAttente = onglet !== "home" && onglet !== "billing" && !pret(onglet);
  const ongletEnEchec = ongletEnAttente && echecOnglet === onglet && !rafraichit;
  const compteurs = compteursOnglets(
    mesures,
    dashboard.billing?.disponible ? dashboard.billing.factures_impayees_pagination.total : null,
    role,
  );
  // Le bouton de la feuille reprend la somme des compteurs : une file
  // d'attente dans un onglet hors champ reste visible depuis la barre basse.
  const enAttente = Object.values(compteurs);
  const totalEnAttente = enAttente.reduce((total, compteur) => total + (compteur?.valeur ?? 0), 0);
  const tonEnAttente = enAttente.some((compteur) => compteur?.ton === "rouge") ? "rouge" : "orange";

  // Chaque section peut manquer tant qu'elle n'a pas ete lue — et une reponse
  // partielle peut aussi omettre une section deja demandee. Ces replis locaux
  // garantissent que les panneaux recoivent toujours une liste et une page
  // valides, meme quand l'API ne renvoie rien pour cette cle.
  const espaces = {
    lignes: dashboard.tenants?.lignes ?? [],
    pagination: dashboard.tenants?.pagination ?? PAGE_VIDE,
    erreur: dashboard.tenants?.erreur,
  };
  const erreurCommerce =
    dashboard.commerce && "erreur" in dashboard.commerce && typeof dashboard.commerce.erreur === "string"
      ? dashboard.commerce.erreur
      : undefined;
  const sites = {
    lignes: dashboard.sites?.lignes ?? [],
    pagination: dashboard.sites?.pagination ?? PAGE_VIDE,
  };
  const erreurSites =
    dashboard.sites && "erreur" in dashboard.sites && typeof dashboard.sites.erreur === "string"
      ? dashboard.sites.erreur
      : undefined;
  const leads = {
    lignes: dashboard.leads?.lignes ?? [],
    pagination: dashboard.leads?.pagination ?? PAGE_VIDE,
  };
  const tickets = {
    lignes: dashboard.tickets?.lignes ?? [],
    pagination: dashboard.tickets?.pagination ?? PAGE_VIDE,
  };
  const erreurDevis =
    dashboard.leads && "erreur" in dashboard.leads && typeof dashboard.leads.erreur === "string"
      ? dashboard.leads.erreur
      : undefined;
  const erreurTickets =
    dashboard.tickets && "erreur" in dashboard.tickets && typeof dashboard.tickets.erreur === "string"
      ? dashboard.tickets.erreur
      : undefined;
  const annonces = dashboard.announcements ?? [];
  const facturation = dashboard.billing ?? null;
  // Onglet Synthèse : le panneau « Assistant personnel » n'existe que pour le
  // compte propriétaire ; pour tous les autres admins, il ne rend rien.
  const proprietaire = dashboard.admin_compte_proprietaire;
  // Un onglet dont les sections n'ont pas ete lues affiche un squelette, pas un
  // tableau vide : une liste sans ligne se lit comme un resultat, pas comme une
  // lecture en cours.
  const chargement = rafraichit && sectionsOuvertes().length > 0;

  return (
    <main
      className="dashboard"
      id="contenu"
      tabIndex={-1}
      role="main"
      data-liaison={enLigne ? "en-ligne" : "hors-ligne"}
      data-navigation-repliee={navigationRepliee ? "true" : undefined}>
      <DialoguePhraseSecurite ownerAccount={dashboard.admin_compte_proprietaire} />
      <div className="cockpit-progression" aria-hidden="true">
        <span style={{ width: `${progressionDefilement * 100}%` }} />
      </div>
      {feuilleSections ? (
        <div
          className={styles.voileSections}
          aria-hidden="true"
          onClick={() => {
            setFeuilleSections(false);
            boutonSectionsRef.current?.focus();
          }}
        />
      ) : null}
      <aside
        className={styles.navigationConsole}
        role={feuilleSections ? "dialog" : undefined}
        aria-modal={feuilleSections || undefined}
        aria-label="Navigation principale du centre de contrôle"
        data-repliee={navigationRepliee ? "true" : undefined}
        data-sections-ouvertes={feuilleSections ? "true" : undefined}>
        <div className={styles.marqueConsole}>
          <Image
            src="/images/logo-mark.png"
            alt=""
            width={368}
            height={400}
            priority
            className={styles.logoConsole}
            aria-hidden="true"
          />
          <Image
            src="/images/logo-mark-clair.png"
            alt=""
            width={368}
            height={400}
            priority
            className={styles.logoConsoleClair}
            aria-hidden="true"
          />
          <div>
            <strong>Mind Graphix Solution</strong>
          </div>
        </div>
        <button
          ref={boutonSectionsRef}
          type="button"
          className={styles.boutonSections}
          aria-expanded={feuilleSections}
          aria-controls="navigation-sections"
          title={feuilleSections ? "Fermer la liste des sections" : "Toutes les sections"}
          onClick={() => setFeuilleSections((ouverte) => !ouverte)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            {feuilleSections ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
          <span className="visually-hidden">
            {feuilleSections ? "Fermer la liste des sections" : "Toutes les sections"}
            {!feuilleSections && totalEnAttente > 0 ? `, ${totalEnAttente} en attente` : ""}
          </span>
          {!feuilleSections && totalEnAttente > 0 ? (
            <span className={styles.compteurOnglet} data-ton={tonEnAttente} aria-hidden="true">
              {totalEnAttente > 99 ? "99+" : totalEnAttente}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          className={styles.boutonReductionNavigation}
          aria-pressed={navigationRepliee}
          aria-label="Navigation compacte"
          title={navigationRepliee ? "Étendre la navigation" : "Réduire la navigation"}
          onClick={() => setNavigationRepliee((repliee) => !repliee)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            {navigationRepliee ? <path d="m9 18 6-6-6-6" /> : <path d="m15 18-6-6 6-6" />}
          </svg>
        </button>
        <div className={styles.navigationScroll} id="navigation-sections">
          <NavigationOnglets
            onglet={onglet}
            facturation={etatFacturation}
            role={role}
            compteurs={compteurs}
            toutesLesSousEntrees={feuilleSections}
            navigationRepliee={navigationRepliee}
            onChange={(cible) => {
              setFeuilleSections(false);
              naviguerVersOnglet(cible);
            }}
          />
        </div>
      </aside>
      <div className={styles.zoneConsole} inert={feuilleSections}>
      {/*
        Le bandeau reste dans le flux normal : coller ensemble le titre, la
        recherche et les onglets masquait le debut du contenu en defilant.
      */}
      <div className={`${styles.enteteConsole}${enteteOmbre ? ` ${styles.enteteConsoleOmbre}` : ""}`}>
        <BandeauExpiration
          derniereActiviteMs={derniereActiviteMs}
          debutSessionMs={debutSessionMs}
          onResterConnecte={() => void lire(["metrics"])}
        />
        <header className={styles.topbar}>
          {/* Le titre de page vit dans le panneau de contenu : le bandeau ne le
              repete pas. Ce h1 garde la page nommee pour les lecteurs d'ecran. */}
          <h1 className="visually-hidden">{libelleOnglet}</h1>
          <div className={styles.topbarFilAriane}>
            <FilAriane elements={filAriane} />
          </div>
          {peutRechercherGlobalement ? (
            <div
              className={styles.topbarRecherche}
              data-champ-recherche={CHAMP_RECHERCHE_GLOBALE}>
              <div className={styles.barreRecherche}>
                <AdminRecherche role={role} onOuvrir={ouvrirDepuisRecherche} raccourci={false} />
                {/* Decoratif : Ctrl/Cmd+K focus ce champ de recherche ; la
                    palette de commandes est Ctrl/Cmd+Maj+K, pas ce chip. */}
                <kbd className={styles.raccourciPalette} aria-hidden="true">Ctrl&nbsp;K</kbd>
              </div>
            </div>
          ) : null}
          <div className={styles.accountActions}>
            {busy && (
              <span className={styles.etatAction}>
                <ChargementConsole variante="mini" titre="Actualisation" />
              </span>
            )}
            <BarreSanteGlobale onOuvrirSante={ouvrirSante} />
            {/* Une vue enregistree s'ouvre comme un onglet choisi : meme
                historique, meme focus sur le panneau. Un fragment perime ne
                deplace rien. */}
            <GestionnaireVues
              ongletCourant={onglet}
              nomOnglet={libelleOnglet}
              onOuvrir={(cibleOnglet, hash) => {
                const cible = ongletDepuisFragment(hash || `#${cibleOnglet}`);
                if (cible) naviguerVersOnglet(cible);
              }}
            />
            <CentreNotifications
              onNavigate={naviguerVersOnglet}
              onNonLuesChange={recevoirNonLues}
              onOuvrirCible={ouvrirCibleAlerte}
            />
            <MenuOptions
              theme={theme}
              densite={densite}
              pleinEcran={pleinEcran}
              sonActif={sonActif}
              onPalette={() => setPaletteOuverte(true)}
              onPleinEcran={basculerPleinEcran}
              onSon={basculerSon}
              onImprimer={() => window.print()}
              onCopierLien={() => void copierLien()}
              onTheme={() => setTheme((valeur) => (valeur === "dark" ? "light" : "dark"))}
              onDensite={() => setDensite((valeur) => (valeur === "confort" ? "compact" : "confort"))}
              onAide={basculerAide}
            />
            <MenuCompte
              email={dashboard.admin_email}
              onDeconnexion={deconnexion}
              onConfigurerCode={configurerCodeSecurite}
              onModifierPhrase={modifierPhraseSecurite}
              peutVoirConnexions={
                roleAutorisePermission(role, "development.view") &&
                (roleAutorisePermission(role, "github.view") || roleAutorisePermission(role, "vercel.view"))
              }
              afficherGithub={roleAutorisePermission(role, "github.view")}
              afficherVercel={roleAutorisePermission(role, "vercel.view")}
              occupe={busy}
            />
          </div>
        </header>

        <div className={styles.barreOutils}>
          <div className={styles.actionsOutils}>
            <Bouton
              variante="secondary"
              title="Relire les mesures et cet onglet (R)"
              aria-keyshortcuts="r"
              onClick={rafraichir}
              desactive={actualisationEnCours}>
              {actualisationEnCours ? "Actualisation…" : "Actualiser"}
            </Bouton>
            {/*
              La bascule et sa cadence forment un seul controle : « Auto (60 s) »
              a cote d'un menu « 60 s » disait deux fois la meme chose, et ne
              disait pas si la relecture etait armee. Le bouton porte l'etat
              (et le compte a rebours), le menu porte la cadence.
            */}
            <div className={styles.groupeAuto} role="group" aria-label="Actualisation automatique" data-actif={autoActif}>
              <Bouton
                variante="secondary"
                className={autoActif ? styles.basculeActive : ""}
                aria-pressed={autoActif}
                title={`Relit les mesures et l'onglet ouvert toutes les ${intervalleAuto} secondes. En pause tant que cet écran n'est pas visible, et pendant une écriture.`}
                onClick={() => setAutoActif((valeur) => !valeur)}>
                <span className={styles.temoinAuto} aria-hidden="true" />
                {autoActif ? (enLigne ? `Auto · ${secondesRestantes} s` : "Auto · en pause") : "Auto"}
              </Bouton>
              <select
                aria-label="Cadence d'actualisation automatique"
                value={intervalleAuto}
                onChange={(e) => changerIntervalleAuto(Number(e.target.value) as IntervalleAuto)}
                className={styles.cadence}>
                {INTERVALLES_AUTO_DISPONIBLES.map((cadence) => (
                  <option key={cadence} value={cadence}>{cadence < 60 ? `${cadence} s` : `${cadence / 60} min`}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.contenuConsole}>
      {!enLigne && (
        <p className="notice warning" role="alert">
          Hors ligne : la console ne peut pas relire la plateforme. Les données affichées peuvent être
          anciennes ; l’onglet ouvert sera relu dès le retour de la connexion.
        </p>
      )}

      {ongletEnAttente && (
        <PanneauOnglet id={onglet} occupe={!ongletEnEchec}>
          {ongletEnEchec ? (
            <div role="alert">
              <EtatVide
                icone={
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.3 4.2 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
                    <path d="M12 9.5v4M12 17h.01" />
                  </svg>
                }
                titre="Cette section n’a pas pu être ouverte."
                description={erreurInitiale ?? "La lecture des données de cet onglet n’a pas abouti."}>
                <Bouton variante="secondary" onClick={reessayerOnglet} desactive={!enLigne}>
                  {enLigne ? "Réessayer" : "Hors ligne"}
                </Bouton>
              </EtatVide>
            </div>
          ) : (
            <ChargementConsole
              variante="compact"
              titre="Ouverture de la section"
              description="Lecture des données de cet onglet…"
            />
          )}
        </PanneauOnglet>
      )}

      {/*
        L'avertissement ne s'affiche qu'une fois la section lue, pas avant.
        Les sections sont demandees a l'ouverture de leur onglet : tant que
        l'onglet « Facturation » n'a pas ete ouvert, `billing_configured` est
        `undefined` — la section n'a pas repondu, elle n'est pas en panne.
        Tester la valeur seule affichait donc « pas encore paramétrés » en
        permanence, sur une base entierement configuree, et pour cause.
        L'onglet reste visible pendant la lecture (voir `ongletsVisibles`) :
        c'est cet avertissement-la qui etait incoherent avec cette regle.
      */}
      {dashboard.billing_configured === false && (
        <p className="notice warning">
          Les données de facturation ne sont pas disponibles. Vérifiez la configuration dans « Argent ».
        </p>
      )}
      {espaces.erreur ? (
        <p className="notice warning" role="alert">
          {espaces.erreur}{" "}
          <Bouton variante="text" desactive={rafraichit} onClick={rafraichir}>
            Réessayer
          </Bouton>
        </p>
      ) : null}

      {onglet === "home" && (
        <PanneauOnglet id="home" occupe={false}>
          <AccueilConsole
            destinations={visibles}
            role={role}
            mesures={mesures}
            facturation={facturation}
            facturationLue={lues.has("billing")}
            actualisation={rafraichit}
            onNaviguer={naviguerVersOnglet}
            onReessayer={rafraichir}
            onFiltrerSites={filtrerSitesEtOuvrir}
            onOuvrirSupport={(vue) => {
              // Meme remise a zero que `filtrerSitesEtOuvrir` : la mesure
              // compte toute la file, un filtre oublie donnerait une liste
              // qui ne correspond plus au chiffre clique.
              patcherDemandes(
                vue === "tickets" ? "tickets" : "leads",
                vue === "tickets" ? FILTRES_DEMANDES_DEFAUT.tickets : FILTRES_DEMANDES_DEFAUT.leads,
              );
              naviguerVersOnglet("support", vue);
            }}
            onOuvrirAttenteReponse={() => {
              setDemandeAgenceRechercheId(null);
              setDemandeAgenceAttenteNonce((valeur) => valeur + 1);
              naviguerVersOnglet("support", "agence");
            }}
            onVoirFacturesImpayees={() => allerSection("billing", "factures-impayees")}
            onExporterRapport={exporterRapportSante}
            onOuvrirFicheSite={(siteId, nom) =>
              ouvrirCibleAlerte({ famille: "site", id: siteId, libelle: nom })}
          />
        </PanneauOnglet>
      )}

      {onglet === "resume" && (
        <PanneauOnglet id="resume" occupe={false}>
          {proprietaire ? <PanneauAssistantProprietaire /> : null}
          {/* Sans l'assistant du proprietaire (h2), la synthese ouvrirait la page
              sur un h3 : le h1 cache sauterait un niveau. */}
          {!proprietaire && <h2 className="visually-hidden">Clients en ligne</h2>}
          <PanneauResumeExecutif />
        </PanneauOnglet>
      )}

      {onglet === "guide" && (
        <PanneauOnglet id="guide" occupe={false}>
          <GuideCentreControle destinations={visibles} role={role} onNaviguer={naviguerVersOnglet} />
        </PanneauOnglet>
      )}

      {onglet === "sites" && pret(onglet) && (
        <PanneauOnglet id={onglet} occupe={rafraichit} onReessayer={() => void lire(["sites"])}>
          <PanneauSites
            sites={sites.lignes}
            siteRechercheId={siteRechercheId}
            sectionSiteRecherche={sectionSiteRecherche}
            onSiteRechercheOuvert={() => setSiteRechercheId(null)}
            espaceRechercheId={espaceRechercheId}
            onEspaceRechercheOuvert={() => setEspaceRechercheId(null)}
            pagination={sites.pagination}
            filtres={filtresSites}
            onFiltres={patcherSites}
            erreurSites={erreurSites}
            onReessayerSites={() => void lire(["sites"])}
            onSynchronisqueSites={() => void lire(["sites"])}
            onLiaisonMiseAJour={() => void lire(["sites"])}
            espaces={espaces.lignes}
            paginationEspaces={espaces.pagination}
            filtresEspaces={filtresEspaces}
            onFiltresEspaces={patcherEspaces}
            erreurEspaces={espaces.erreur}
            onReessayerEspaces={() => void lire(["tenants"])}
            busy={busy || rafraichit}
            role={role}
            chargement={chargement}
            onRenommer={(site, name) =>
              ecrireSimple("PATCH", { kind: "site", id: site.id, name }, sectionsDe({ kind: "site" }), `« ${name} » renommé.`)
            }
            onAdresse={(site, url) =>
              ecrireSimple(
                "PATCH",
                { kind: "site", id: site.id, url },
                sectionsDe({ kind: "site" }),
                url
                  ? `Adresse de « ${site.name} » modifiée. La vérification de joignabilité reprend sur la nouvelle adresse ; l’état affiché se mettra à jour.`
                  : site.domain_expires_at
                    ? `Adresse de « ${site.name} » effacée. Son échéance a aussi été retirée.`
                    : `Adresse de « ${site.name} » effacée.`,
              )
            }
            onExpirationDomaine={(site, date) =>
              ecrireSimple(
                "PATCH",
                { kind: "site", id: site.id, domain_expires_at: date },
                sectionsDe({ kind: "site" }),
                date
                  ? `Échéance du domaine de « ${site.name} » enregistrée.`
                  : `Suivi d’échéance retiré pour « ${site.name} ».`,
              )
            }
            onRenouvelerCles={renouvelerCles}
            onCreerProjet={creerProjet}
            onChangerArchive={changerArchiveSite}
            onSupprimerSite={supprimerSite}
            onSupprimerEspace={supprimerEspaceClient}
            onNavigate={naviguerVersOnglet}
            onStatutEspace={async (espace, statut, motif, commentaire) => {
              const ok = await ecrireSimple(
                "PATCH",
                { kind: "tenant", id: espace.id, status: statut, ...(motif ? { raison: motif } : {}), ...(commentaire ? { commentaire } : {}) },
                sectionsDe({ kind: "tenant" }),
                statut === "suspended"
                  ? espace.status === "suspended"
                    ? `Les liens publics de « ${espace.name} » sont sécurisés ; l’espace reste suspendu.`
                    : `Espace « ${espace.name} » suspendu.`
                  : `Espace « ${espace.name} » réactivé.`,
              );
              // Echec partiel (503) : le serveur peut avoir change le statut
              // malgre l'echec nomme par site. Sans relecture, l'ecran
              // continuerait d'afficher l'ancien etat et le mauvais bouton.
              if (!ok) void lire(sectionsDe({ kind: "tenant" }));
              return ok;
            }}
            confirmer={demander}
          />
        </PanneauOnglet>
      )}

      {onglet === "realisations" && (
        <PanneauOnglet id="realisations" occupe={false}>
          <PanneauRealisations relecture={relecturePanneau} onNavigate={naviguerVersOnglet} />
        </PanneauOnglet>
      )}

      {/*
        Les clients lisent leur propre route (`/api/admin/clients`), comme le
        journal et les propositions : aucune section de `/api/admin` a demander.
        L'onglet lui-meme est garde par `clients.view` dans la navigation.
      */}
      {onglet === "clients" && (
        <PanneauOnglet id="clients" occupe={false}>
          <PanneauClients clientCible={clientCible} onOuvrirDossier={ouvrirDossier} relecture={relecturePanneau} />
        </PanneauOnglet>
      )}

      {onglet === "development" && pret(onglet) && (
        <PanneauOnglet id={onglet} occupe={false}>
          <PanneauDeveloppement
            canEdit={
              roleAutorisePermission(role, "development.edit") &&
              roleAutorisePermission(role, "github.manage")
            }
            canMerge={roleAutorisePermission(role, "production.deploy")}
            canManageSites={roleAutorisePermission(role, "sites.manage")}
            canProvisionSites={
              roleAutorisePermission(role, "sites.provision") &&
              roleAutorisePermission(role, "secrets.manage")
            }
            onChangerArchive={changerArchiveSite}
            confirmer={demander}
            canViewSysteme={roleAutorisePermission(role, "security.view")}
            canViewSauvegardes={roleAutorisePermission(role, "platform_admins.manage")}
            canManageOpenRouter={roleAutorisePermission(role, "platform_admins.manage")}
          />
        </PanneauOnglet>
      )}

      {onglet === "commerce" && pret("commerce") && (
        <PanneauOnglet id="commerce" occupe={rafraichit}>
          <PanneauCommerce
            boutiques={dashboard.commerce?.lignes ?? []}
            espaces={espaces.lignes}
            pagination={dashboard.commerce?.pagination ?? espaces.pagination}
            filtres={filtresEspaces}
            onFiltres={patcherEspaces}
            chargement={chargement}
            busy={busy || rafraichit}
            erreurLecture={erreurCommerce}
            erreurEspaces={espaces.erreur}
            onReessayer={() => void lire(["commerce"])}
            onReessayerEspaces={() => void lire(["tenants"])}
          />
        </PanneauOnglet>
      )}

      {onglet === "client_activity" && (
        <PanneauOnglet id="client_activity" occupe={false}>
          <AdminActiviteClients termeRecherche={termeActiviteRecherche} relecture={relecturePanneau} />
        </PanneauOnglet>
      )}

      {onglet === "security" && (
        <PanneauOnglet id="security" occupe={false}>
          <AdminSecurite
            relecture={relectureSecurite}
            onChargementChange={setSecuriteEnCours}
            confirmer={demander}
          />
        </PanneauOnglet>
      )}

      {onglet === "support" && pret("support") && (
        <PanneauOnglet id="support" occupe={rafraichit}>
          <PanneauDemandes
            role={role}
            devis={leads.lignes}
            tickets={tickets.lignes}
            espaces={espaces.lignes}
            devisPagination={leads.pagination}
            ticketsPagination={tickets.pagination}
            openLeads={mesures?.open_leads ?? null}
            openTickets={mesures?.open_tickets ?? null}
            chargement={chargement}
            erreurDevis={erreurDevis}
            erreurTickets={erreurTickets}
            onReessayerDevis={() => void lire(["leads"])}
            onReessayerTickets={() => void lire(["tickets"])}
            filtresDevis={filtresDemandes.leads}
            filtresTickets={filtresDemandes.tickets}
            onFiltresDevis={(patch) => patcherDemandes("leads", patch)}
            onFiltresTickets={(patch) => patcherDemandes("tickets", patch)}
            selectionRecherche={selectionDemandeRecherche}
            onEffacerSelectionRecherche={() => setSelectionDemandeRecherche(null)}
            demandeAgenceRechercheId={demandeAgenceRechercheId}
            clientAttendReponseNonce={demandeAgenceAttenteNonce}
            attenteReponseAgence={lireCompteurAttenteReponse(mesures)}
            onMessagesActualises={() => void lire(["metrics"])}
            peutGererAgence={roleAutorisePermission(dashboard.admin_role, "agency.manage")}
            peutGererSuivi={roleAutorisePermission(dashboard.admin_role, "dossier_tracking.manage")}
            onDevisAgenceCree={(devisId) => {
              setDemandeAgenceRechercheId(null);
              setDevisAgenceAOuvrir(devisId);
              naviguerVersOnglet("agency");
            }}
            busy={busy}
            onStatutDevis={(devis, statut) =>
              ecrireSimple(
                "PATCH",
                { kind: "lead", id: devis.id, status: statut },
                sectionsDe({ kind: "lead" }),
                statut === devis.status
                  ? `Dernier suivi de la demande de ${devis.name} enregistré.`
                  : `Statut de la demande de ${devis.name} mis à jour.`,
              )
            }
            onStatutTicket={(ticket, statut) =>
              ecrireSimple(
                "PATCH",
                { kind: "ticket", id: ticket.id, status: statut },
                sectionsDe({ kind: "ticket" }),
                `Ticket « ${ticket.subject} » passé à « ${statut} ».`,
              )
            }
            onModifierTicket={(ticket, priority, assignedTo) =>
              ecrireSimple(
                "PATCH",
                { kind: "ticket", id: ticket.id, priority, assigned_to: assignedTo },
                sectionsDe({ kind: "ticket" }),
                `Priorité et attribution du ticket « ${ticket.subject} » enregistrées.`,
              )
            }
            onConvertir={async (devis, tenantId) => {
              const resultat = await ecrire("POST", {
                lead_id: devis.id,
                tenant_id: tenantId,
              }, ["leads", "metrics"], "/api/admin/leads/convert");
              if (!resultat.ok) return false;
              ajouter(
                resultat.rafraichie ? "vert" : "orange",
                resultat.rafraichie
                  ? `La demande de ${devis.name} a été transférée à l’agence. Émettez un devis puis enregistrez son acceptation pour créer le contrat.`
                  : `La demande de ${devis.name} a été transférée, mais la liste n’a pas pu être actualisée. Utilisez « Actualiser » pour vérifier.`,
              );
              // La demande agence creee (`request_id` du relais, relu tel
              // quel) s'epingle comme celle d'une alerte ou d'une recherche :
              // l'operateur arrive sur la carte creee, pas sur un toast seul.
              const demandeCreeeId = typeof resultat.corps?.request_id === "string" ? resultat.corps.request_id : null;
              if (demandeCreeeId) {
                setDemandeAgenceRechercheId(demandeCreeeId);
                naviguerVersOnglet("support", "agence");
              }
              return true;
            }}
            onArchiverDevis={(devis, archive) =>
              ecrireSimple(
                "PATCH",
                { kind: "lead", id: devis.id, archived: archive },
                sectionsDe({ kind: "lead" }),
                archive
                  ? `Demande de ${devis.name} archivée.`
                  : `Demande de ${devis.name} restaurée.`,
              )
            }
            onSupprimerDevis={(devis) =>
              ecrireSimple(
                "DELETE",
                { kind: "lead", id: devis.id },
                sectionsDe({ kind: "lead" }),
                `Demande de ${devis.name} supprimée.`,
              )
            }
            onArchiverTicket={(ticket, archive) =>
              ecrireSimple(
                "PATCH",
                { kind: "ticket", id: ticket.id, archived: archive },
                sectionsDe({ kind: "ticket" }),
                archive
                  ? `Ticket « ${ticket.subject} » archivé.`
                  : `Ticket « ${ticket.subject} » restauré.`,
              )
            }
            onSupprimerTicket={(ticket) =>
              ecrireSimple(
                "DELETE",
                { kind: "ticket", id: ticket.id },
                sectionsDe({ kind: "ticket" }),
                `Ticket « ${ticket.subject} » supprimé.`,
              )
            }
            onPageDevis={(page, taille) => pageDemandes("leads", page, taille)}
            onPageTickets={(page, taille) => pageDemandes("tickets", page, taille)}
            confirmer={demander}
            vueInitiale={vueSupport}
          />
        </PanneauOnglet>
      )}

      {onglet === "announcements" && pret("announcements") && (
        <PanneauOnglet id="announcements" occupe={rafraichit}>
          <PanneauAnnonces
            annonces={annonces}
            chargement={chargement}
            busy={busy}
            relecture={rafraichit}
            erreurLecture={erreurAnnonces}
            onReessayer={() => void lire(["announcements"])}
            peutGerer={roleAutorisePermission(dashboard.admin_role, "announcements.manage")}
            confirmer={demander}
          />
        </PanneauOnglet>
      )}

      {onglet === "vitrine" && pret("vitrine") && (
        <PanneauOnglet id="vitrine" occupe={rafraichit}>
          <AdminVitrine
            confirmer={demander}
            peutGerer={roleAutorisePermission(dashboard.admin_role, "agency.manage")}
            relecture={relecturePanneau}
          />
        </PanneauOnglet>
      )}

      {onglet === "agency" && pret("agency") && (
        <PanneauOnglet id="agency" occupe={rafraichit}>
          <AdminAgencyPanel
            offres={dashboard.offres}
            busy={busy || rafraichit}
            relecture={rafraichit}
            onReessayer={() => void lire(["offres"])}
            onAction={(methode, corps) => ecrireSimple(methode, corps, sectionsDe(corps))}
            onMessage={(texte) => ajouter("neutre", texte)}
            confirmer={demander}
            peutGerer={roleAutorisePermission(dashboard.admin_role, "agency.manage")}
            peutFacturer={roleAutorisePermission(dashboard.admin_role, "billing.manage")}
            peutGererSuivi={roleAutorisePermission(dashboard.admin_role, "dossier_tracking.manage")}
            devisAOuvrirExterne={devisAgenceAOuvrir}
          />
        </PanneauOnglet>
      )}

      {/*
        L'onglet se rend meme quand la section n'est pas encore revenue : le
        panneau affiche alors son seul etat possible — « chargement ». Le
        retirer laisserait un panneau vide sous un onglet actif, ce qui se lit
        comme une panne de la facturation plutot que comme une lecture en cours.
      */}
      {onglet === "billing" && (
        <PanneauOnglet id="billing" occupe={rafraichit}>
          <PanneauFacturation
            facturation={facturation ?? null}
            espaces={espaces.lignes}
            pagination={espaces.pagination}
            espacesLus={lues.has("tenants")}
            erreurEspaces={espaces.erreur}
            filtres={filtresEspaces}
            onFiltres={patcherEspaces}
            busy={busy || rafraichit}
            peutGerer={roleAutorisePermission(dashboard.admin_role, "billing.manage")}
            erreurLecture={
              echecOnglet === "billing" && !rafraichit
                ? erreurInitiale ?? "La lecture des données de facturation n’a pas abouti."
                : null
            }
            chargement={chargement}
            onReessayerEspaces={() => void lire(["tenants"])}
            onReessayer={() => void lire(["billing"])}
            onAction={(corps) => ecrireSimple(methodeDe(corps), corps, sectionsDe(corps))}
            onActionCorps={(corps) => ecrire(methodeDe(corps), corps, sectionsDe(corps))}
            factureEpinglee={factureRechercheEpinglee}
          />
        </PanneauOnglet>
      )}

      {onglet === "admins" && pret("admins") && (
        <PanneauOnglet id="admins" occupe={rafraichit}>
          <PanneauAdmins
            espaces={espaces.lignes}
            pagination={espaces.pagination}
            filtres={filtresEspaces}
            onFiltres={patcherEspaces}
            adminEmail={dashboard.admin_email}
            chargement={chargement}
            busy={busy}
            onNomme={async (tenantId, email, role) => {
              const resultat = await ecrire(
                "POST",
                { kind: "site_admin", tenant_id: tenantId, email, role },
                sectionsDe({ kind: "site_admin" }),
              );
              if (!resultat.ok) return false;

              const invitationEnvoyee = resultat.corps?.invitation_envoyee === true;
              const avertissement =
                typeof resultat.corps?.invitation_avertissement === "string"
                  ? resultat.corps.invitation_avertissement
                  : "L’envoi du lien n’a pas été confirmé.";
              const message = invitationEnvoyee
                ? `${email} a été nommé sur cet espace. Le lien de connexion a été envoyé par e-mail.`
                : `${email} a été nommé sur cet espace.${avertissement ? ` ${avertissement}` : ""}`;
              ajouter(
                resultat.rafraichie && invitationEnvoyee ? "vert" : "orange",
                resultat.rafraichie
                  ? message
                  : `${message} L’affichage n’a pas pu être actualisé ; utilisez « Actualiser » pour vérifier les données.`,
              );
              return true;
            }}
            onCreateTenant={async (nom, slug) => {
              const resultat = await ecrire("POST", { nom, slug }, sectionsDe({ kind: "tenant" }), "/api/admin/tenants");
              if (!resultat.ok) return false;
              ajouter("vert", `L’espace client « ${nom} » a été créé dans MGS. Votre compte en est le propriétaire initial.`);
              return true;
            }}
            onInvite={async (tenantId, email, role) => {
              const resultat = await ecrire(
                "POST",
                { tenant_id: tenantId, email, role },
                sectionsDe({ kind: "site_admin" }),
                "/api/admin/membres/inviter",
              );
              if (!resultat.ok) return false;

              const expiration =
                typeof resultat.corps?.expire_le === "string"
                  ? new Date(resultat.corps.expire_le).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })
                  : null;
              ajouter(
                "vert",
                `Invitation envoyée à ${email}. Le lien est à usage unique${expiration ? ` et valable jusqu’au ${expiration}` : ""} ; l’accès sera créé quand la personne l’ouvrira.`,
              );
              return true;
            }}
            onRetire={(membre) =>
              ecrire(
                "POST",
                { tenant_id: membre.tenant_id, user_id: membre.user_id },
                sectionsDe({ kind: "site_admin" }),
                "/api/admin/membres/retirer",
              ).then((resultat) => {
                if (!resultat.ok) return false;
                ajouter(
                  resultat.rafraichie ? "vert" : "orange",
                  resultat.rafraichie
                    ? `${membre.email ?? "Cette personne"} a été retirée de l’espace.`
                    : `${membre.email ?? "Cette personne"} a été retirée de l’espace. L’affichage n’a pas pu être actualisé ; utilisez « Actualiser » pour vérifier les données.`,
                );
                return true;
              })
            }
            confirmer={demander}
          />
        </PanneauOnglet>
      )}

      {/*
        Le journal et le registre ne demandent AUCUNE section a `/api/admin` :
        ils ont leur propre route et leur propre pagination. Les inscrire dans
        `SECTIONS_PAR_ONGLET` les ferait relire la plateforme entiere pour
        ouvrir un panneau qui ne s'en sert pas.
      */}
      {onglet === "journal" && (
        <PanneauOnglet id="journal" occupe={false}>
          <AdminJournal relecture={relecturePanneau} />
        </PanneauOnglet>
      )}

      {onglet === "registre" && (
        <PanneauOnglet id="registre" occupe={false}>
          <OngletsPlateforme relecture={relecturePanneau} />
        </PanneauOnglet>
      )}

      {/*
        Lu sur sa propre route, comme le registre et le journal : la relecture
        ne demande aucune section a `/api/admin`.
      */}
      {onglet === "propositions" && (
        <PanneauOnglet id="propositions" occupe={false}>
          <PanneauPropositions relecture={relecturePanneau} />
        </PanneauOnglet>
      )}

      {/*
        La boite vit HORS des panneaux : elle est posee par un panneau, mais elle
        doit survivre au changement d'onglet — une confirmation qui disparaitrait
        au clic suivant annulerait silencieusement l'action qu'on etait en train de
        confirmer. Elle rend aussi le focus au declencheur, qui existe encore pour
        cette raison.
      */}
      <Confirmation
        ouvert={demande !== null}
        titre={demande?.titre ?? ""}
        description={demande?.description}
        saisieRequise={demande?.saisieRequise}
        options={demande?.options}
        selectMotif={demande?.selectMotif}
        apercu={demande?.apercu}
        libelleConfirmer={demande?.libelleConfirmer}
        ton={demande?.ton}
        enCours={enCours}
        onConfirmer={(options, motif, commentaire) => void confirmer(options, motif, commentaire)}
        onAnnuler={fermer}
      />

      <AideRaccourcis ouvert={aideOuverte} onFermer={fermerAide} />
      <PaletteCommandes commandes={commandesPalette} ouvert={paletteOuverte} onFermer={() => setPaletteOuverte(false)} />

      {retourHautVisible && (
        <button
          type="button"
          className={`ui-bouton-fantome ${styles.retourHaut}`}
          onClick={() => window.scrollTo({ top: 0, behavior: comportementDefilement() })}
          aria-label="Retour en haut de la page">
          ↑ Haut
        </button>
      )}

      </div>
      </div>
    </main>
  );
}
