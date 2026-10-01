/**
 * Onglet « Clients & sites ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * C'etait le plus long des sept panneaux : la barre de filtres, le tableau des
 * boutiques, la pagination et la liste des espaces qui les portent — donc deux
 * jeux de filtres et deux paginations dans un seul composant de neuf onglets.
 * Une colonne aussi longue, qui ne detient aucun etat propre et ne s'ecrit
 * nulle part ailleurs, rend le reste de l'ecran difficile a relire.
 *
 * Le panneau ne fait qu'assembler : la recherche, le tri et les bornes viennent
 * du parent, il ne connait pas l'API. Il tient une chose en propre — la liste des
 * espaces, dont la barre de filtres est partagee avec trois autres onglets et ne
 * peut donc pas etre redefinie ici.
 */

import { ChampRecherche, EtatVide, Pagination, Squelette, TableauDonnees, type ColonneTableau } from "@/components/ui";

import styles from "../admin-dashboard.module.css";
import { displayDate, etatSiteBadge } from "./affichage";
import {
  bornerRecherche,
  ETATS_SITE,
  prochainTri,
  TAILLES_PAGE,
  type FiltresEspaces,
  type FiltresSites,
  type Page,
  type Site,
  type Tenant,
} from "./contrat";
import type { DemandeConfirmation } from "./etats";
import { ListeEspaces } from "./liste-espaces";

export type PropsPanneauSites = {
  sites: Site[];
  pagination: Page;
  filtres: FiltresSites;
  onFiltres: (patch: Partial<FiltresSites>) => void;
  espaces: Tenant[];
  paginationEspaces: Page;
  filtresEspaces: FiltresEspaces;
  onFiltresEspaces: (patch: Partial<FiltresEspaces>) => void;
  busy: boolean;
  /** Premiere lecture des sections de cet onglet : le tableau est un squelette. */
  chargement: boolean;
  onRenommer: (site: Site, name: string) => void;
  onStatutEspace: (espace: Tenant, statut: string) => void;
  confirmer: (demande: DemandeConfirmation) => void;
};

/**
 * Les sites, leurs colonnes triables, et les espaces qui les portent.
 *
 * Deux colonnes sont triables : « Boutique » par nom, « Dernier appel » par
 * date de dernier appel. Elles portent des valeurs que la ligne affiche
 * reellement — l'API accepte aussi un tri par date de creation des sites, mais
 * elle ne renvoie pas cette colonne : un en-tete « trie » sur une valeur absente
 * donnerait un ordre qu'aucune ligne ne permet de verifier.
 *
 * Le choix de la colonne et celui du sens sont deux decisions, donc deux etats
 * distincts : le composant de tri les enchaine, et un premier clic sur une
 * colonne donne toujours l'ordre croissant, parce que c'est l'ordre de lecture
 * d'une liste nommee.
 */
export function PanneauSites({
  sites,
  pagination,
  filtres,
  onFiltres,
  espaces,
  paginationEspaces,
  filtresEspaces,
  onFiltresEspaces,
  busy,
  chargement,
  onRenommer,
  onStatutEspace,
  confirmer,
}: PropsPanneauSites) {
  const filtre = filtres.saisie || filtres.etat;

  const colonnes: ColonneTableau<Site>[] = [
    {
      cle: "boutique",
      titre: "Boutique",
      rendu: (site) => (
        <>
          <strong>{site.name}</strong>
          <small>{site.tenant?.name ?? "Client"} · {site.tenant?.slug ?? ""}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "name",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "name", "name")),
    },
    { cle: "etat", titre: "État", rendu: (site) => etatSiteBadge(site) },
    {
      cle: "adresse",
      titre: "Adresse publique",
      rendu: (site) =>
        site.url ? (
          <a href={site.url} target="_blank" rel="noreferrer noopener">
            {site.url.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          <span className="muted">Adresse inconnue</span>
        ),
    },
    {
      cle: "appel",
      titre: "Dernier appel",
      rendu: (site) => (
        <>
          <span className={site.actif ? "" : "muted"}>{site.actif ? "Actif" : "En attente de visite"}</span>
          <small>Dernier appel {displayDate(site.last_seen_at)}</small>
        </>
      ),
      triable: true,
      triActif: filtres.tri === "last_seen_at",
      sensTri: filtres.sens,
      onTri: () => onFiltres(prochainTri(filtres.tri, filtres.sens, "last_seen_at", "name")),
    },
    { cle: "version", titre: "Version", rendu: (site) => site.template_version },
    {
      cle: "acces",
      titre: "Accès",
      rendu: (site) => (
        <button
          className="text-button"
          type="button"
          disabled={busy}
          onClick={() => {
            const name = window.prompt("Nom affiché du site", site.name);
            if (name?.trim()) onRenommer(site, name.trim());
          }}>
          Renommer
        </button>
      ),
    },
  ];

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Clients et sites</h2>
          <p className="muted">État de liaison, activité récente et accès des boutiques.</p>
        </div>
      </div>

      <div className={styles.barre} data-champ-recherche="sites">
        <ChampRecherche
          valeur={filtres.saisie}
          onChange={(valeur) => onFiltres({ saisie: bornerRecherche(valeur) })}
          libelle="Rechercher un site"
          placeholder="Nom de la boutique ou adresse publique"
          onClear={() => onFiltres({ saisie: "", etat: "" })}
        />
        <div className={styles.champ}>
          <label htmlFor="etat-sites">État</label>
          <select id="etat-sites" value={filtres.etat} onChange={(evenement) => onFiltres({ etat: evenement.target.value })}>
            {ETATS_SITE.map((option) => (
              <option key={option.valeur} value={option.valeur}>{option.libelle}</option>
            ))}
          </select>
        </div>
      </div>

      {chargement ? (
        <Squelette lignes={filtres.taille > 20 ? 10 : 6} colonnes={6} />
      ) : (
        <TableauDonnees colonnes={colonnes} lignes={sites} cleLigne={(site) => site.id} resume="boutiques affichées">
          <EtatVide
            titre={filtre ? "Aucun site ne correspond à cette recherche." : "Aucun site enregistré."}
            description={filtre ? "Le nom, l’adresse publique ou l’état filterrent la liste côté serveur." : undefined}>
            {filtre ? (
              <button className="text-button" type="button" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                Effacer la recherche et le filtre
              </button>
            ) : null}
          </EtatVide>
        </TableauDonnees>
      )}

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

      <div className="tenant-list">
        <h3>Accès aux clients</h3>
        <ListeEspaces
          suffixe="sites"
          filtres={filtresEspaces}
          onFiltres={onFiltresEspaces}
          pagination={paginationEspaces}
          lignes={espaces}
          busy={busy}
          onStatut={onStatutEspace}
          confirmer={confirmer}
        />
      </div>
    </section>
  );
}
