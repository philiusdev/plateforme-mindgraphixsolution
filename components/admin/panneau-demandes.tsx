/**
 * Onglet « Demandes » : les devis du site vitrine et les tickets clients.
 *
 * ---------------------------------------------------------------------------
 * LA SITUATION, ET CE QU'ON PEUT EN FAIRE
 * ---------------------------------------------------------------------------
 * Les sections `leads` et `tickets` ne sont PAS paginees cote serveur :
 * `lireLeads` et `lireTickets` font un `limit(50)` et renvoient les cinquante
 * plus recentes, tous statuts confondus. Le fichier serveur appartient a un autre
 * agent, donc cet ecran ne peut pas demander une page de plus — et il ne peut
 * surtout pas inventer une pagination sur une fenetre qu'il ne controle pas :
 * « page 3 sur 12 » au-dessus de cinquante lignes serait un bouton qui ne fait
 * rien, c'est-a-dire une panne presentee comme une fonctionnalite.
 *
 * Restent deux choses honnetes, et cet onglet les fait toutes les deux :
 *
 *   1. le compte exact. La section `metrics` porte `open_leads` et
 *      `open_tickets`, calcules par la base sur la table entiere. Il n'a aucune
 *      limite : c'est le nombre de travail, affiche tel quel, y compris quand il
 *      depasse de loin la fenetre ;
 *   2. l'ecart, nomme. Ce qui n'est pas dans la fenetre est compte et dit, avec
 *      la consequence — la fenetre glisse a chaque demande traitee, donc le reste
 *      de la file se traite sans jamais pretendre qu'on peut le parcourir d'un
 *      coup.
 *
 * C'est aussi pourquoi la recherche de cet onglet filtre les lignes AFFICHEES et
 * dit qu'elle le fait : promis sur la file entiere, elle manquerait de resultat
 * sans jamais l'annoncer.
 */

import { ChampRecherche, EtatVide } from "@/components/ui";
import type { ReactNode } from "react";

import styles from "../admin-dashboard.module.css";
import { displayDate, nombre } from "./affichage";
import {
  bornerRecherche,
  ETIQUETTE_CATEGORIE_TICKET,
  ETIQUETTE_STATUT_DEVIS,
  ETIQUETTE_STATUT_TICKET,
  PLAFOND_FILE,
  type Lead,
  type Ticket,
} from "./contrat";

/**
 * L'en-tete honnete d'une file bornee par le serveur.
 *
 * Trois nombres, trois roles, et un avertissement qui n'apparait que lorsqu'il
 * reste du travail hors de la fenetre :
 *
 *   - `total`      le compte exact de la base (`metrics`), jamais la longueur du
 *                  tableau affiche ;
 *   - `recues`     ce que l'API a renvoye, donc au plus `PLAFOND_FILE` ;
 *   - `dansFenetre` ce qui reste a traiter parmi ces lignes-la.
 *
 * `mouvement` nomme l'action qui fait avancer la file. C'est le renvoi utile :
 * il n'existe pas d'autre ecran qui affiche le reste de la file, et la seule
 * maniere d'y acceder est de traiter ce qu'on a sous les yeux.
 */
function FileLimitee({
  total,
  recues,
  dansFenetre,
  libelleTotal,
  mouvement,
  chargement,
}: {
  total: number | null;
  recues: number;
  dansFenetre: number;
  libelleTotal: string;
  mouvement: string;
  chargement: boolean;
}) {
  const horsFenetre = total === null ? null : Math.max(0, total - dansFenetre);

  return (
    <div className={styles.enteteFile}>
      <p className="muted" role="status">
        {chargement ? (
          <>Chargement des {libelleTotal}…</>
        ) : total === null ? (
          <>
            Le nombre de {libelleTotal} n’a pas pu être compté : la mesure reste « — », et cette
            liste ne dit rien du reste de la file.
          </>
        ) : (
          <>
            <strong>{nombre(total)}</strong> {libelleTotal} en attente sur toute la base. L’API n’en
            renvoie que les {PLAFOND_FILE} plus récentes : la liste ci-dessous montre {recues}{" "}
            ligne(s), dont <strong>{nombre(dansFenetre)}</strong> encore à traiter.
          </>
        )}
      </p>

      {horsFenetre !== null && horsFenetre > 0 ? (
        <p className="notice warning" role="status">
          <strong>{nombre(horsFenetre)}</strong> {libelleTotal} attend(nt) hors de cette fenêtre :
          l’API ne les renvoie pas, donc cet écran ne peut pas les afficher.{mouvement} Il n’existe
          pas d’autre écran qui montre le reste de la file.
        </p>
      ) : null}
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
  openLeads,
  openTickets,
  chargement,
  recherche,
  onRecherche,
  onStatutDevis,
  onStatutTicket,
  busy,
}: {
  devis: Lead[];
  tickets: Ticket[];
  openLeads: number | null;
  openTickets: number | null;
  /** Premiere lecture des deux files : aucune ne s'annonce encore. */
  chargement: boolean;
  recherche: string;
  onRecherche: (valeur: string) => void;
  onStatutDevis: (devis: Lead, statut: string) => void;
  onStatutTicket: (ticket: Ticket, statut: string) => void;
  busy: boolean;
}) {
  const texte = recherche.trim().toLocaleLowerCase("fr-FR");
  const devisAffiches = texte ? devis.filter((ligne) => ligneReporte(ligne, texte)) : devis;
  const ticketsAffiches = texte ? tickets.filter((ligne) => ticketReporte(ligne, texte)) : tickets;

  return (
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
          La recherche porte sur les lignes affichées des deux files, pas sur leur total : chaque
          liste est une fenêtre des {PLAFOND_FILE} plus récentes.
        </p>
      </div>

      <CarteFile
        titre="Devis du site vitrine"
        fenetre={
          <FileLimitee
            total={openLeads}
            recues={devis.length}
            dansFenetre={devis.filter((ligne) => ligne.status === "nouveau").length}
            chargement={chargement}
            libelleTotal="demandes « nouveau »"
            mouvement=" Chaque demande passée à « Contacté » ou « Terminé » fait entrer la suivante dans la fenêtre."
          />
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
            <small>{displayDate(devis.created_at)}</small>
            <select
              value={devis.status}
              disabled={busy}
              aria-label={`Statut du devis de ${devis.name}`}
              onChange={(evenement) => onStatutDevis(devis, evenement.target.value)}>
              <option value="nouveau">Nouveau</option>
              <option value="contacte">Contacté</option>
              <option value="termine">Terminé</option>
            </select>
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
      </CarteFile>

      <CarteFile
        titre="Tickets clients"
        fenetre={
          <FileLimitee
            total={openTickets}
            recues={tickets.length}
            dansFenetre={tickets.filter((ligne) => ligne.status === "ouvert").length}
            chargement={chargement}
            libelleTotal="tickets « ouvert »"
            mouvement=" Chaque ticket passé à « En cours » ou « Résolu » fait entrer le suivant dans la fenêtre."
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
      </CarteFile>
    </section>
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
