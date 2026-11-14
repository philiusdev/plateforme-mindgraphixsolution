/**
 * Onglet « Demandes » : les devis du site vitrine et les tickets clients.
 *
 * ---------------------------------------------------------------------------
 * LA SITUATION, ET CE QU'ON PEUT EN FAIRE
 * ---------------------------------------------------------------------------
 * Les deux files sont paginees cote serveur avec un total exact. La recherche
 * reste un filtre local de la page affichee et son libelle le precise.
 */

import { Bouton, ChampRecherche, ChargementConsole, EtatVide, Pagination, Squelette } from "@/components/ui";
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
import { compter, displayDate, nombre } from "./affichage";
import { BarreFiltres, EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { exporterListeCsv } from "./export-csv";
import {
  bornerRecherche,
  ETIQUETTE_CATEGORIE_TICKET,
  ETIQUETTE_STATUT_DEVIS,
  ETIQUETTE_STATUT_TICKET,
  PAGE_VIDE,
  TAILLES_PAGE_DEMANDES,
  type FiltreArchive,
  type Lead,
  type Page,
  type Ticket,
  type ClientTenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { SelecteurSuivi, SuiviDossiers } from "./suivi-dossiers";

function ResumeFile({
  total,
  ouvertes,
  libelleTotal,
  chargement,
}: {
  total: number;
  ouvertes: number | null;
  libelleTotal: string;
  chargement: boolean;
}) {
  return (
    <div className={styles.enteteFile}>
      {chargement ? (
        <Squelette lignes={1} />
      ) : (
        <p className="muted" role="status">
          <strong>{nombre(total)}</strong> {libelleTotal} au total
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

/** Une carte de file : un panneau console, son en-tete, et ses lignes. */
function CarteFile({ titre, fenetre, children }: { titre: string; fenetre: ReactNode; children: ReactNode }) {
  return (
    <PanneauConsole titre={titre}>
      {fenetre}
      {children}
    </PanneauConsole>
  );
}

/**
 * Les devis et les tickets, avec leur fenetre et son compte.
 *
 * Le filtre porte sur ce que la fenetre contient : c'est une recherche de
 * confort (« le nom du client »), pas une recherche dans la file, et son
 * libelle le dit. Un operateur qui cherche une demande de mars ne la trouvera
 * pas ici — il le voit immediatement, plutot que de croire a une base vide.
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
  recherche = "",
  archiveDevis = "actifs",
  archiveTickets = "actifs",
  onRecherche,
  onArchiveDevis,
  onArchiveTickets,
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
  vueInitiale = "tout",
  selectionRecherche = null,
  onEffacerSelectionRecherche,
  onReessayerDevis,
  onReessayerTickets,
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
  recherche?: string;
  archiveDevis?: FiltreArchive;
  archiveTickets?: FiltreArchive;
  onRecherche: (valeur: string) => void;
  onArchiveDevis: (archive: FiltreArchive) => void;
  onArchiveTickets: (archive: FiltreArchive) => void;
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
   * La file a montrer a l'ouverture. « Ouvrir les tickets » depuis la vue
   * d'ensemble ouvre les tickets, pas les deux files melangees ; un clic dans
   * la navigation revient a « tout ».
   */
  vueInitiale?: "tout" | "demandes" | "tickets";
  selectionRecherche?: SelectionDemandesRecherche | null;
  onEffacerSelectionRecherche?: () => void;
  onReessayerDevis: () => void;
  onReessayerTickets: () => void;
}) {
  const texte = recherche.trim().toLocaleLowerCase("fr-FR");
  const peutGererSupport = roleAutorisePermission(role, "support.manage");
  const [vue, setVue] = useState<"tout" | "demandes" | "tickets">(vueInitiale);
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
  const [statutTicket, setStatutTicket] = useState("");
  const [prioriteTicketFiltre, setPrioriteTicketFiltre] = useState("");
  const [siteTicket, setSiteTicket] = useState("");
  const [responsableTicket, setResponsableTicket] = useState("");
  const devisSelectionne = selectionRecherche?.famille === "devis"
    ? devis.find((ligne) => ligne.id === selectionRecherche.ligne.id) ?? selectionRecherche.ligne
    : null;
  const ticketSelectionne = selectionRecherche?.famille === "tickets"
    ? tickets.find((ligne) => ligne.id === selectionRecherche.ligne.id) ?? selectionRecherche.ligne
    : null;
  const devisAffiches = [
    ...(devisSelectionne ? [devisSelectionne] : []),
    ...devis.filter((ligne) =>
      ligne.id !== devisSelectionne?.id && (!texte || ligneReporte(ligne, texte)),
    ),
  ];
  const ticketsAffiches = [
    ...(ticketSelectionne ? [ticketSelectionne] : []),
    ...tickets.filter((ticket) =>
      ticket.id !== ticketSelectionne?.id &&
    (!texte || ticketReporte(ticket, texte)) &&
    (!statutTicket || ticket.status === statutTicket) &&
    (!prioriteTicketFiltre || ticket.priority === prioriteTicketFiltre) &&
    (!siteTicket || ticket.site_name === siteTicket) &&
    (!responsableTicket ||
      (responsableTicket === "__non_attribue__" ? !ticket.assigned_to : ticket.assigned_to === responsableTicket)),
    ),
  ];
  const filtresTicketsActifs = Boolean(
    texte || statutTicket || prioriteTicketFiltre || siteTicket || responsableTicket || archiveTickets !== "actifs",
  );
  const effacerFiltresTickets = () => {
    onRecherche("");
    setStatutTicket("");
    setPrioriteTicketFiltre("");
    setSiteTicket("");
    setResponsableTicket("");
    if (archiveTickets !== "actifs") onArchiveTickets("actifs");
  };
  const sitesTickets = [...new Set(tickets.map((ticket) => ticket.site_name))].sort((a, b) => a.localeCompare(b, "fr"));
  const responsablesTickets = [...new Set(tickets.flatMap((ticket) => ticket.assigned_to ? [ticket.assigned_to] : []))]
    .sort((a, b) => a.localeCompare(b, "fr"));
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
            typeof corps?.error === "string"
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
            && espace.status === "active",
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

  const espacesDestinataires = new Map<string, Pick<ClientTenant, "id" | "name">>();
  for (const espace of espaces) {
    if (espace.status === "active") espacesDestinataires.set(espace.id, { id: espace.id, name: espace.name });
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
      action: () => onSupprimerDevis(devis),
    });
  }

  function demanderSuppressionTicket(ticket: Ticket) {
    confirmer({
      titre: `Supprimer le ticket « ${ticket.subject} » ?`,
      description: "Le ticket et son suivi seront définitivement supprimés. Archivez-le plutôt pour conserver une trace.",
      libelleConfirmer: `Supprimer le ticket « ${ticket.subject} »`,
      ton: "rouge",
      action: () => onSupprimerTicket(ticket),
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
        surtitre="Console · Support"
        titre="Demandes et tickets"
        compteur={devisPagination.total + ticketsPagination.total}
        description="Gérez les devis et les tickets depuis un même espace. Archiver une demande la retire de la file active, sans la supprimer ni désactiver le site client ; vous pouvez la restaurer. La recherche filtre la page affichée."
      />
      {selectionRecherche ? (
        <p className="notice success" role="status">
          Résultat ouvert depuis la recherche globale :{" "}
          <strong>{selectionRecherche.famille === "devis" ? selectionRecherche.ligne.name : selectionRecherche.ligne.subject}</strong>.
          {onEffacerSelectionRecherche ? (
            <>{" "}<button className="text-button" type="button" onClick={onEffacerSelectionRecherche}>Fermer ce résultat</button></>
          ) : null}
        </p>
      ) : null}
      <GrilleKpi>
        <KpiConsole
          icone="ticket"
          ton="bleu"
          libelle="Demandes de devis"
          valeur={nombre(devisPagination.total)}
          note={openLeads === null ? "file complète" : compter(openLeads, "ouverte", "ouvertes")}
        />
        <KpiConsole
          icone="alerte"
          ton="orange"
          libelle="Tickets"
          valeur={nombre(ticketsPagination.total)}
          note={openTickets === null ? "file complète" : compter(openTickets, "ouvert", "ouverts")}
        />
        <KpiConsole
          icone="check"
          ton="vert"
          libelle="Sur cette page"
          valeur={devisAffiches.length + ticketsAffiches.length}
          note="demandes et tickets affichés"
        />
        <KpiConsole
          icone="horloge"
          ton={openLeads !== null && openTickets !== null && openLeads + openTickets > 0 ? "orange" : "vert"}
          libelle="File active"
          valeur={
            openLeads === null || openTickets === null
              ? "—"
              : nombre(openLeads + openTickets)
          }
          note="demandes et tickets à traiter"
        />
      </GrilleKpi>
      <BarreFiltres>
        <div style={{ flex: "1 1 var(--ui-card-min-width)", minWidth: 0 }} data-champ-recherche="demandes">
          <ChampRecherche
            valeur={recherche}
            onChange={(valeur) => onRecherche(bornerRecherche(valeur))}
            libelle="Rechercher"
            placeholder="Nom, e-mail, boutique ou contenu"
            onClear={() => onRecherche("")}
          />
        </div>
        <div className="tabs" role="group" aria-label="Files affichées">
          {([
            ["tout", "Tout"],
            ["demandes", "Demandes"],
            ["tickets", "Tickets"],
          ] as const).map(([identifiant, libelle]) => (
            <button
              key={identifiant}
              type="button"
              className={vue === identifiant ? "active" : ""}
              aria-pressed={vue === identifiant}
              onClick={() => setVue(identifiant)}>
              {libelle}
            </button>
          ))}
        </div>
      </BarreFiltres>

      {/* Une seule file affichee prend toute la largeur : la grille a deux
          colonnes laissait sinon une moitie d'ecran vide a cote d'elle. */}
      <div className="panel-grid" style={vue === "tout" ? undefined : { gridTemplateColumns: "minmax(0, 1fr)" }}>
      {vue !== "tickets" && (
      <CarteFile
        titre="Devis du site vitrine"
        fenetre={
            <>
              <ResumeFile
                total={devisPagination.total}
                ouvertes={openLeads}
                chargement={chargement}
                libelleTotal="demandes de devis"
              />
              <p className="muted">
                Les demandes actives sont conservées jusqu’à leur clôture. Une demande clôturée sans contrat
                est supprimée après 24 mois sans suivi enregistré; « Converti en contrat » l’exclut de cette purge.
              </p>
              <div className={styles.filtresBoite} aria-label="Archives des demandes de devis">
                <label className={styles.champ}>
                  <span>Afficher</span>
                  <select
                    value={archiveDevis}
                    disabled={chargement}
                    onChange={(event) => onArchiveDevis(event.target.value as FiltreArchive)}>
                    <option value="actifs">Demandes actives</option>
                    <option value="archives">Demandes archivées</option>
                    <option value="tous">Toutes les demandes</option>
                  </select>
                </label>
              </div>
              <button
                className="ui-bouton-fantome"
                type="button"
                disabled={!devisAffiches.length || chargement}
                onClick={exporterDevis}>
                Exporter cette page en CSV ({devisAffiches.length})
              </button>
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
            </>
          }>
        {erreurDevis ? (
          <div className="notice error" role="alert">
            <p>{erreurDevis}</p>
            <Bouton variante="secondary" desactive={busy || chargement} onClick={onReessayerDevis}>
              Réessayer la lecture
            </Bouton>
          </div>
        ) : null}
        {devisAffiches.map((devis) => (
          <div className="record" key={devis.id}>
            <div className="record-title">
              <strong>{devis.name}</strong>
              {selectionRecherche?.famille === "devis" && selectionRecherche.ligne.id === devis.id
                ? <span className="badge">Résultat sélectionné</span>
                : null}
              <span className="badge">{ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status}</span>
              {devis.archived_at && <span className="badge">Archivée</span>}
            </div>
            {devis.email ? (
              <a href={`mailto:${devis.email}`}>{devis.email}</a>
            ) : (
              <span className="muted">email non indiqué</span>
            )}
            {devis.phone && (
              <a className="record-phone" href={`tel:${devis.phone.replace(/[ .-]/g, "")}`}>{devis.phone}</a>
            )}
            <p>{devis.message}</p>
            <small>
              Reçue le {displayDate(devis.created_at)} · Dernier suivi enregistré le {displayDate(devis.updated_at)}
              {devis.archived_at ? ` · Archivée le ${displayDate(devis.archived_at)}` : ""}
            </small>
            {devis.status !== "converti" ? (
              <select
                value={devis.status}
                disabled={busy}
                aria-label={`Statut du devis de ${devis.name}`}
                onChange={(evenement) => onStatutDevis(devis, evenement.target.value)}>
                <option value="nouveau">Nouveau</option>
                <option value="contacte">Contacté</option>
                <option value="termine">Terminé</option>
              </select>
            ) : <span className="badge">Converti</span>}
            {devis.agency_request_id ? (
              <p className="notice success" role="status">
                Demande transférée à l’agence. Le contrat sera créé après émission et acceptation d’un devis.
              </p>
            ) : (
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
                  desactive={busy}
                  onClick={() => {
                    const tenantId = espacesParDemande[devis.id]?.id;
                    if (tenantId) void onConvertir(devis, tenantId);
                  }}>
                  Transférer à l’agence
                </Bouton>
                <small>Transfère la demande à l’agence sans inventer de devis ni de signature.</small>
              </>
            )}
            <SelecteurSuivi id={devis.id} libelle={`la demande de ${devis.name}`} />
            {devis.status !== "converti" ? (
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
                  onClick={() => void onArchiverDevis(devis, !devis.archived_at)}>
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
        ))}

        {!chargement && !erreurDevis && !devisAffiches.length && (
          <EtatVide
            titre={
              devis.length
                ? "Aucun devis ne correspond à cette recherche."
                : archiveDevis === "archives"
                  ? "Aucune demande archivée."
                  : "Aucune demande de devis."
            }
            description={
              devis.length
                ? "La recherche porte sur les lignes affichées, pas sur toute la file."
                : archiveDevis === "archives"
                  ? "Les demandes archivées apparaissent ici, séparées des demandes actives."
                  : undefined
            }>
            {devis.length ? (
              <Bouton
                variante="text"
                onClick={() => onRecherche("")}>
                Effacer la recherche
              </Bouton>
            ) : archiveDevis !== "actifs" ? (
              <button className="text-button" type="button" onClick={() => onArchiveDevis("actifs")}>
                Voir les demandes actives
              </button>
            ) : null}
          </EtatVide>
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
      </CarteFile>
      )}

      {vue !== "demandes" && (
      <CarteFile
        titre="Tickets clients"
        fenetre={
          <>
            <ResumeFile
              total={ticketsPagination.total}
              ouvertes={openTickets}
              chargement={chargement}
              libelleTotal="tickets clients"
            />
            <p className="muted">Les urgences et priorités élevées apparaissent en premier. L’attribution est réservée aux rôles owner, administrator et support actifs.</p>
            <button
              className="ui-bouton-fantome"
              type="button"
              disabled={!ticketsAffiches.length || chargement}
              onClick={exporterTickets}>
              Exporter cette page en CSV ({ticketsAffiches.length})
            </button>
          </>
        }>
        {erreurTickets ? (
          <div className="notice error" role="alert">
            <p>{erreurTickets}</p>
            <Bouton variante="secondary" desactive={busy || chargement} onClick={onReessayerTickets}>
              Réessayer la lecture
            </Bouton>
          </div>
        ) : null}
        <div className={styles.filtresBoite} aria-label="Filtres des tickets affichés">
          <label className={styles.champ}>
            <span>Archives</span>
            <select
              value={archiveTickets}
              disabled={chargement}
              onChange={(event) => onArchiveTickets(event.target.value as FiltreArchive)}>
              <option value="actifs">Tickets actifs</option>
              <option value="archives">Tickets archivés</option>
              <option value="tous">Tous les tickets</option>
            </select>
          </label>
          <label className={styles.champ}>
            <span>Statut</span>
            <select value={statutTicket} onChange={(event) => setStatutTicket(event.target.value)}>
              <option value="">Tous les statuts</option>
              <option value="ouvert">Ouvert</option>
              <option value="en_cours">En cours</option>
              <option value="resolu">Résolu</option>
            </select>
          </label>
          <label className={styles.champ}>
            <span>Priorité</span>
            <select value={prioriteTicketFiltre} onChange={(event) => setPrioriteTicketFiltre(event.target.value)}>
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
            <select value={responsableTicket} onChange={(event) => setResponsableTicket(event.target.value)}>
              <option value="">Tous les responsables</option>
              <option value="__non_attribue__">Non attribué</option>
              {responsablesTickets.map((responsable) => (
                <option key={responsable} value={responsable}>{responsable}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted" role="status">
        {ticketsAffiches.length} ticket{ticketsAffiches.length === 1 ? "" : "s"} affiché{ticketsAffiches.length === 1 ? "" : "s"} sur
        {" "}{tickets.length} de cette page. Les filtres ne recherchent pas dans les autres pages.
        </p>
        {filtresTicketsActifs && (
        <Bouton
          variante="text"
          onClick={effacerFiltresTickets}>
          Effacer les filtres et la recherche
        </Bouton>
        )}
        {ticketsAffiches.map((ticket) => (
          <div className="record" key={ticket.id}>
            <div className="record-title">
              <strong>{ticket.subject}</strong>
              {selectionRecherche?.famille === "tickets" && selectionRecherche.ligne.id === ticket.id
                ? <span className="badge">Résultat sélectionné</span>
                : null}
              <span className="badge">{ETIQUETTE_STATUT_TICKET[ticket.status] ?? ticket.status}</span>
              <span className={`badge ${ticket.priority === "urgent" ? "danger" : ""}`}>
                {ETIQUETTE_PRIORITE_TICKET[ticket.priority]}
              </span>
              {ticket.archived_at && <span className="badge">Archivé</span>}
            </div>
            <p>{ticket.site_name} · {ETIQUETTE_CATEGORIE_TICKET[ticket.category] ?? ticket.category}</p>
            <a href={`mailto:${ticket.requester_email}`}>{ticket.requester_name}</a>
            <p>{ticket.message}</p>
            <small>
              {displayDate(ticket.created_at)}
              {ticket.archived_at ? ` · Archivé le ${displayDate(ticket.archived_at)}` : ""}
            </small>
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
                    <input
                      type="email"
                      autoComplete="off"
                      maxLength={254}
                      value={ticketsModifies[ticket.id]?.assignedTo ?? ticket.assigned_to ?? ""}
                      disabled={busy}
                      placeholder="Non attribué"
                      onChange={(event) => setTicketsModifies((current) => ({
                        ...current,
                        [ticket.id]: {
                          priority: current[ticket.id]?.priority ?? ticket.priority,
                          assignedTo: event.target.value,
                        },
                      }))} />
                  </label>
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
                  onClick={() => void onArchiverTicket(ticket, !ticket.archived_at)}>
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
        ))}

        {!chargement && !erreurTickets && !ticketsAffiches.length && (
          <EtatVide
            titre={
              tickets.length
                ? "Aucun ticket ne correspond à ces filtres."
                : archiveTickets === "archives"
                  ? "Aucun ticket archivé."
                  : "Aucun ticket client."
            }
            description={
              tickets.length
                ? "Les filtres portent sur les tickets de la page affichée."
                : archiveTickets === "archives"
                  ? "Les tickets archivés apparaissent ici, séparés des tickets actifs."
                  : undefined
            }>
            {tickets.length && filtresTicketsActifs ? (
              <button className="text-button" type="button" onClick={effacerFiltresTickets}>
                Effacer les filtres et la recherche
              </button>
            ) : archiveTickets !== "actifs" ? (
              <button className="text-button" type="button" onClick={() => onArchiveTickets("actifs")}>
                Voir les tickets actifs
              </button>
            ) : null}
          </EtatVide>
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
      </CarteFile>
      )}
      </div>
    </section>
    </SuiviDossiers>
    </SuiviDossiers>
  );
}

const ETIQUETTE_PRIORITE_TICKET: Record<Ticket["priority"], string> = {
  urgent: "Urgente",
  high: "Élevée",
  normal: "Normale",
  low: "Basse",
};

function prioriteTicket(valeur: string): Ticket["priority"] {
  return valeur === "urgent" || valeur === "high" || valeur === "low" ? valeur : "normal";
}

/** Une demande porte sur le nom, l'adresse, le telephone et le message. */
function ligneReporte(devis: Lead, texte: string): boolean {
  return [devis.name, devis.email ?? "", devis.phone ?? "", devis.message, devis.status]
    .join(" ")
    .toLocaleLowerCase("fr-FR")
    .includes(texte);
}

/** Un ticket porte sur son objet, sa boutique, son auteur et son message. */
function ticketReporte(ticket: Ticket, texte: string): boolean {
  return [
    ticket.subject,
    ticket.message,
    ticket.site_name,
    ticket.requester_name,
    ticket.requester_email,
    ticket.category,
    ticket.status,
    ticket.priority,
    ticket.assigned_to ?? "",
  ]
    .join(" ")
    .toLocaleLowerCase("fr-FR")
    .includes(texte);
}
