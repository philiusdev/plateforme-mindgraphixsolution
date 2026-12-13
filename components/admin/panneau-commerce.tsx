/**
 * Onglet « Boutiques » : l'activite des espaces.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Ce panneau ne fait qu'une chose de plus que la liste des espaces : il affiche,
 * pour les espaces affiches, deux compteurs que le serveur a calcules — produits
 * et commandes. La liste des espaces, elle, est partagee avec trois autres
 * onglets et vit dans `liste-espaces.tsx` ; la recopier ici pour y ajouter deux
 * cartes aurait rendu les quatre barres de filtres divergentes au premier
 * correctif.
 *
 * L'ecart entre ce qui est affiche et ce qui existe est nomme dans la barre de
 * filtres elle-meme : la liste des espaces est paginee, donc « 20 espaces » est
 * une fenetre, pas un inventaire. C'est dit une fois, ici, plutot que repete
 * sous chaque bloc.
 */

import { Bouton, EtatVide, Pagination, Squelette } from "@/components/ui";

import styles from "../admin-dashboard.module.css";
import { CarteConsole, EnTeteConsole, GrilleCartes, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { exporterListeCsv } from "./export-csv";
import { compter, nombre } from "./affichage";
import { TAILLES_PAGE, FILTRES_ESPACES_DEFAUT, PAGE_VIDE, libelleOnglet, surtitreOnglet, type Commerce, type FiltresEspaces, type Page, type Tenant } from "./contrat";
import { BarreEspaces } from "./liste-espaces";

export function PanneauCommerce({
  boutiques = [],
  espaces = [],
  pagination = PAGE_VIDE,
  filtres = FILTRES_ESPACES_DEFAUT,
  onFiltres,
  chargement = false,
  busy = false,
  erreurLecture,
  erreurEspaces,
  onReessayer,
  onReessayerEspaces,
}: {
  boutiques?: Commerce[];
  espaces?: Tenant[];
  pagination?: Page;
  filtres?: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  chargement?: boolean;
  busy?: boolean;
  erreurLecture?: string;
  erreurEspaces?: string;
  onReessayer?: () => void;
  onReessayerEspaces?: () => void;
}) {
  /** Exporte les boutiques de la page courante, avec leurs compteurs. */
  function exporterCsv() {
    if (!boutiques.length) return;
    exporterListeCsv(
      `activite-boutiques-page-${pagination.page}`,
      ["Nom", "Identifiant", "Produits", "Commandes"],
      boutiques.map((boutique) => [boutique.name, boutique.slug, boutique.products, boutique.orders]),
    );
  }

  const totalProduits = boutiques.reduce((total, boutique) => total + boutique.products, 0);
  const totalCommandes = boutiques.reduce((total, boutique) => total + boutique.orders, 0);

  return (
    <div className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("commerce")}
        titre={libelleOnglet("commerce")}
        compteur={nombre(pagination.total)}
        description="Vue consolidée des catalogues et commandes du backend partagé. La liste est paginée : utilisez les filtres pour cibler un espace."
        actions={
          <button
            className="ui-bouton-fantome"
            type="button"
            disabled={!boutiques.length || chargement || busy}
            onClick={exporterCsv}>
            Exporter cette page en CSV ({boutiques.length})
          </button>
        }
      />

      <GrilleKpi>
        <KpiConsole
          icone="boutique"
          ton="bleu"
          libelle="Boutiques affichées"
          valeur={nombre(boutiques.length)}
          note={`sur ${nombre(pagination.total)} au total`}
        />
        <KpiConsole icone="archive" ton="vert" libelle="Produits" valeur={nombre(totalProduits)} note="sur cette page" />
        <KpiConsole icone="activite" ton="orange" libelle="Commandes" valeur={nombre(totalCommandes)} note="sur cette page" />
        <KpiConsole
          icone="espaces"
          ton="neutre"
          libelle="Espaces affichés"
          valeur={nombre(espaces.length)}
          note="fenêtre paginée"
        />
      </GrilleKpi>

      <PanneauConsole
        titre="Catalogue des boutiques"
        description="Chaque carte porte le nom de son espace et les deux compteurs calculés par le serveur."
        actions={
          <span className="muted" style={{ fontSize: "var(--ui-text-small)" }}>
            {compter(pagination.total, "espace", "espaces")} au total
          </span>
        }>
        <BarreEspaces suffixe="commerce" filtres={filtres} onFiltres={onFiltres} libelleVisible="Rechercher une boutique" placeholder="Nom ou identifiant de la boutique" />
        {erreurLecture ? (
          <div className="notice error" role="alert">
            <p>{erreurLecture}</p>
            {onReessayer ? (
              <Bouton variante="secondary" type="button" desactive={busy} onClick={onReessayer}>
                Réessayer la lecture
              </Bouton>
            ) : null}
          </div>
        ) : null}
        {erreurEspaces ? (
          <div className="notice warning" role="alert" aria-busy={chargement}>
            <p>{erreurEspaces}</p>
            <p>Cette erreur concerne les filtres d’espaces ; la lecture des boutiques est indépendante.</p>
            {onReessayerEspaces ? (
              <Bouton
                variante="secondary"
                type="button"
                chargement={chargement}
                desactive={busy}
                onClick={onReessayerEspaces}
              >
                {chargement ? "Lecture des espaces…" : "Réessayer les espaces"}
              </Bouton>
            ) : null}
          </div>
        ) : null}

        {/*
          Les cartes portent le NOM de leur espace, renvoye par le serveur avec les
          compteurs. Le code d'avant le cherchait dans la liste des espaces pendant
          la boucle, donc dix mille fois dix mille comparaisons, et il aurait affiche
          le slug a la place du nom des que la liste aurait ete paginee.
        */}
        <GrilleCartes>
          {chargement
            ? Array.from({ length: 6 }).map((_, i) => (
                <CarteConsole key={`sk-${i}`}>
                  <Squelette lignes={3} />
                </CarteConsole>
              ))
            : boutiques.map((boutique) => (
                <CarteConsole
                  key={boutique.tenant_id}
                  titre={boutique.name}
                  sousTitre={boutique.slug}
                  note="Pour modifier produits et commandes, utilisez l’administration de la boutique.">
                  <div className="commerce-stats" data-metrique-principale={boutique.orders > boutique.products ? "commandes" : "produits"}>
                    <span>
                      <strong>{nombre(Math.max(boutique.products, boutique.orders))}</strong> {boutique.orders > boutique.products ? "commandes" : "produits"}
                    </span>
                    <span>
                      <strong>{nombre(Math.min(boutique.products, boutique.orders))}</strong> {boutique.orders > boutique.products ? "produits" : "commandes"}
                    </span>
                  </div>
                </CarteConsole>
              ))}
        </GrilleCartes>

        {!chargement && !erreurLecture && !erreurEspaces && !boutiques.length ? (
          <EtatVide
            titre={
              filtres.saisie || filtres.etat
                ? "Aucun espace ne correspond à cette recherche."
                : "Aucune boutique à afficher."
            }
            description={
              filtres.saisie || filtres.etat
                ? "La recherche porte sur la page d’espaces affichée, pas sur toute la plateforme."
                : undefined
            }>
            {filtres.saisie || filtres.etat ? (
              <Bouton variante="text" onClick={() => onFiltres({ saisie: "", etat: "" })}>
                Effacer la recherche et le filtre
              </Bouton>
            ) : null}
          </EtatVide>
        ) : null}

        <div className={styles.enteteFile}>
          <p className="muted">
            Ces cartes couvrent {compter(espaces.length, "espace affiché", "espaces affichés")} sur {nombre(pagination.total)} : la
            liste des espaces est paginée, la recherche sert à atteindre celui que vous cherchez.
          </p>
        </div>

        <Pagination
          page={pagination.page}
          pages={pagination.pages}
          total={pagination.total}
          taille={pagination.taille}
          libelle="espaces"
          onPage={(page) => onFiltres({ page })}
          onTaille={(taille) => onFiltres({ taille })}
          tailles={TAILLES_PAGE}
        />
      </PanneauConsole>
    </div>
  );
}
