/**
 * Onglet « Messages » : l'inbox unifiee des trois canaux clients.
 *
 * ---------------------------------------------------------------------------
 * LA SITUATION, ET CE QU'ON PEUT EN FAIRE
 * ---------------------------------------------------------------------------
 * Les demandes d'agence (conversation avec reponse inline, `AdminAgencyRequests`
 * charge en dynamique), les devis du site vitrine et les tickets clients
 * vivent au meme endroit, avec une bascule explicite par canal. Chaque canal
 * reste garde par son droit propre : sans `agency.view`, les demandes
 * d'agence n'existent pas ici ; sans `support.view`, seuls ces demandes sont
 * montrees (les sections leads/tickets ne sont meme pas demandees).
 *
 * Les deux files support sont paginees cote serveur avec un total exact, et
 * leurs filtres aussi : « Devis » filtre sur le statut, « Tickets » sur le
 * statut, la priorite et le responsable, et la recherche des deux portent sur
 * TOUTE la file (nom, coordonnees, contenu), pas sur la page affichee. Seul
 * « Site client » reste un filtre de confort sur la page, et il le dit.
 *
 * Pour les devis et les tickets, la reponse reste externe (messagerie) : elle
 * est assumee visiblement, bouton « Ecrire au client » portant l'adresse —
 * plus de `mailto:` nu cache sur un nom.
 */

import { Bouton, ChampRecherche, ChargementConsole, EtatVide, Pagination, Squelette } from "@/components/ui";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";

import {
  roleAutoriseSuppressionDevis,
  roleAutoriseSuppressionTicket,
} from "@/lib/admin-ticket-policy";
import {
  roleAutorisePermission,
  type NiveauAdministration,
} from "@/lib/permissions-administration";

import styles from "../admin-dashboard.module.css";
import stylesMessagerie from "./panneau-demandes.module.css";
import { compter, displayDate, displayRelatif, espaceEstActif, LIBELLES_ROLES, nombre } from "./affichage";
import { BarreFiltres, EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { exporterListeCsv } from "./export-csv";
import {
  bornerRecherche,
  libelleOnglet,
  lireCompteurMessagesEnAttente,
  surtitreOnglet,
  ETIQUETTE_CATEGORIE_TICKET,
  ETIQUETTE_STATUT_DEVIS,
  ETIQUETTE_STATUT_TICKET,
  PAGE_VIDE,
  TAILLES_PAGE_DEMANDES,
  type FiltresDevis,
  type FiltresTickets,
  type Lead,
  type Page,
  type Ticket,
  type ClientTenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { MESSAGE_SESSION_EXPIREE } from "./step-up";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

/**
 * Le canal « Demandes », charge a la demande comme les panneaux.
 *
 * Il ne doit pas arriver dans le chunk de l'inbox support : il ne se monte
 * que lorsque l'onglet Messages s'ouvre, et seulement pour les roles qui ont
 * `agency.view` (le rendu conditionnel plus bas decide).
 */
const AdminAgencyRequests = dynamic(
  () => import("../admin-agency-requests").then((module) => module.AdminAgencyRequests),
  {
    ssr: false,
    loading: () => <ChargementConsole variante="panneau" titre="Ouverture des demandes d’agence…" />,
  },
);

/** La vue de l'inbox : un seul canal a la fois, jamais empile. */
type VueInbox = "demandes" | "tickets" | "agence";

function ResumeFile({
  total,
  ouvertes,
  libelleTotal,
  chargement,
  filtrees = false,
}: {
  total: number;
  ouvertes: number | null;
  libelleTotal: string;
  chargement: boolean;
  /** Les filtres de la file sont actifs : le compte ne decrit plus la file entiere. */
  filtrees?: boolean;
}) {
  return (
    <div className={styles.enteteFile}>
      {chargement ? (
        <Squelette lignes={1} />
      ) : (
        <p className="muted" role="status">
          <strong>{nombre(total)}</strong> {libelleTotal}
          {filtrees ? " avec ces filtres" : " au total"}
          {ouvertes === null ? "." : <> ; <strong>{nombre(ouvertes)}</strong> en attente.</>}
        </p>
      )}
    </div>
  );
}

type PageEspacesSelection = { lignes: ClientTenant[]; pagination: Page };

export type SelectionDemandesRecherche =
  | { famille: "devis"; ligne: Lead }
  | { famille: "tickets"; ligne: Ticket };

/**
 * Une carte de file : un panneau console partage en deux colonnes facon
 * liste de conversations. La fenetre (recherche, filtres, lignes, etats,
 * pagination) vit dans la colonne de liste ; les enfants sont le fil de la
 * conversation selectionnee. Sur mobile, `data-fil-ouvert` bascule entre les
 * deux vues : la liste pleine largeur, puis le fil avec son bouton de retour.
 */
function CarteFile({
  titre,
  fenetre,
  filOuvertMobile = false,
  children,
}: {
  titre: string;
  fenetre: ReactNode;
  filOuvertMobile?: boolean;
  children: ReactNode;
}) {
  return (
    <PanneauConsole titre={titre}>
      <div className={stylesMessagerie.split} data-fil-ouvert={filOuvertMobile ? "true" : "false"}>
        <div className={stylesMessagerie.colonneListe}>{fenetre}</div>
        <div className={stylesMessagerie.colonneFil}>{children}</div>
      </div>
    </PanneauConsole>
  );
}

function initialeDe(nom: string) {
  const premiere = nom.trim().charAt(0);
  return premiere ? premiere.toLocaleUpperCase("fr-FR") : "?";
}

/**
 * Citation du message client dans le corps d'un `mailto:` : un « > » par
 * ligne, comme une reponse de messagerie classique. Bornee : un tres long
 * message exploserait l'URL (les navigateurs coupent vers 2 000 a 8 000
 * caracteres) et le lien casserait au lieu d'ouvrir le brouillon.
 */
function citerMessage(message: string): string {
  const borne = message.length > 1500 ? `${message.slice(0, 1500)}…` : message;
  return borne.split("\n").map((ligne) => `> ${ligne}`).join("\n");
}

/**
 * Lien de reponse par e-mail d'un devis : objet et corps pre-remplis, le
 * corps rappelant la reference (demande recue le ..., au nom de ...) et
 * citant le message du client, pour que la reponse parte du bon contexte
 * sans rien recopier a la main.
 */
function lienMailDevis(devis: Lead): string {
  const corps = [
    `Bonjour ${devis.name},`,
    "",
    `Merci pour votre demande de devis reçue le ${displayDate(devis.created_at)}.`,
    "",
    "Votre message :",
    citerMessage(devis.message),
    "",
    "Nous revenons vers vous très vite.",
    "",
    "L’équipe MindGraphix Solution",
  ].join("\n");
  return `mailto:${devis.email ?? ""}?subject=${encodeURIComponent("Votre demande de devis")}&body=${encodeURIComponent(corps)}`;
}

/** Meme reponse pre-remplie pour un ticket : reference = objet, site et date de creation. */
function lienMailTicket(ticket: Ticket): string {
  const corps = [
    `Bonjour ${ticket.requester_name},`,
    "",
    `Concernant votre ticket « ${ticket.subject} » (${ticket.site_name}, reçu le ${displayDate(ticket.created_at)}) :`,
    "",
    citerMessage(ticket.message),
    "",
    "Nous revenons vers vous très vite.",
    "",
    "L’équipe MindGraphix Solution",
  ].join("\n");
  return `mailto:${ticket.requester_email}?subject=${encodeURIComponent(`Re : ${ticket.subject}`)}&body=${encodeURIComponent(corps)}`;
}

/**
 * Options du select d'affectation : les administrateurs du registre, tries.
 * Registre vide ou illisible, la base devient les responsables deja presents
 * sur les tickets charges. La valeur actuelle du ticket, quand elle n'est
 * dans aucune de ces listes, est ajoutee en derniere option : une attribution
 * heritee ne disparait jamais du select.
 */
function optionsAffectation(valeurActuelle: string, administrateurs: string[], responsablesTickets: string[]): string[] {
  const base = administrateurs.length ? administrateurs : responsablesTickets;
  return valeurActuelle && !base.includes(valeurActuelle) ? [...base, valeurActuelle] : base;
}

type TonConversation = "agence" | "devis" | "ticket";

const CLASSE_AVATAR: Record<TonConversation, string> = {
  agence: stylesMessagerie.avatarAgence,
  devis: stylesMessagerie.avatarDevis,
  ticket: stylesMessagerie.avatarTicket,
};

/** Pastille de couleur du canal, sur l'onglet meme : les trois files se
 * distinguent d'un coup d'oeil, sans rappeler le compteur deux fois. */
const CLASSE_CANAL_TAB: Record<VueInbox, string> = {
  agence: stylesMessagerie["canal-agence"],
  demandes: stylesMessagerie["canal-demandes"],
  tickets: stylesMessagerie["canal-tickets"],
};

/**
 * Une ligne de la liste de conversations : avatar initiale dans le ton du
 * canal, nom en gras, extrait du dernier message sur une ligne, heure
 * relative courte et badge d'attente a droite de l'extrait seulement quand
 * il existe. La vue est mono-canal : la pilule du canal repeterait ce que
 * l'onglet dit deja. La ligne est un vrai bouton : la selection reste
 * navigable au clavier.
 */
function LigneConversation({
  nom,
  extrait,
  heure,
  canal,
  enAttenteReponse = false,
  selectionnee,
  onClick,
}: {
  nom: string;
  extrait: string;
  heure: string;
  canal: TonConversation;
  enAttenteReponse?: boolean;
  selectionnee: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`${stylesMessagerie.conversation} ${selectionnee ? stylesMessagerie.conversationSelectionnee : ""}`}
      aria-current={selectionnee ? "true" : undefined}
      onClick={onClick}>
      <span className={`${stylesMessagerie.avatar} ${CLASSE_AVATAR[canal]}`} aria-hidden="true">
        {initialeDe(nom)}
      </span>
      <span className={stylesMessagerie.ligneCorps}>
        <span className={stylesMessagerie.ligneHaut}>
          <strong>{nom}</strong>
          <time>{heure}</time>
        </span>
        <span className={stylesMessagerie.ligneExtrait}>
          <span className={stylesMessagerie.extrait}>{extrait}</span>
          {enAttenteReponse ? (
            <span className={stylesMessagerie.badgeNonLu}>
              <span className="visually-hidden">En attente de votre réponse</span>
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

/** Le panneau droit quand aucune conversation n'est choisie : sobre, sans carte factice. */
function SelectionVide({ aide }: { aide: string }) {
  return (
    <div className={stylesMessagerie.selectionVide} role="status">
      <strong>Choisissez une conversation</strong>
      <p>{aide}</p>
    </div>
  );
}

/**
 * Les devis et les tickets, chacun avec sa recherche et ses filtres.
 *
 * La recherche de chaque file porte sur toute la file — elle part au serveur,
 * qui la compte comme un filtre. Seul « Site client » ne cherche pas au-dela
 * de la page affichee, et son libelle le dit : c'est un filtre d'affichage,
 * pas une requete.
 */
export function PanneauDemandes({
  role,
  devis = [],
  tickets = [],
  espaces = [],
  devisPagination = PAGE_VIDE,
  ticketsPagination = PAGE_VIDE,
  openLeads = null,
  openTickets = null,
  chargement = false,
  erreurDevis,
  erreurTickets,
  filtresDevis,
  filtresTickets,
  onFiltresDevis,
  onFiltresTickets,
  onStatutDevis,
  onStatutTicket,
  onModifierTicket,
  onConvertir,
  onArchiverDevis,
  onSupprimerDevis,
  onArchiverTicket,
  onSupprimerTicket,
  onPageDevis,
  onPageTickets,
  confirmer,
  busy = false,
  vueInitiale = "agence",
  selectionRecherche = null,
  onEffacerSelectionRecherche,
  onReessayerDevis,
  onReessayerTickets,
  demandeAgenceRechercheId = null,
  clientAttendReponseNonce = 0,
  attenteReponseAgence = null,
  peutGererAgence,
  peutGererSuivi,
  onDevisAgenceCree,
  onMessagesActualises,
}: {
  role: NiveauAdministration;
  devis?: Lead[];
  tickets?: Ticket[];
  espaces?: ClientTenant[];
  devisPagination?: Page;
  ticketsPagination?: Page;
  openLeads?: number | null;
  openTickets?: number | null;
  /** Premiere lecture des deux files : aucune ne s'annonce encore. */
  chargement?: boolean;
  erreurDevis?: string;
  erreurTickets?: string;
  /** Les filtres de la file des devis, tels que le serveur les accepte. */
  filtresDevis: FiltresDevis;
  /** Les filtres de la file des tickets, tels que le serveur les accepte. */
  filtresTickets: FiltresTickets;
  /** Un patch de filtres ramene la file concernee a la premiere page. */
  onFiltresDevis: (patch: Partial<FiltresDevis>) => void;
  /** Un patch de filtres ramene la file des tickets a la premiere page. */
  onFiltresTickets: (patch: Partial<FiltresTickets>) => void;
  onStatutDevis: (devis: Lead, statut: string) => void;
  onStatutTicket: (ticket: Ticket, statut: string) => void;
  onModifierTicket: (ticket: Ticket, priority: Ticket["priority"], assignedTo: string | null) => Promise<boolean>;
  onConvertir: (devis: Lead, tenantId: string) => Promise<boolean>;
  onArchiverDevis: (devis: Lead, archive: boolean) => Promise<boolean>;
  onSupprimerDevis: (devis: Lead) => Promise<boolean>;
  onArchiverTicket: (ticket: Ticket, archive: boolean) => Promise<boolean>;
  onSupprimerTicket: (ticket: Ticket) => Promise<boolean>;
  onPageDevis: (page: number, taille?: number) => void;
  onPageTickets: (page: number, taille?: number) => void;
  confirmer: (demande: DemandeConfirmation) => void;
  busy: boolean;
  /**
   * Le canal a montrer a l'ouverture. « Ouvrir les tickets » depuis la vue
   * d'ensemble ouvre les tickets seul ; un clic dans la navigation revient
   * aux Demandes, le defaut.
   */
  vueInitiale?: VueInbox;
  selectionRecherche?: SelectionDemandesRecherche | null;
  onEffacerSelectionRecherche?: () => void;
  onReessayerDevis: () => void;
  onReessayerTickets: () => void;
  /**
   * Demande d'agence visee depuis la cloche, l'accueil ou la recherche
   * globale : elle est relue par id et son fil de messages s'ouvre en place,
   * dans le canal « Demandes » de cette inbox.
   */
  demandeAgenceRechercheId?: string | null;
  /** Clic accueil « messages clients en attente » : rouvre le canal agence filtre sur l'attente de reponse. */
  clientAttendReponseNonce?: number;
  /** Mesure serveur `agency_waiting_replies` : `null` = champ absent, rien ne s'affiche. */
  attenteReponseAgence?: number | null;
  /** Faux = lecture seule du canal agence : defaut derive du role (`agency.manage`). */
  peutGererAgence?: boolean;
  /** Faux = suivi de dossier du canal agence en lecture seule : defaut derive du role. */
  peutGererSuivi?: boolean;
  /** Devis cree depuis une demande d'agence : le parent l'ouvre dans « Devis et prestations ». */
  onDevisAgenceCree?: (devisId: string) => void;
  /** Lecture ou envoi dans le fil agence : le parent relit les metriques du badge. */
  onMessagesActualises?: () => void;
}) {
  const peutGererSupport = roleAutorisePermission(role, "support.manage");
  // Le transfert vers l'agence exige `agency.manage` (route
  // `/api/admin/leads/convert`), pas seulement `support.manage` : sans ce
  // garde, un role support voyait le bouton et recevait un 403 systematique.
  const peutTransfererAgence = roleAutorisePermission(role, "agency.manage");
  // Droits par canal de l'inbox unifiee : la presence d'un canal ne depend
  // jamais du droit des autres. Sans `agency.view`, les demandes d'agence ne
  // sont ni listees ni chargees ; sans `support.view`, seuls ces demandes —
  // le role comptable arrive ici par `agency.view`, voir `ongletsVisibles`.
  const peutVoirSupport = roleAutorisePermission(role, "support.view");
  const peutVoirAgence = roleAutorisePermission(role, "agency.view");
  const peutGererAgenceEffectif = peutGererAgence ?? roleAutorisePermission(role, "agency.manage");
  const peutGererSuiviEffectif = peutGererSuivi ?? roleAutorisePermission(role, "dossier_tracking.manage");
  const [vue, setVue] = useState<VueInbox>(vueInitiale);
  // Sans `support.view`, la seule vue ouvrable est le canal agence ; sans
  // `agency.view`, le defaut Demandes retombe sur Devis du site : un canal
  // interdit ne doit jamais porter l'ecran vide a sa place.
  const vueEffective: VueInbox = !peutVoirSupport ? "agence" : !peutVoirAgence && vue === "agence" ? "demandes" : vue;
  // Une commande « Ouvrir les tickets » recue alors que l'onglet est deja
  // ouvert change la file affichee : l'etat suit la demande, pendant le rendu,
  // comme le recommande React pour un etat derive d'une propriete.
  const [vueDemandee, setVueDemandee] = useState(vueInitiale);
  if (vueDemandee !== vueInitiale) {
    setVueDemandee(vueInitiale);
    setVue(vueInitiale);
  }
  const [rechercheEspaces, setRechercheEspaces] = useState("");
  const [pageEspaces, setPageEspaces] = useState(1);
  const [tentativeEspaces, setTentativeEspaces] = useState(0);
  const [resultatEspaces, setResultatEspaces] = useState<{
    cle: string;
    page: PageEspacesSelection;
    erreur: string | null;
  } | null>(null);
  // « Site client » est le seul filtre de cette file qui porte sur la page
  // affichee : le nom d'une boutique vit dans une autre table, et aucun
  // identifiant d'espace n'accompagne la ligne dans cette liste. Les autres
  // filtres partent au serveur, qui restreint avant de paginer.
  const [siteTicket, setSiteTicket] = useState("");
  // Administrateurs du registre pour l'affectation des tickets : charges une
  // seule fois au montage. Un registre illisible (403, panne) laisse la liste
  // vide ; le select reste utilisable avec les valeurs deja attribuees.
  const [administrateurs, setAdministrateurs] = useState<string[]>([]);
  const [registreIndisponible, setRegistreIndisponible] = useState(false);
  // Un 401 du registre n'est pas une panne comme les autres : il se distingue
  // pour afficher la phrase de session expiree et le lien de reconnexion au
  // meme endroit ou la liste indisponible est montree.
  const [registreSessionExpiree, setRegistreSessionExpiree] = useState(false);
  const devisSelectionne = selectionRecherche?.famille === "devis"
    ? devis.find((ligne) => ligne.id === selectionRecherche.ligne.id) ?? selectionRecherche.ligne
    : null;
  const ticketSelectionne = selectionRecherche?.famille === "tickets"
    ? tickets.find((ligne) => ligne.id === selectionRecherche.ligne.id) ?? selectionRecherche.ligne
    : null;
  // La ligne ouverte depuis la recherche globale est affichee meme si les
  // filtres la cachent ou la placent sur une autre page : c'est la ligne
  // exacte que l'operateur a demandee, le reste de la liste ne doit pas la
  // noyer. Tout le reste vient deja du serveur, filtre et page inclus.
  const devisAffiches = [
    ...(devisSelectionne && !devis.some((ligne) => ligne.id === devisSelectionne.id) ? [devisSelectionne] : []),
    ...devis,
  ];
  const ticketsAffiches = [
    ...(ticketSelectionne && !tickets.some((ticket) => ticket.id === ticketSelectionne.id) ? [ticketSelectionne] : []),
    ...tickets.filter((ticket) => !siteTicket || ticket.site_name === siteTicket),
  ];
  const filtresDevisActifs = Boolean(
    filtresDevis.q || filtresDevis.statut || filtresDevis.archive !== "actifs",
  );
  const filtresTicketsActifs = Boolean(
    filtresTickets.q || filtresTickets.statut || filtresTickets.priorite
    || filtresTickets.attribution || siteTicket || filtresTickets.archive !== "actifs",
  );
  // LA source des compteurs, la meme que le badge de navigation et
  // l'accueil (`lireCompteurMessagesEnAttente`, `contrat.ts`) : les mesures
  // absentes ou sans le droit du canal sont exclues, jamais comptees a
  // zero, et `null` quand rien n'est mesure. L'en-tete et le KPI lisent
  // cette seule valeur, plus aucune somme recopiee ici.
  const messagesEnAttente = lireCompteurMessagesEnAttente({
    open_tickets: peutVoirSupport ? openTickets : null,
    open_leads: peutVoirSupport ? openLeads : null,
    agency_waiting_replies: peutVoirAgence ? attenteReponseAgence : null,
  });
  const effacerFiltresDevis = () => {
    onFiltresDevis({ q: "", statut: "", archive: "actifs" });
  };
  const effacerFiltresTickets = () => {
    onFiltresTickets({ q: "", statut: "", priorite: "", attribution: "", archive: "actifs" });
    setSiteTicket("");
  };
  const sitesTickets = [...new Set(tickets.map((ticket) => ticket.site_name))].sort((a, b) => a.localeCompare(b, "fr"));
  const responsablesTickets = [...new Set(tickets.flatMap((ticket) => ticket.assigned_to ? [ticket.assigned_to] : []))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const responsablesFiltre = [...new Set([...administrateurs, ...responsablesTickets])]
    .sort((a, b) => a.localeCompare(b, "fr"));
  // Conversation affichee dans le panneau de droite, par canal. Aucune
  // selection au depart : le panneau montre alors l'etat vide sobre. La
  // ligne ouverte depuis la recherche globale s'impose d'emblee (choix et
  // vue fil mobile), comme l'etat derive d'une propriete plus haut.
  const [devisChoisiId, setDevisChoisiId] = useState<string | null>(null);
  const [ticketChoisiId, setTicketChoisiId] = useState<string | null>(null);
  const [filMobileDevis, setFilMobileDevis] = useState(false);
  const [filMobileTicket, setFilMobileTicket] = useState(false);
  const [pinDevisPrecedent, setPinDevisPrecedent] = useState<string | null>(null);
  if (devisSelectionne && devisSelectionne.id !== pinDevisPrecedent) {
    setPinDevisPrecedent(devisSelectionne.id);
    setDevisChoisiId(devisSelectionne.id);
    setFilMobileDevis(true);
  }
  const [pinTicketPrecedent, setPinTicketPrecedent] = useState<string | null>(null);
  if (ticketSelectionne && ticketSelectionne.id !== pinTicketPrecedent) {
    setPinTicketPrecedent(ticketSelectionne.id);
    setTicketChoisiId(ticketSelectionne.id);
    setFilMobileTicket(true);
  }
  const devisActifId = devisChoisiId && devisAffiches.some((ligne) => ligne.id === devisChoisiId)
    ? devisChoisiId
    : devisSelectionne?.id ?? null;
  const ticketActifId = ticketChoisiId && ticketsAffiches.some((ticket) => ticket.id === ticketChoisiId)
    ? ticketChoisiId
    : ticketSelectionne?.id ?? null;
  const [espacesParDemande, setEspacesParDemande] = useState<Record<string, Pick<ClientTenant, "id" | "name">>>({});
  const [ticketsModifies, setTicketsModifies] = useState<Record<string, { priority: Ticket["priority"]; assignedTo: string }>>({});
  const cleEspaces = `${pageEspaces}|${rechercheEspaces}`;
  const espacesSelection = resultatEspaces?.cle === cleEspaces ? resultatEspaces.page : null;
  const erreurEspaces = resultatEspaces?.cle === cleEspaces ? resultatEspaces.erreur : null;

  useEffect(() => {
    const controleur = new AbortController();
    const parametres = new URLSearchParams({
      sections: "tenants",
      tenants_page: String(pageEspaces),
      tenants_taille: "20",
      tenants_statut: "active",
    });
    if (rechercheEspaces) parametres.set("tenants_q", rechercheEspaces);
    const cle = cleEspaces;

    void (async () => {
      try {
        const reponse = await fetch(`/api/admin?${parametres.toString()}`, {
          cache: "no-store",
          signal: controleur.signal,
        });
        const corps = await reponse.json().catch(() => null);
        if (!reponse.ok) {
          throw new Error(
            reponse.status === 401
              ? MESSAGE_SESSION_EXPIREE
              : typeof corps?.error === "string"
                ? corps.error
                : `La liste des espaces actifs est indisponible (code ${reponse.status}).`,
          );
        }
        const tenants = corps?.tenants;
        const pagination = tenants?.pagination;
        if (
          !Array.isArray(tenants?.lignes)
          || typeof pagination?.page !== "number"
          || typeof pagination?.taille !== "number"
          || typeof pagination?.total !== "number"
          || typeof pagination?.pages !== "number"
        ) {
          throw new Error("La liste des espaces actifs a renvoyé une réponse illisible.");
        }
        const lignes = tenants.lignes.filter((espace: unknown): espace is ClientTenant =>
          Boolean(
            espace
            && typeof espace === "object"
            && "id" in espace
            && typeof espace.id === "string"
            && "name" in espace
            && typeof espace.name === "string"
            && "status" in espace
            && espaceEstActif(espace.status),
          ));
        if (!controleur.signal.aborted) {
          setResultatEspaces({
            cle,
            erreur: null,
            page: { lignes, pagination },
          });
        }
      } catch (cause) {
        if (!controleur.signal.aborted) {
          setResultatEspaces({
            cle,
            erreur: cause instanceof Error ? cause.message : "La liste des espaces actifs n’a pas pu être lue.",
            page: {
              lignes: [],
              pagination: { page: pageEspaces, taille: 20, total: 0, pages: 1 },
            },
          });
        }
      }
    })();

    return () => controleur.abort();
  }, [cleEspaces, pageEspaces, rechercheEspaces, tentativeEspaces]);

  useEffect(() => {
    const controleur = new AbortController();
    void (async () => {
      try {
        const reponse = await fetch("/api/admin/registre", { cache: "no-store", signal: controleur.signal });
        if (!reponse.ok) {
          throw new Error(
            reponse.status === 401 ? MESSAGE_SESSION_EXPIREE : `Registre illisible (code ${reponse.status}).`,
          );
        }
        const corps = await reponse.json().catch(() => null);
        const lignes = (corps as { administrateurs?: unknown } | null)?.administrateurs;
        if (!Array.isArray(lignes)) throw new Error("Registre illisible.");
        const emails = [...new Set(lignes.flatMap((ligne) => (
          ligne && typeof ligne === "object" && "email" in ligne && typeof ligne.email === "string" && ligne.email.trim()
            ? [ligne.email.trim()]
            : []
        )))].sort((a, b) => a.localeCompare(b, "fr"));
        if (!controleur.signal.aborted) {
          setAdministrateurs(emails);
          setRegistreIndisponible(false);
          setRegistreSessionExpiree(false);
        }
      } catch (cause) {
        if (!controleur.signal.aborted) {
          setAdministrateurs([]);
          setRegistreIndisponible(true);
          setRegistreSessionExpiree(cause instanceof Error && cause.message === MESSAGE_SESSION_EXPIREE);
        }
      }
    })();
    return () => controleur.abort();
  }, []);

  const espacesDestinataires = new Map<string, Pick<ClientTenant, "id" | "name">>();
  for (const espace of espaces) {
    if (espaceEstActif(espace.status)) espacesDestinataires.set(espace.id, { id: espace.id, name: espace.name });
  }
  for (const espace of espacesSelection?.lignes ?? []) {
    espacesDestinataires.set(espace.id, { id: espace.id, name: espace.name });
  }
  for (const espace of Object.values(espacesParDemande)) {
    espacesDestinataires.set(espace.id, espace);
  }

  /**
   * La suppression est irreversible, elle passe donc par la boite commune.
   * La demande nomme le dossier : une question « Supprimer ? » se repond oui
   * sans etre lue.
   */
  function demanderSuppressionDevis(devis: Lead) {
    confirmer({
      titre: `Supprimer la demande de ${devis.name} ?`,
      description: "La demande et son suivi seront définitivement supprimés. Archivez-la plutôt pour conserver une trace.",
      libelleConfirmer: `Supprimer la demande de ${devis.name}`,
      ton: "rouge",
      saisieRequise: {
        libelle: `Saisissez le nom exact du demandeur : ${devis.name}`,
        valeur: devis.name,
      },
      action: () => onSupprimerDevis(devis),
    });
  }

  function demanderSuppressionTicket(ticket: Ticket) {
    confirmer({
      titre: `Supprimer le ticket « ${ticket.subject} » ?`,
      description: "Le ticket et son suivi seront définitivement supprimés. Archivez-le plutôt pour conserver une trace.",
      libelleConfirmer: `Supprimer le ticket « ${ticket.subject} »`,
      ton: "rouge",
      // Seul l'identifiant est sur de pouvoir etre ressaisi : le sujet est un
      // texte libre, parfois long, parfois ponctue au point d'etre hors de
      // portee d'une saisie exacte. Les six derniers caracteres reprennent la
      // casse des suppressions de deploiement.
      saisieRequise: {
        libelle: `Saisissez les 6 derniers caractères de l’identifiant du ticket : ${ticket.id.slice(-6)}`,
        valeur: ticket.id.slice(-6),
      },
      action: () => onSupprimerTicket(ticket),
    });
  }

  /**
   * L'archivage passe par la meme boite que la suppression, en nommant la
   * cible : un clic direct archivait la demande ou le ticket sans que
   * l'operateur ait a relire de qui il s'agissait. Meme patron que
   * l'archivage de demande d'agence (`admin-agency-requests`) : archiver et
   * restaurer confirment, sans changer le geste serveur.
   */
  function demanderChangementArchiveDevis(devis: Lead) {
    const archive = !devis.archived_at;
    confirmer({
      titre: archive ? `Archiver la demande de ${devis.name} ?` : `Restaurer la demande de ${devis.name} ?`,
      description: archive
        ? "La demande sera masquée de la file active, sans la supprimer ni désactiver le site client. Vous pourrez la restaurer depuis les demandes archivées."
        : "La demande réapparaîtra dans la file active, sans modifier son statut ni son historique.",
      libelleConfirmer: archive ? "Archiver la demande" : "Restaurer la demande",
      ton: "neutre",
      action: () => onArchiverDevis(devis, archive),
    });
  }

  function demanderChangementArchiveTicket(ticket: Ticket) {
    const archive = !ticket.archived_at;
    confirmer({
      titre: archive ? `Archiver le ticket « ${ticket.subject} » ?` : `Restaurer le ticket « ${ticket.subject} » ?`,
      description: archive
        ? "Le ticket sera masqué de la file active, sans être supprimé. Vous pourrez le restaurer depuis les tickets archivés."
        : "Le ticket réapparaîtra dans la file active, sans modifier son statut ni son historique.",
      libelleConfirmer: archive ? "Archiver le ticket" : "Restaurer le ticket",
      ton: "neutre",
      action: () => onArchiverTicket(ticket, archive),
    });
  }

  /**
   * Les deux exports, sur les memes lignes que l'ecran.
   *
   * Un export porte la page affichee, filtree comme l'ecran : exporter la file
   * entiere exigerait une lecture serveur que cette page ne fait pas, et un
   * CSV qui ne correspond pas a ce que l'operateur vient de voir est un CSV
   * dont on se mefie.
   */
  function exporterDevis() {
    if (!devisAffiches.length) return;
    exporterListeCsv(
      `devis-page-${devisPagination.page}`,
      ["Nom", "Email", "Téléphone", "Statut", "Reçue le", "Dernier suivi", "Archivée le", "Message", "Transférée à l’agence"],
      devisAffiches.map((devis) => [
        devis.name,
        devis.email ?? "",
        devis.phone ?? "",
        ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status,
        devis.created_at,
        devis.updated_at,
        devis.archived_at ?? "",
        devis.message,
        devis.agency_request_id ? "oui" : "non",
      ]),
    );
  }

  function exporterTickets() {
    if (!ticketsAffiches.length) return;
    exporterListeCsv(
      `tickets-page-${ticketsPagination.page}`,
      ["Sujet", "Site", "Catégorie", "Statut", "Priorité", "Responsable", "Demandeur", "Email", "Créé le", "Archivé le", "Message"],
      ticketsAffiches.map((ticket) => [
        ticket.subject,
        ticket.site_name,
        ETIQUETTE_CATEGORIE_TICKET[ticket.category] ?? ticket.category,
        ETIQUETTE_STATUT_TICKET[ticket.status] ?? ticket.status,
        ETIQUETTE_PRIORITE_TICKET[ticket.priority],
        ticket.assigned_to ?? "",
        ticket.requester_name,
        ticket.requester_email,
        ticket.created_at,
        ticket.archived_at ?? "",
        ticket.message,
      ]),
    );
  }

  return (
    <SuiviDossiers type="lead" ids={devis.map((ligne) => ligne.id)}>
    <SuiviDossiers type="ticket" ids={tickets.map((ligne) => ligne.id)}>
    <section className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("support")}
        titre={libelleOnglet("support")}
        compteur={messagesEnAttente !== null && messagesEnAttente > 0
          ? compter(messagesEnAttente, "message client en attente", "messages clients en attente")
          : undefined}
        description="Les demandes des clients au même endroit : demandes d’agence (réponse dans la conversation), devis du site et tickets (réponse par e-mail, adresse sur chaque ligne). La recherche et les filtres portent sur toute la file."
      />
      {selectionRecherche ? (
        <p className="notice success" role="status">
          Résultat ouvert depuis la recherche globale :{" "}
          <strong>{selectionRecherche.famille === "devis" ? selectionRecherche.ligne.name : selectionRecherche.ligne.subject}</strong>.
          {onEffacerSelectionRecherche ? (
            <>{" "}<Bouton variante="text" type="button" onClick={onEffacerSelectionRecherche}>Fermer ce résultat</Bouton></>
          ) : null}
        </p>
      ) : null}
      <GrilleKpi auto>
        {peutVoirSupport ? (
          <KpiConsole
            icone="ticket"
            ton="bleu"
            libelle="Demandes de devis"
            valeur={nombre(devisPagination.total)}
            note={filtresDevisActifs ? "filtre actif" : openLeads === null ? "file complète" : compter(openLeads, "non traitée", "non traitées")}
          />
        ) : null}
        {peutVoirSupport ? (
          <KpiConsole
            icone="alerte"
            ton="orange"
            libelle="Tickets"
            valeur={nombre(ticketsPagination.total)}
            note={filtresTicketsActifs ? "filtre actif" : openTickets === null ? "file complète" : compter(openTickets, "non traité", "non traités")}
          />
        ) : null}
        {peutVoirAgence && attenteReponseAgence !== null ? (
          <KpiConsole
            icone="horloge"
            ton={attenteReponseAgence > 0 ? "orange" : "vert"}
            libelle="Clients en attente de réponse"
            valeur={nombre(attenteReponseAgence)}
            note="demandes d’agence sans réponse de votre part"
          />
        ) : null}
        {peutVoirSupport ? (
          <KpiConsole
            icone="check"
            ton="vert"
            libelle="Sur cette page"
            valeur={devisAffiches.length + ticketsAffiches.length}
            note="demandes et tickets affichés"
          />
        ) : null}
        <KpiConsole
          icone="horloge"
          ton={messagesEnAttente !== null && messagesEnAttente > 0 ? "orange" : "vert"}
          libelle="Messages clients en attente"
          valeur={messagesEnAttente !== null ? nombre(messagesEnAttente) : "—"}
          note="tickets, devis vitrine et demandes d’agence"
        />
      </GrilleKpi>
      {/* La recherche vit dans chaque file, pas dans la barre du haut :
          chacune interroge sa propre file, et un champ partage chercherait
          partout sans dire ou. */}
      <div className={stylesMessagerie.coqueBarre}>
      <BarreFiltres>
        {/*
          Les trois canaux, separes : aucun n'empile les autres. Pastilles
          avec compteurs « en attente » non filtres de chaque canal
          (`openLeads`/`openTickets` recus avec les metriques, meme gating
          `support.view` que les cartes, et pour le canal agence
          `agency_waiting_replies`). Le total filtre d'une file support
          reste dans son `ResumeFile` seul : en pastille, il dirait « tout
          ce que les filtres laissent voir », pas le travail en attente.
        */}
        <div className={stylesMessagerie.pastillesBarre}>
        <div className="tabs" role="group" aria-label="Canaux affichés">
          {([
            ...(peutVoirAgence
              ? [[
                  "agence",
                  attenteReponseAgence !== null && attenteReponseAgence > 0
                    ? `Demandes (${attenteReponseAgence} en attente)`
                    : "Demandes",
                  undefined,
                ] as const]
              : []),
            ...(peutVoirSupport
              ? [
                  [
                    "demandes",
                    openLeads !== null && openLeads > 0 ? `Devis du site (${openLeads} en attente)` : "Devis du site",
                    undefined,
                  ] as const,
                  [
                    "tickets",
                    openTickets !== null && openTickets > 0 ? `Tickets (${openTickets} en attente)` : "Tickets",
                    undefined,
                  ] as const,
                ]
              : []),
          ]).map(([identifiant, libelle, compteur]) => (
            <button
              key={identifiant}
              type="button"
              className={`${vueEffective === identifiant ? "active" : ""} ${CLASSE_CANAL_TAB[identifiant]}`}
              aria-pressed={vueEffective === identifiant}
              onClick={() => setVue(identifiant)}>
              {libelle}
              {compteur !== undefined ? (
                <span className={stylesMessagerie.compteurPill}>{nombre(compteur)}</span>
              ) : null}
            </button>
          ))}
        </div>
        </div>
      </BarreFiltres>
      </div>

      {/* Patron onglets : les canaux restent montes (saisies conservees) et le
          segment masque celui qui n'est pas choisi via `hidden`. Le canal
          Demandes n'est monte que pour les roles qui ont `agency.view`. */}
      <div className="panel-grid" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      {peutVoirAgence ? (
      <div hidden={vueEffective === "demandes" || vueEffective === "tickets"}>
        <AdminAgencyRequests
          peutGerer={peutGererAgenceEffectif}
          peutGererSuivi={peutGererSuiviEffectif}
          demandeRechercheId={demandeAgenceRechercheId}
          clientAttendReponseNonce={clientAttendReponseNonce}
          onDevisCree={onDevisAgenceCree}
          onMessagesActualises={onMessagesActualises}
        />
      </div>
      ) : null}
      {peutVoirSupport ? (
      <div hidden={vueEffective === "tickets" || vueEffective === "agence"}>
      <CarteFile
        titre="Devis du site"
        filOuvertMobile={filMobileDevis}
        fenetre={
            <>
              <ResumeFile
                total={devisPagination.total}
                ouvertes={openLeads}
                chargement={chargement}
                filtrees={filtresDevisActifs}
                libelleTotal="demandes de devis"
              />
              <div className={styles.filtresBoite} aria-label="Filtres des demandes de devis">
                <label className={styles.champ}>
                  <span>Archives</span>
                  <select
                    value={filtresDevis.archive}
                    disabled={chargement}
                    onChange={(event) => onFiltresDevis({ archive: event.target.value as FiltresDevis["archive"] })}>
                    <option value="actifs">Demandes actives</option>
                    <option value="archives">Demandes archivées</option>
                    <option value="tous">Toutes les demandes</option>
                  </select>
                </label>
                <label className={styles.champ}>
                  <span>Statut</span>
                  <select
                    value={filtresDevis.statut}
                    disabled={chargement}
                    onChange={(event) => onFiltresDevis({ statut: event.target.value })}>
                    <option value="">Tous les statuts</option>
                    {STATUTS_DEVIS_OPTIONS.map(([valeur, libelle]) => (
                      <option key={valeur} value={valeur}>{libelle}</option>
                    ))}
                  </select>
                </label>
              </div>
              {/* Le raccourci « / » vise la file devis, sauf en vue tickets ou
                  cette carte n'est pas rendue et la file tickets prend la cle. */}
              <div data-champ-recherche="demandes">
                <ChampRecherche
                  valeur={filtresDevis.q}
                  onChange={(valeur) => onFiltresDevis({ q: bornerRecherche(valeur) })}
                  libelle="Rechercher dans la file des devis"
                  placeholder="Nom, e-mail, téléphone ou message"
                  onClear={() => onFiltresDevis({ q: "" })}
                />
              </div>
              {erreurDevis ? (
                <div className="notice error" role="alert">
                  <p>{erreurDevis}</p>
                  <Bouton variante="secondary" desactive={busy || chargement} onClick={onReessayerDevis}>
                    Réessayer la lecture
                  </Bouton>
                </div>
              ) : null}
              {devisAffiches.length ? (
                <ul className={stylesMessagerie.conversations} aria-label="Demandes de devis">
                  {devisAffiches.map((devis) => (
                    <li key={devis.id}>
                      <LigneConversation
                        nom={devis.name}
                        extrait={devis.message}
                        heure={displayRelatif(devis.created_at)}
                        canal="devis"
                        enAttenteReponse={devis.status === "nouveau" && !devis.archived_at}
                        selectionnee={devis.id === devisActifId}
                        onClick={() => {
                          setDevisChoisiId(devis.id);
                          setFilMobileDevis(true);
                        }}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
              {chargement && !devisAffiches.length ? (
                <ChargementConsole
                  variante="ligne"
                  titre="Chargement des demandes de devis"
                  description="Lecture de la page et de ses événements auprès du serveur…"
                />
              ) : null}
              {!chargement && !erreurDevis && !devisAffiches.length && (
                filtresDevis.archive === "archives" && !filtresDevis.q && !filtresDevis.statut ? (
                  <EtatVide
                    titre="Aucune demande archivée."
                    description="Les demandes archivées apparaissent ici, séparées des demandes actives.">
                    <Bouton variante="text" type="button" onClick={() => onFiltresDevis({ archive: "actifs" })}>
                      Voir les demandes actives
                    </Bouton>
                  </EtatVide>
                ) : (
                  <EtatVide
                    titre={
                      filtresDevisActifs
                        ? "Aucun devis ne correspond à ces filtres."
                        : "Aucune demande de devis."
                    }
                    description={
                      filtresDevisActifs
                        ? "Les filtres portent sur toute la file, pas sur la page affichée."
                        : undefined
                    }>
                    {filtresDevisActifs ? (
                      <Bouton
                        variante="text"
                        onClick={effacerFiltresDevis}>
                        Effacer les filtres et la recherche
                      </Bouton>
                    ) : null}
                  </EtatVide>
                )
              )}
              {!chargement && devisPagination.pages > 1 ? (
                <Pagination
                  page={devisPagination.page}
                  pages={devisPagination.pages}
                  total={devisPagination.total}
                  taille={devisPagination.taille}
                  libelle="demandes"
                  onPage={(page) => onPageDevis(page)}
                  onTaille={(taille) => onPageDevis(1, taille)}
                  tailles={TAILLES_PAGE_DEMANDES}
                />
              ) : null}
              <div className={stylesMessagerie.zoneSecondaire}>
                <p className={stylesMessagerie.dossierTitre}>Conservation, transfert et export</p>
                <p className="muted">
                  Les demandes actives sont conservées jusqu’à leur clôture. Une demande clôturée sans contrat
                  est supprimée après 24 mois sans suivi enregistré; « Converti en contrat » l’exclut de cette purge.
                </p>
                <Bouton
                  variante="ghost"
                  type="button"
                  disabled={!devisAffiches.length || chargement}
                  onClick={exporterDevis}>
                  Exporter cette page en CSV ({devisAffiches.length})
                </Bouton>
                <div className={styles.filtresBoite} aria-label="Recherche des espaces destinataires">
                  <ChampRecherche
                    valeur={rechercheEspaces}
                    onChange={(valeur) => {
                      setRechercheEspaces(bornerRecherche(valeur));
                      setPageEspaces(1);
                    }}
                    libelle="Rechercher un espace actif pour transférer un devis"
                    placeholder="Espace destinataire : nom ou identifiant"
                    onClear={() => {
                      setRechercheEspaces("");
                      setPageEspaces(1);
                    }}
                  />
                  {erreurEspaces ? (
                    <div className="notice error" role="alert">
                      <p>{erreurEspaces}</p>
                      {erreurEspaces === MESSAGE_SESSION_EXPIREE ? (
                        <a className="button-secondary" href="/connexion">
                          Se reconnecter
                        </a>
                      ) : null}
                      <Bouton
                        variante="secondary"
                        onClick={() => {
                          setResultatEspaces(null);
                          setTentativeEspaces((courante) => courante + 1);
                        }}>
                        Réessayer la lecture des espaces
                      </Bouton>
                    </div>
                  ) : espacesSelection ? (
                    <p className="muted" role="status">
                      {compter(espacesSelection.pagination.total, "espace actif", "espaces actifs")}
                      {rechercheEspaces ? ` correspondant à « ${rechercheEspaces} »` : " au total"}.
                    </p>
                  ) : (
                    <ChargementConsole
                      variante="ligne"
                      titre="Lecture des espaces actifs"
                      description="Recherche des espaces disponibles pour cette demande…"
                    />
                  )}
                  {espacesSelection && espacesSelection.pagination.pages > 1 ? (
                    <Pagination
                      page={espacesSelection.pagination.page}
                      pages={espacesSelection.pagination.pages}
                      total={espacesSelection.pagination.total}
                      taille={espacesSelection.pagination.taille}
                      libelle="espaces actifs"
                      onPage={setPageEspaces}
                    />
                  ) : null}
                </div>
              </div>
            </>
          }>
        <button
          type="button"
          className={stylesMessagerie.retourListe}
          onClick={() => setFilMobileDevis(false)}>
          Retour à la liste
        </button>
        {!devisActifId ? (
          <SelectionVide aide="Le détail de la demande, son message complet et ses actions apparaîtront ici." />
        ) : null}
        {devisAffiches.map((devis) => (
          <div className="record" key={devis.id} hidden={devis.id !== devisActifId}>
            {/* En-tete de fil : avatar, nom, un seul statut. Le message
                d'origine suit en bulle ; la reponse reste externe, assumee
                par la mention « Réponse par e-mail » — pas de faux fil ici. */}
            <div className={stylesMessagerie.enteteFil}>
              <span className={`${stylesMessagerie.avatar} ${stylesMessagerie.avatarDevis}`} aria-hidden="true">
                {initialeDe(devis.name)}
              </span>
              <span className={stylesMessagerie.enteteCorps}>
                <strong>{devis.name}</strong>
                <span className={stylesMessagerie.enteteSous}>
                  Demande de devis
                  {selectionRecherche?.famille === "devis" && selectionRecherche.ligne.id === devis.id
                    ? " · Résultat sélectionné"
                    : ""}
                  {devis.archived_at ? " · Archivée" : ""}
                </span>
              </span>
              <span className="badge">{ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status}</span>
            </div>
            <div className={stylesMessagerie.filMessage}>
            <p className={stylesMessagerie.bulleEntete}>
              <strong>Message du client</strong>
              {" · Reçue le "}
              <time dateTime={devis.created_at}>{displayDate(devis.created_at)}</time>
              {" · Dernier suivi enregistré le "}
              <time dateTime={devis.updated_at}>{displayDate(devis.updated_at)}</time>
              {devis.archived_at ? ` · Archivée le ${displayDate(devis.archived_at)}` : ""}
            </p>
            <p className={stylesMessagerie.contexteMessage}>{devis.message}</p>
            </div>
            <div className={stylesMessagerie.reponseMail}>
              <p>
                <strong>Réponse par e-mail.</strong>{" "}
                Pas de conversation ici : votre réponse part dans votre messagerie.
              </p>
              {devis.email ? (
                <a
                  className="ui-bouton-fantome"
                  href={lienMailDevis(devis)}
                >
                  Écrire au client : {devis.email}
                </a>
              ) : (
                <span className="muted">Aucune adresse e-mail indiquée : la réponse ne peut pas partir par e-mail.</span>
              )}
              {devis.phone && (
                <a className="record-phone" href={`tel:${devis.phone.replace(/[ .-]/g, "")}`}>{devis.phone}</a>
              )}
            </div>
            <div className={stylesMessagerie.dossierSecondaire}>
              <p className={stylesMessagerie.dossierTitre}>Dossier</p>
            {devis.status !== "converti" ? (
              peutGererSupport ? (
                <select
                  value={devis.status}
                  disabled={busy}
                  aria-label={`Statut du devis de ${devis.name}`}
                  onChange={(evenement) => onStatutDevis(devis, evenement.target.value)}>
                  <option value="nouveau">Nouveau</option>
                  <option value="contacte">Contacté</option>
                  <option value="termine">Terminé</option>
                </select>
              ) : <p className="muted">Statut : {ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status}</p>
            ) : <span className="badge">Converti</span>}
            {devis.agency_request_id ? (
              <p className="notice success" role="status">
                Demande transférée à l’agence. Le contrat sera créé après émission et acceptation d’un devis.
              </p>
            ) : !peutTransfererAgence ? null : (
              <>
                <label htmlFor={`conversion-espace-${devis.id}`}>Espace agence destinataire</label>
                <select
                  id={`conversion-espace-${devis.id}`}
                  value={espacesParDemande[devis.id]?.id ?? ""}
                  disabled={busy}
                  onChange={(event) => {
                    const espace = espacesDestinataires.get(event.target.value);
                    setEspacesParDemande((actuels) => {
                      const suivant = { ...actuels };
                      if (espace) suivant[devis.id] = espace;
                      else delete suivant[devis.id];
                      return suivant;
                    });
                  }}>
                  <option value="">Choisir un espace client actif</option>
                  {[...espacesDestinataires.values()].map((espace) => (
                    <option key={espace.id} value={espace.id}>{espace.name}</option>
                  ))}
                </select>
                <Bouton
                  variante="text"
                  desactive={busy || !espacesParDemande[devis.id]}
                  title={espacesParDemande[devis.id] ? undefined : "Choisissez d’abord un espace client actif."}
                  onClick={() => {
                    const tenantId = espacesParDemande[devis.id]?.id;
                    if (tenantId) void onConvertir(devis, tenantId);
                  }}>
                  Transférer à l’agence
                </Bouton>
                <small>
                  {espacesParDemande[devis.id]
                    ? "Transfère la demande à l’agence sans inventer de devis ni de signature."
                    : "Choisissez d’abord un espace client actif pour pouvoir transférer."}
                </small>
              </>
            )}
            <SelecteurSuivi id={devis.id} libelle={`la demande de ${devis.name}`} lectureSeule={!peutGererSupport} />
            {peutGererSupport && devis.status !== "converti" ? (
              <Bouton
                variante="text"
                desactive={busy}
                onClick={() => onStatutDevis(devis, devis.status)}>
                Enregistrer un suivi
              </Bouton>
            ) : null}
            {devis.status === "converti" && (
              <small>Cette demande est exclue de la purge automatique des demandes non converties.</small>
            )}
            {peutGererSupport && (
              <div className={styles.actionsEdition}>
                <Bouton
                  variante="text"
                  desactive={busy}
                  onClick={() => demanderChangementArchiveDevis(devis)}>
                  {devis.archived_at ? "Restaurer la demande" : "Archiver la demande"}
                </Bouton>
                {roleAutoriseSuppressionDevis(role, devis) && (
                  <Bouton
                    variante="text"
                    danger
                    desactive={busy}
                    onClick={() => demanderSuppressionDevis(devis)}>
                    Supprimer la demande
                  </Bouton>
                )}
              </div>
            )}
            </div>
          </div>
        ))}
      </CarteFile>
      </div>
      ) : null}

      {peutVoirSupport ? (
      <div hidden={vueEffective === "demandes" || vueEffective === "agence"}>
      <CarteFile
        titre="Tickets clients"
        filOuvertMobile={filMobileTicket}
        fenetre={
          <>
            <ResumeFile
              total={ticketsPagination.total}
              ouvertes={openTickets}
              chargement={chargement}
              filtrees={filtresTicketsActifs}
              libelleTotal="tickets clients"
            />
            <p className="muted">Les urgences et priorités élevées apparaissent en premier. L’attribution est réservée aux rôles {LIBELLES_ROLES.owner.toLowerCase()}, {LIBELLES_ROLES.administrator.toLowerCase()} et {LIBELLES_ROLES.support.toLowerCase()} actifs.</p>
            {/* En vue tickets seule, « / » vise cette file ; sinon la file Devis du
                site garde la cle. Les canaux ne sont jamais empiles. */}
            <div data-champ-recherche={vueEffective === "tickets" ? "demandes" : undefined}>
              <ChampRecherche
                valeur={filtresTickets.q}
                onChange={(valeur) => onFiltresTickets({ q: bornerRecherche(valeur) })}
                libelle="Rechercher dans la file des tickets"
                placeholder="Objet, demandeur, e-mail ou message"
                onClear={() => onFiltresTickets({ q: "" })}
              />
            </div>
            {erreurTickets ? (
              <div className="notice error" role="alert">
                <p>{erreurTickets}</p>
                <Bouton variante="secondary" desactive={busy || chargement} onClick={onReessayerTickets}>
                  Réessayer la lecture
                </Bouton>
              </div>
            ) : null}
        <div className={styles.filtresBoite} aria-label="Filtres des tickets">
          <label className={styles.champ}>
            <span>Archives</span>
            <select
              value={filtresTickets.archive}
              disabled={chargement}
              onChange={(event) => onFiltresTickets({ archive: event.target.value as FiltresTickets["archive"] })}>
              <option value="actifs">Tickets actifs</option>
              <option value="archives">Tickets archivés</option>
              <option value="tous">Tous les tickets</option>
            </select>
          </label>
          <label className={styles.champ}>
            <span>Statut</span>
            <select
              value={filtresTickets.statut}
              disabled={chargement}
              onChange={(event) => onFiltresTickets({ statut: event.target.value })}>
              <option value="">Tous les statuts</option>
              <option value="ouvert">Ouvert</option>
              <option value="en_cours">En cours</option>
              <option value="resolu">Résolu</option>
            </select>
          </label>
          <label className={styles.champ}>
            <span>Priorité</span>
            <select
              value={filtresTickets.priorite}
              disabled={chargement}
              onChange={(event) => onFiltresTickets({ priorite: event.target.value })}>
              <option value="">Toutes les priorités</option>
              <option value="urgent">Urgente</option>
              <option value="high">Élevée</option>
              <option value="normal">Normale</option>
              <option value="low">Basse</option>
            </select>
          </label>
          <label className={styles.champ}>
            <span>Site client</span>
            <select value={siteTicket} onChange={(event) => setSiteTicket(event.target.value)}>
              <option value="">Tous les sites affichés</option>
              {sitesTickets.map((site) => <option key={site} value={site}>{site}</option>)}
            </select>
          </label>
          <label className={styles.champ}>
            <span>Responsable</span>
            <select
              value={filtresTickets.attribution}
              disabled={chargement}
              onChange={(event) => onFiltresTickets({ attribution: event.target.value })}>
              <option value="">Tous les responsables</option>
              <option value="__non_attribue__">Non attribué</option>
              {responsablesFiltre.map((responsable) => (
                <option key={responsable} value={responsable}>{responsable}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted" role="status">
        {ticketsAffiches.length} ticket{ticketsAffiches.length === 1 ? "" : "s"} affiché{ticketsAffiches.length === 1 ? "" : "s"} sur
        {" "}{tickets.length} de cette page. Les filtres portent sur toute la file ; seul « Site client » filtre la page affichée.
        </p>
        {filtresTicketsActifs && (
        <Bouton
          variante="text"
          onClick={effacerFiltresTickets}>
          Effacer les filtres et la recherche
        </Bouton>
        )}
            {ticketsAffiches.length ? (
              <ul className={stylesMessagerie.conversations} aria-label="Tickets clients">
                {ticketsAffiches.map((ticket) => (
                  <li key={ticket.id}>
                    <LigneConversation
                      nom={ticket.requester_name}
                      extrait={ticket.message}
                      heure={displayRelatif(ticket.created_at)}
                      canal="ticket"
                      enAttenteReponse={ticket.status === "ouvert" && !ticket.archived_at}
                      selectionnee={ticket.id === ticketActifId}
                      onClick={() => {
                        setTicketChoisiId(ticket.id);
                        setFilMobileTicket(true);
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
            {chargement && !ticketsAffiches.length ? (
              <ChargementConsole
                variante="ligne"
                titre="Chargement des tickets"
                description="Lecture de la page et de ses événements auprès du serveur…"
              />
            ) : null}
            {!chargement && !erreurTickets && !ticketsAffiches.length && (
              filtresTickets.archive === "archives" && !filtresTickets.q && !filtresTickets.statut && !filtresTickets.priorite && !filtresTickets.attribution && !siteTicket ? (
                <EtatVide
                  titre="Aucun ticket archivé."
                  description="Les tickets archivés apparaissent ici, séparés des tickets actifs.">
                  <Bouton variante="text" type="button" onClick={() => onFiltresTickets({ archive: "actifs" })}>
                    Voir les tickets actifs
                  </Bouton>
                </EtatVide>
              ) : (
                <EtatVide
                  titre={
                    filtresTicketsActifs
                      ? "Aucun ticket ne correspond à ces filtres."
                      : "Aucun ticket client."
                  }
                  description={
                    filtresTicketsActifs
                      ? "Les filtres portent sur toute la file ; seul « Site client » filtre la page affichée."
                      : undefined
                  }>
                  {filtresTicketsActifs ? (
                    <Bouton variante="text" type="button" onClick={effacerFiltresTickets}>
                      Effacer les filtres et la recherche
                    </Bouton>
                  ) : null}
                </EtatVide>
              )
            )}
            {!chargement && ticketsPagination.pages > 1 ? (
              <Pagination
                page={ticketsPagination.page}
                pages={ticketsPagination.pages}
                total={ticketsPagination.total}
                taille={ticketsPagination.taille}
                libelle="tickets"
                onPage={(page) => onPageTickets(page)}
                onTaille={(taille) => onPageTickets(1, taille)}
                tailles={TAILLES_PAGE_DEMANDES}
              />
            ) : null}
            <Bouton
              variante="ghost"
              type="button"
              disabled={!ticketsAffiches.length || chargement}
              onClick={exporterTickets}>
              Exporter cette page en CSV ({ticketsAffiches.length})
            </Bouton>
          </>
        }>
        <button
          type="button"
          className={stylesMessagerie.retourListe}
          onClick={() => setFilMobileTicket(false)}>
          Retour à la liste
        </button>
        {!ticketActifId ? (
          <SelectionVide aide="Le détail du ticket, son message complet et ses actions apparaîtront ici." />
        ) : null}
        {ticketsAffiches.map((ticket) => (
          <div className="record" key={ticket.id} hidden={ticket.id !== ticketActifId}>
            {/* En-tete de fil : avatar du demandeur, nom, objet en sous-ligne
                avec site, catégorie et priorité en texte ; un seul statut en
                pastille. La réponse reste externe, assumee par la mention
                « Réponse par e-mail » — pas de faux fil ici. */}
            <div className={stylesMessagerie.enteteFil}>
              <span className={`${stylesMessagerie.avatar} ${stylesMessagerie.avatarTicket}`} aria-hidden="true">
                {initialeDe(ticket.requester_name)}
              </span>
              <span className={stylesMessagerie.enteteCorps}>
                <strong>{ticket.requester_name}</strong>
                <span className={stylesMessagerie.enteteSous}>
                  Ticket · {ticket.subject} · {ticket.site_name} · {ETIQUETTE_CATEGORIE_TICKET[ticket.category] ?? ticket.category} · Priorité {ETIQUETTE_PRIORITE_TICKET[ticket.priority].toLowerCase()}
                  {selectionRecherche?.famille === "tickets" && selectionRecherche.ligne.id === ticket.id
                    ? " · Résultat sélectionné"
                    : ""}
                  {ticket.archived_at ? " · Archivé" : ""}
                </span>
              </span>
              <span className="badge">{ETIQUETTE_STATUT_TICKET[ticket.status] ?? ticket.status}</span>
            </div>
            <div className={stylesMessagerie.filMessage}>
            <p className={stylesMessagerie.bulleEntete}>
              <strong>Message du client</strong>
              {" · "}
              <time dateTime={ticket.created_at}>{displayDate(ticket.created_at)}</time>
              {ticket.archived_at ? ` · Archivé le ${displayDate(ticket.archived_at)}` : ""}
            </p>
            <p className={stylesMessagerie.contexteMessage}>{ticket.message}</p>
            </div>
            <div className={stylesMessagerie.reponseMail}>
              <p>
                <strong>Réponse par e-mail.</strong>{" "}
                Pas de conversation ici : votre réponse part dans votre messagerie.
              </p>
              <a
                className="ui-bouton-fantome"
                href={lienMailTicket(ticket)}
              >
                Écrire au client : {ticket.requester_email}
              </a>
            </div>
            <div className={stylesMessagerie.dossierSecondaire}>
              <p className={stylesMessagerie.dossierTitre}>Dossier</p>
            {peutGererSupport ? (
              <select
                value={ticket.status}
                disabled={busy}
                aria-label={`Statut du ticket ${ticket.subject}`}
                onChange={(evenement) => onStatutTicket(ticket, evenement.target.value)}>
                <option value="ouvert">Ouvert</option>
                <option value="en_cours">En cours</option>
                <option value="resolu">Résolu</option>
              </select>
            ) : <p className="muted">Statut : {ETIQUETTE_STATUT_TICKET[ticket.status] ?? ticket.status}</p>}
            <div className={styles.ticketAssignment}>
              {peutGererSupport ? (
                <>
                  <label>
                    Priorité
                    <select
                      value={ticketsModifies[ticket.id]?.priority ?? ticket.priority}
                      disabled={busy}
                      onChange={(event) => setTicketsModifies((current) => ({
                        ...current,
                        [ticket.id]: {
                          priority: prioriteTicket(event.target.value),
                          assignedTo: current[ticket.id]?.assignedTo ?? ticket.assigned_to ?? "",
                        },
                      }))}>
                      <option value="urgent">Urgente</option>
                      <option value="high">Élevée</option>
                      <option value="normal">Normale</option>
                      <option value="low">Basse</option>
                    </select>
                  </label>
                  <label>
                    Administrateur responsable
                    <select
                      value={ticketsModifies[ticket.id]?.assignedTo ?? ticket.assigned_to ?? ""}
                      disabled={busy}
                      onChange={(event) => setTicketsModifies((current) => ({
                        ...current,
                        [ticket.id]: {
                          priority: current[ticket.id]?.priority ?? ticket.priority,
                          assignedTo: event.target.value,
                        },
                      }))}>
                      <option value="">Non attribué</option>
                      {optionsAffectation(ticketsModifies[ticket.id]?.assignedTo ?? ticket.assigned_to ?? "", administrateurs, responsablesTickets).map((administrateur) => (
                        <option key={administrateur} value={administrateur}>{administrateur}</option>
                      ))}
                    </select>
                  </label>
                  {registreIndisponible ? (
                    <span className="muted">
                      Liste des administrateurs indisponible
                      {registreSessionExpiree ? (
                        <>
                          {" : "}
                          {MESSAGE_SESSION_EXPIREE}{" "}
                          <a className="button-secondary" href="/connexion">
                            Se reconnecter
                          </a>
                        </>
                      ) : null}
                    </span>
                  ) : null}
                  <Bouton
                    variante="text"
                    desactive={
                      busy ||
                      ((ticketsModifies[ticket.id]?.priority ?? ticket.priority) === ticket.priority &&
                        (ticketsModifies[ticket.id]?.assignedTo ?? ticket.assigned_to ?? "") === (ticket.assigned_to ?? ""))
                    }
                    onClick={() => {
                      const draft = ticketsModifies[ticket.id];
                      if (!draft) return;
                      void onModifierTicket(ticket, draft.priority, draft.assignedTo.trim() || null).then((ok) => {
                        if (ok) {
                          setTicketsModifies((current) => {
                            const next = { ...current };
                            delete next[ticket.id];
                            return next;
                          });
                        }
                      }).catch((cause: unknown) => {
                        console.error("[panneau-demandes] Enregistrement de l’affectation du ticket échoué.", cause instanceof Error ? cause.message : cause);
                      });
                    }}>
                    Enregistrer l’affectation
                  </Bouton>
                </>
              ) : (
                <p className="muted">
                  Priorité : {ETIQUETTE_PRIORITE_TICKET[ticket.priority]} · Responsable : {ticket.assigned_to ?? "Non attribué"}
                </p>
              )}
            </div>
            <SelecteurSuivi id={ticket.id} libelle={`le ticket ${ticket.subject}`} lectureSeule={!peutGererSupport} />
            {peutGererSupport && (
              <div className={styles.actionsEdition}>
                <Bouton
                  variante="text"
                  desactive={busy}
                  onClick={() => demanderChangementArchiveTicket(ticket)}>
                  {ticket.archived_at ? "Restaurer le ticket" : "Archiver le ticket"}
                </Bouton>
                {roleAutoriseSuppressionTicket(role, ticket) && (
                  <Bouton
                    variante="text"
                    danger
                    desactive={busy}
                    onClick={() => demanderSuppressionTicket(ticket)}>
                    Supprimer le ticket
                  </Bouton>
                )}
              </div>
            )}
            </div>
          </div>
        ))}
      </CarteFile>
      </div>
      ) : null}
      </div>
    </section>
    </SuiviDossiers>
    </SuiviDossiers>
  );
}

export const ETIQUETTE_PRIORITE_TICKET: Record<Ticket["priority"], string> = {
  urgent: "Urgente",
  high: "Élevée",
  normal: "Normale",
  low: "Basse",
};

/** Les statuts de devis proposes comme filtre, avec leur libelle francais. */
const STATUTS_DEVIS_OPTIONS: readonly (readonly [string, string])[] = [
  ["nouveau", ETIQUETTE_STATUT_DEVIS.nouveau],
  ["contacte", ETIQUETTE_STATUT_DEVIS.contacte],
  ["termine", ETIQUETTE_STATUT_DEVIS.termine],
  ["converti", ETIQUETTE_STATUT_DEVIS.converti],
  ["transfere_agence", ETIQUETTE_STATUT_DEVIS.transfere_agence],
];

function prioriteTicket(valeur: string): Ticket["priority"] {
  return valeur === "urgent" || valeur === "high" || valeur === "low" ? valeur : "normal";
}
