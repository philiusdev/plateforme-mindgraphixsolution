/**
 * Onglet « Demandes » : les devis du site vitrine et les tickets clients.
 *
 * ---------------------------------------------------------------------------
 * LA SITUATION, ET CE QU'ON PEUT EN FAIRE
 * ---------------------------------------------------------------------------
 * Les deux files sont paginees cote serveur avec un total exact. La recherche
 * reste un filtre local de la page affichee et son libelle le precise.
 */

import { ChampRecherche, EtatVide, Pagination } from "@/components/ui";
import { useState, type ReactNode } from "react";

import styles from "../admin-dashboard.module.css";
import { displayDate, nombre } from "./affichage";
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
      <p className="muted" role="status">
        {chargement ? (
          <>Chargement des {libelleTotal}…</>
        ) : (
          <>
            <strong>{nombre(total)}</strong> {libelleTotal} au total
            {ouvertes === null ? "." : <> ; <strong>{nombre(ouvertes)}</strong> en attente.</>}
          </>
        )}
      </p>
    </div>
  );
}

/** Une carte de file : un titre, l'en-tete honnete, et ses lignes. */
function CarteFile({ titre, fenetre, children }: { titre: string; fenetre: ReactNode; children: ReactNode }) {
  return (
    <article className="panel">
      <h2>{titre}</h2>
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
  onConvertir: (devis: Lead, tenantId: string) => Promise<boolean>;
  onPageDevis: (page: number, taille?: number) => void;
  onPageTickets: (page: number, taille?: number) => void;
  busy: boolean;
}) {
  const texte = recherche.trim().toLocaleLowerCase("fr-FR");
  const devisAffiches = texte ? devis.filter((ligne) => ligneReporte(ligne, texte)) : devis;
  const ticketsAffiches = texte ? tickets.filter((ligne) => ticketReporte(ligne, texte)) : tickets;
  const [espacesParDemande, setEspacesParDemande] = useState<Record<string, string>>({});

  return (
    <SuiviDossiers type="lead" ids={devis.map((ligne) => ligne.id)}>
    <SuiviDossiers type="ticket" ids={tickets.map((ligne) => ligne.id)}>
    <section className="support-grid">
      {/*
        UNE recherche pour les deux files, posee une fois au-dessus des deux
        cartes : deux champs qui pilotent la meme valeur feraient croire a deux
        filtres alors qu'il n'y en a qu'un. Elle est posee ici et non dans une
        carte pour que `data-champ-recherche` ne designe qu'un seul element du
        document — le raccourci « / » cherche le premier, et un doublon serait
        une definition qui tient par hasard.
      */}
      <div className="pleine-largeur" data-champ-recherche="demandes">
        <div className={styles.barre}>
          <ChampRecherche
            valeur={recherche}
            onChange={(valeur) => onRecherche(bornerRecherche(valeur))}
            libelle="Rechercher dans les lignes affichées des demandes et des tickets"
            placeholder="Nom, adresse, boutique, mot du message…"
            onClear={() => onRecherche("")}
          />
        </div>
        <p className="muted">
          La recherche porte sur les lignes affichées de la page courante. Utilisez la pagination
          de chaque file pour parcourir les autres demandes.
        </p>
      </div>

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
            </>
          }>
        {devisAffiches.map((devis) => (
          <div className="record" key={devis.id}>
            <div className="record-title">
              <strong>{devis.name}</strong>
              <span className="badge">{ETIQUETTE_STATUT_DEVIS[devis.status] ?? devis.status}</span>
            </div>
            <a href={`mailto:${devis.email}`}>{devis.email}</a>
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

      <CarteFile
        titre="Tickets clients"
        fenetre={
          <ResumeFile
            total={ticketsPagination.total}
            ouvertes={openTickets}
            chargement={chargement}
            libelleTotal="tickets clients"
          />
        }>
        {ticketsAffiches.map((ticket) => (
          <div className="record" key={ticket.id}>
            <div className="record-title">
              <strong>{ticket.subject}</strong>
              <span className="badge">{ETIQUETTE_STATUT_TICKET[ticket.status] ?? ticket.status}</span>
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
            <SelecteurSuivi id={ticket.id} libelle={`le ticket ${ticket.subject}`} />
          </div>
        ))}

        {!chargement && !ticketsAffiches.length && (
          <EtatVide
            titre={tickets.length ? "Aucun ticket ne correspond à cette recherche." : "Aucun ticket client."}
            description={tickets.length ? "La recherche porte sur les lignes affichées, pas sur toute la file." : undefined}>
            {tickets.length ? (
              <button className="text-button" type="button" onClick={() => onRecherche("")}>
                Effacer la recherche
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
    </section>
    </SuiviDossiers>
    </SuiviDossiers>
  );
}

/** Une demande porte sur le nom, l'adresse, le telephone et le message. */
function ligneReporte(devis: Lead, texte: string): boolean {
  return [devis.name, devis.email, devis.phone ?? "", devis.message, devis.status]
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
  ]
    .join(" ")
    .toLocaleLowerCase("fr-FR")
    .includes(texte);
}
