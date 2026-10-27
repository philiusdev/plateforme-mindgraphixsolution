/**
 * Onglet « Demandes » : les devis du site vitrine et les tickets clients.
 *
 * ---------------------------------------------------------------------------
 * LA SITUATION, ET CE QU'ON PEUT EN FAIRE
 * ---------------------------------------------------------------------------
 * Les deux files sont paginees cote serveur avec un total exact. La recherche
 * reste un filtre local de la page affichee et son libelle le precise.
 */

import { ChampRecherche, EtatVide, Pagination, Squelette } from "@/components/ui";
import { useState, type ReactNode } from "react";

import styles from "../admin-dashboard.module.css";
import { displayDate, nombre } from "./affichage";
import { exporterListeCsv } from "./export-csv";
import {
  bornerRecherche,
  ETIQUETTE_CATEGORIE_TICKET,
  ETIQUETTE_STATUT_DEVIS,
  ETIQUETTE_STATUT_TICKET,
  TAILLES_PAGE_DEMANDES,
  type Lead,
  type Page,
  type Ticket,
  type ClientTenant,
} from "./contrat";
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

/** Une carte de file : un titre, l'en-tete honnete, et ses lignes. */
function CarteFile({ titre, fenetre, children }: { titre: string; fenetre: ReactNode; children: ReactNode }) {
  return (
    <article className="panel">
      <div className="panel-heading">
        <div><h2>{titre}</h2></div>
      </div>
      {fenetre}
      {children}
    </article>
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
  devis,
  tickets,
  espaces,
  devisPagination,
  ticketsPagination,
  openLeads,
  openTickets,
  chargement,
  recherche,
  onRecherche,
  onStatutDevis,
  onStatutTicket,
  onModifierTicket,
  onConvertir,
  onPageDevis,
  onPageTickets,
  busy,
}: {
  devis: Lead[];
  tickets: Ticket[];
  espaces: ClientTenant[];
  devisPagination: Page;
  ticketsPagination: Page;
  openLeads: number | null;
  openTickets: number | null;
  /** Premiere lecture des deux files : aucune ne s'annonce encore. */
  chargement: boolean;
  recherche: string;
  onRecherche: (valeur: string) => void;
  onStatutDevis: (devis: Lead, statut: string) => void;
  onStatutTicket: (ticket: Ticket, statut: string) => void;
  onModifierTicket: (ticket: Ticket, priority: Ticket["priority"], assignedTo: string | null) => Promise<boolean>;
  onConvertir: (devis: Lead, tenantId: string) => Promise<boolean>;
  onPageDevis: (page: number, taille?: number) => void;
  onPageTickets: (page: number, taille?: number) => void;
  busy: boolean;
}) {
  const texte = recherche.trim().toLocaleLowerCase("fr-FR");
  const [vue, setVue] = useState<"tout" | "demandes" | "tickets">("tout");
  const [statutTicket, setStatutTicket] = useState("");
  const [prioriteTicketFiltre, setPrioriteTicketFiltre] = useState("");
  const [siteTicket, setSiteTicket] = useState("");
  const [responsableTicket, setResponsableTicket] = useState("");
  const devisAffiches = texte ? devis.filter((ligne) => ligneReporte(ligne, texte)) : devis;
  const ticketsAffiches = tickets.filter((ticket) =>
    (!texte || ticketReporte(ticket, texte)) &&
    (!statutTicket || ticket.status === statutTicket) &&
    (!prioriteTicketFiltre || ticket.priority === prioriteTicketFiltre) &&
    (!siteTicket || ticket.site_name === siteTicket) &&
    (!responsableTicket ||
      (responsableTicket === "__non_attribue__" ? !ticket.assigned_to : ticket.assigned_to === responsableTicket)),
  );
  const filtresTicketsActifs = Boolean(
    texte || statutTicket || prioriteTicketFiltre || siteTicket || responsableTicket,
  );
  const effacerFiltresTickets = () => {
    onRecherche("");
    setStatutTicket("");
    setPrioriteTicketFiltre("");
    setSiteTicket("");
    setResponsableTicket("");
  };
  const sitesTickets = [...new Set(tickets.map((ticket) => ticket.site_name))].sort((a, b) => a.localeCompare(b, "fr"));
  const responsablesTickets = [...new Set(tickets.flatMap((ticket) => ticket.assigned_to ? [ticket.assigned_to] : []))]
    .sort((a, b) => a.localeCompare(b, "fr"));
  const [espacesParDemande, setEspacesParDemande] = useState<Record<string, string>>({});
  const [ticketsModifies, setTicketsModifies] = useState<Record<string, { priority: Ticket["priority"]; assignedTo: string }>>({});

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
      ["Nom", "Email", "Téléphone", "Statut", "Reçue le", "Dernier suivi", "Message", "Transférée à l’agence"],
      devisAffiches.map((devis) => [
        devis.name,
        devis.email ?? "",
        devis.phone ?? "",
        ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status,
        devis.created_at,
        devis.updated_at,
        devis.message,
        devis.agency_request_id ? "oui" : "non",
      ]),
    );
  }

  function exporterTickets() {
    if (!ticketsAffiches.length) return;
    exporterListeCsv(
      `tickets-page-${ticketsPagination.page}`,
      ["Sujet", "Site", "Catégorie", "Statut", "Priorité", "Responsable", "Demandeur", "Email", "Créé le", "Message"],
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
        ticket.message,
      ]),
    );
  }

  return (
    <SuiviDossiers type="lead" ids={devis.map((ligne) => ligne.id)}>
    <SuiviDossiers type="ticket" ids={tickets.map((ligne) => ligne.id)}>
    <section className="console-page">
      {/*
        UNE recherche pour les deux files, posee une fois au-dessus des deux
        cartes : deux champs qui pilotent la meme valeur feraient croire a deux
        filtres alors qu'il n'y en a qu'un. Elle est posee ici et non dans une
        carte pour que `data-champ-recherche` ne designe qu'un seul element du
        document — le raccourci « / » cherche le premier, et un doublon serait
        une definition qui tient par hasard.
      */}
      <article className="panel">
        <div className="panel-heading">
          <div>
            <h2>Demandes &amp; tickets</h2>
            <p>
              Gérez les devis du site vitrine et les tickets clients depuis la même
              vue. La recherche porte sur les lignes affichées de la page courante.
            </p>
          </div>
        </div>
        <div className="toolbar" data-champ-recherche="demandes">
          <ChampRecherche
            valeur={recherche}
            onChange={(valeur) => onRecherche(bornerRecherche(valeur))}
            libelle="Rechercher dans les lignes affichées des demandes et des tickets"
            placeholder="Nom, adresse, boutique, mot du message…"
            onClear={() => onRecherche("")}
          />
        </div>
        <div className="tabs" role="group" aria-label="Files de réception affichées">
          {([
            ["tout", "Tout"],
            ["demandes", "Demandes commerciales"],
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
      </article>

      <div className="panel-grid">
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
              <button
                className="ui-bouton-fantome"
                type="button"
                disabled={!devisAffiches.length || chargement}
                onClick={exporterDevis}>
                Exporter cette page en CSV ({devisAffiches.length})
              </button>
            </>
          }>
        {devisAffiches.map((devis) => (
          <div className="record" key={devis.id}>
            <div className="record-title">
              <strong>{devis.name}</strong>
              <span className="badge">{ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status}</span>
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
                  value={espacesParDemande[devis.id] ?? ""}
                  disabled={busy}
                  onChange={(event) => setEspacesParDemande((actuels) => ({
                    ...actuels,
                    [devis.id]: event.target.value,
                  }))}>
                  <option value="">Choisir un espace client actif</option>
                  {espaces.filter((espace) => espace.status === "active").map((espace) => (
                    <option key={espace.id} value={espace.id}>{espace.name}</option>
                  ))}
                </select>
                <button
                  className="text-button"
                  type="button"
                  disabled={busy || !espacesParDemande[devis.id]}
                  onClick={() => {
                    const tenantId = espacesParDemande[devis.id];
                    if (tenantId) void onConvertir(devis, tenantId);
                  }}>
                  Transférer à l’agence
                </button>
                <small>Transfère la demande à l’agence sans inventer de devis ni de signature.</small>
              </>
            )}
            <SelecteurSuivi id={devis.id} libelle={`la demande de ${devis.name}`} />
            {devis.status !== "converti" ? (
              <button
                className="text-button"
                type="button"
                disabled={busy}
                onClick={() => onStatutDevis(devis, devis.status)}>
                Enregistrer un suivi
              </button>
            ) : null}
            {devis.status === "converti" && (
              <small>Cette demande est exclue de la purge automatique des demandes non converties.</small>
            )}
          </div>
        ))}

        {!chargement && !devisAffiches.length && (
          <EtatVide
            titre={devis.length ? "Aucun devis ne correspond à cette recherche." : "Aucune demande de devis."}
            description={devis.length ? "La recherche porte sur les lignes affichées, pas sur toute la file." : undefined}>
            {devis.length ? (
              <button className="text-button" type="button" onClick={() => onRecherche("")}>
                Effacer la recherche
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
        <div className={styles.filtresBoite} aria-label="Filtres des tickets affichés">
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
        <button className="text-button" type="button" onClick={effacerFiltresTickets}>
          Effacer les filtres et la recherche
        </button>
        )}
        {ticketsAffiches.map((ticket) => (
          <div className="record" key={ticket.id}>
            <div className="record-title">
              <strong>{ticket.subject}</strong>
              <span className="badge">{ETIQUETTE_STATUT_TICKET[ticket.status] ?? ticket.status}</span>
              <span className={`badge ${ticket.priority === "urgent" ? "danger" : ""}`}>
                {ETIQUETTE_PRIORITE_TICKET[ticket.priority]}
              </span>
            </div>
            <p>{ticket.site_name} · {ETIQUETTE_CATEGORIE_TICKET[ticket.category] ?? ticket.category}</p>
            <a href={`mailto:${ticket.requester_email}`}>{ticket.requester_name}</a>
            <p>{ticket.message}</p>
            <small>{displayDate(ticket.created_at)}</small>
            <select
              value={ticket.status}
              disabled={busy}
              aria-label={`Statut du ticket ${ticket.subject}`}
              onChange={(evenement) => onStatutTicket(ticket, evenement.target.value)}>
              <option value="ouvert">Ouvert</option>
              <option value="en_cours">En cours</option>
              <option value="resolu">Résolu</option>
            </select>
            <div className={styles.ticketAssignment}>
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
              <button
                className="text-button"
                type="button"
                disabled={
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
              </button>
            </div>
            <SelecteurSuivi id={ticket.id} libelle={`le ticket ${ticket.subject}`} />
          </div>
        ))}

        {!chargement && !ticketsAffiches.length && (
          <EtatVide
            titre={tickets.length ? "Aucun ticket ne correspond à ces filtres." : "Aucun ticket client."}
            description={tickets.length ? "Les filtres portent sur les tickets de la page affichée." : undefined}>
            {tickets.length && filtresTicketsActifs ? (
              <button className="text-button" type="button" onClick={effacerFiltresTickets}>
                Effacer les filtres et la recherche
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
