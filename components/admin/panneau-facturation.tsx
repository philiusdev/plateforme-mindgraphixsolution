/**
 * Onglet « Facturation ».
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE PANNEAU NE DUPLIQUE PAS LA LISTE DES FACTURES
 * ---------------------------------------------------------------------------
 * La section `billing` porte desormais `factures_impayees_pagination`, donc son
 * total — et la liste des factures impayees a deja une page dediee, avec ses
 * propres filtres et sa propre pagination, servie par `AdminBillingPanel`. Le
 * tableau de bord ne la recopie pas : il annonce le nombre et renvoie. Une somme
 * due qui se tronque au milieu d'une liste de cent lignes est une panne presentee
 * comme une synthese.
 *
 * Le reste — abonnements, reglage du prestataire, factures — est rendu par le
 * composant de facturation, qui lit sa propre API. Ce panneau ne fait donc qu'une
 * chose : dire sur quelle fenetre porte cet affichage, parce que les abonnements
 * comme la facturation sont limites aux espaces affiches.
 */

import { Bouton, Pagination, Squelette } from "@/components/ui";
import { AdminBillingPanel, montant, type Facturation } from "../admin-billing";

import { compter, nombre } from "./affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { TAILLES_PAGE, FILTRES_ESPACES_DEFAUT, PAGE_VIDE, libelleOnglet, surtitreOnglet, type FiltresEspaces, type Page, type Tenant } from "./contrat";
import { BarreEspaces } from "./liste-espaces";

/**
 * La facture choisie dans la recherche globale, ou designee par une alerte :
 * le panneau l'affiche si elle est dans la page d'impayees affichee, sinon il
 * le dit (payee ou autre page) et renvoie a la fiche de son espace. Le numero
 * est optionnel : une alerte « facture » ne porte que l'id (son libelle
 * eventuel est relu comme amorce de recherche) ; sans numero, seul l'id
 * epingle la ligne et la recherche des impayees reste vide.
 */
export type FactureEpingleeRecherche = {
  id: string;
  numero?: string;
  espaceNom?: string;
};

export function PanneauFacturation({
  facturation = null,
  espaces = [],
  pagination = PAGE_VIDE,
  espacesLus = false,
  erreurEspaces,
  filtres = FILTRES_ESPACES_DEFAUT,
  onFiltres,
  busy = false,
  peutGerer = false,
  erreurLecture = null,
  chargement = false,
  onReessayerEspaces,
  onReessayer,
  onAction,
  onActionCorps,
  factureEpinglee = null,
}: {
  /** `null` tant que la section n'a pas ete lue : rien a afficher, pas une panne. */
  facturation?: Facturation | null;
  espaces?: Tenant[];
  pagination?: Page;
  espacesLus?: boolean;
  erreurEspaces?: string;
  filtres?: FiltresEspaces;
  onFiltres: (patch: Partial<FiltresEspaces>) => void;
  busy?: boolean;
  peutGerer?: boolean;
  erreurLecture?: string | null;
  chargement?: boolean;
  onReessayerEspaces?: () => void;
  onReessayer?: () => void;
  onAction: (corps: Record<string, unknown>) => Promise<boolean>;
  /** Seule voie qui rend le corps d'une reponse : une facture emise y porte son numero. */
  onActionCorps: (
    corps: Record<string, unknown>,
  ) => Promise<{ ok: true; corps: Record<string, unknown> | null } | { ok: false; corps: null }>;
  /** Facture designee par la recherche globale : elle peut etre payee, donc absente des impayees. */
  factureEpinglee?: FactureEpingleeRecherche | null;
}) {
  const devise = facturation?.reglage?.default_currency ?? null;
  const facturationDisponible = facturation?.disponible === true;
  const abonnementsActifs = facturationDisponible
    ? facturation.abonnements.filter((abonnement) => abonnement.status === "active" || abonnement.status === "trialing").length
    : null;
  const abonnementsEnRetard = facturationDisponible
    ? facturation.abonnements.filter((abonnement) => ["past_due", "unpaid", "incomplete"].includes(abonnement.status)).length
    : null;
  const facturesImpayees = facturationDisponible ? facturation.factures_impayees_pagination?.total ?? null : null;
  const espacesDisponibles = espacesLus && !erreurEspaces;
  // La facture cherchee peut etre payee : elle n'est alors dans aucune page
  // d'impayees. Le panneau le dit au lieu de laisser croire qu'elle a disparu.
  const factureEpingleeAffichee = Boolean(
    factureEpinglee
    && facturationDisponible
    && facturation.factures_impayees.some((facture) => facture.id === factureEpinglee.id),
  );
  const factureEpingleeAbsente = Boolean(factureEpinglee && facturationDisponible && !factureEpingleeAffichee);

  return (
    <div className="console-page">
      <EnTeteConsole
        surtitre={surtitreOnglet("billing")}
        titre={libelleOnglet("billing")}
        compteur={espacesDisponibles ? nombre(pagination.total) : undefined}
        description="Abonnements et revenus suivent la page d’espaces affichée. Les factures d’abonnement impayées, elles, sont comptées sur toute la base et se consultent page par page, en tête de cet écran. Les factures de prestation se suivent dans leur devis, dans « Devis et prestations »."
      />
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
      <GrilleKpi>
        <KpiConsole
          icone="facture"
          ton="bleu"
          libelle="Revenu mensuel"
          valeur={facturationDisponible ? montant(facturation.revenu_mensuel_cents, devise) : "—"}
          note={facturationDisponible ? "espaces affichés, abonnements actifs" : "données indisponibles"}
        />
        <KpiConsole
          icone="users"
          ton="vert"
          libelle="Abonnements actifs"
          valeur={abonnementsActifs === null ? "—" : nombre(abonnementsActifs)}
          note={!facturationDisponible
            ? "données indisponibles"
            :
            abonnementsEnRetard
              ? `${nombre(abonnementsEnRetard)} en retard sur les espaces affichés`
              : "sur les espaces affichés"
          }
        />
        <KpiConsole
          icone="alerte"
          ton={facturesImpayees ? "orange" : "neutre"}
          libelle="Factures d’abonnement impayées"
          valeur={facturesImpayees === null ? "—" : nombre(facturesImpayees)}
          note={facturationDisponible ? "sur toute la base" : "lecture indisponible"}
        />
        <KpiConsole
          icone="archive"
          ton="neutre"
          libelle="Dette globale"
          valeur={facturationDisponible ? montant(facturation.total_impaye_cents, devise) : "—"}
          note={facturationDisponible ? "somme exacte de toutes les factures impayées, pages comprises" : "lecture indisponible"}
        />
      </GrilleKpi>
      {factureEpingleeAbsente && factureEpinglee ? (
        <p className="notice warning" role="status">
          {factureEpinglee.numero ? (
            <>
              Facture « {factureEpinglee.numero} » cherchée depuis la recherche globale : elle
              n’apparaît pas dans la page du tableau de bord — la recherche des impayées
              ci-dessous est amorcée sur son numéro. Si elle est payée, elle reste
              visible dans la fiche de l’espace{factureEpinglee.espaceNom ? ` « ${factureEpinglee.espaceNom} »` : ""}.
            </>
          ) : (
            <>
              La facture désignée par l’alerte n’apparaît pas dans la page du tableau de
              bord : l’alerte ne porte pas son numéro, la recherche des impayées
              ci-dessous reste donc vide. Cherchez-la par son numéro, ou retrouvez-la
              dans la fiche de son espace.
            </>
          )}
        </p>
      ) : null}
      {/*
        Les impayees ouvrent l'ecran, apres les KPI : la tache en attente
        d'abord, comme le « A traiter » de l'accueil. Le panneau d'espaces a
        facturer vient ensuite ; il ne retarde plus le registre des dettes.
      */}
      {facturation ? (
        <AdminBillingPanel
          billing={facturation}
          espaces={espaces.map((espace) => ({ id: espace.id, name: espace.name, slug: espace.slug }))}
          rechercheEspace={filtres.saisie.trim()}
          busy={busy}
          peutGerer={peutGerer}
          onAction={onAction}
          onActionCorps={onActionCorps}
          onReessayer={onReessayer}
          factureEpingleeId={factureEpinglee?.id ?? null}
          rechercheFacturesEpinglee={factureEpinglee?.numero ?? null}
        />
      ) : null}
      {/*
        La facturation suit la liste des espaces, comme le registre des
        administrateurs : un abonnement par espace, donc dix mille lignes a dix
        mille espaces. Le panneau n'en affiche qu'une page a la fois, et le
        dit — le selecteur de dix mille options du composant de facturation ne
        s'ouvre pas, et la recherche ci-dessus est le seul moyen d'atteindre
        l'espace voulu.
      */}
      <PanneauConsole
        titre="Espace à facturer"
        description="Choisissez la page d’espaces à facturer. Les factures impayées restent comptées sur toute la base, jamais tronquées à la page courante.">
        <BarreEspaces
          suffixe="facturation"
          filtres={filtres}
          onFiltres={onFiltres}
          placeholder="Nom ou identifiant de l’espace à facturer"
        />
        {erreurEspaces ? (
          <div className="notice warning" role="alert" aria-busy={chargement}>
            <p>{erreurEspaces}</p>
            <p>Cette erreur concerne la liste des espaces ; les données de facturation ont leur propre lecture.</p>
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
          La ligne de contexte ne disparait jamais pendant une relecture : elle
          continue de decrire la page d'espaces affichee, qui n'a pas change. Seul
          le premier ecran, ou la section n'a jamais ete lue, a rien a decrire.
        */}
        {facturationDisponible && espacesDisponibles ? (
          <p className="notice">
            Abonnements et revenu mensuel : {compter(espaces.length, "espace affiché", "espaces affichés")} sur{" "}
            {nombre(pagination.total)}. Les factures impayées ne sont pas tronquées : elles sont au
            nombre de <strong>{nombre(facturation.factures_impayees_pagination?.total ?? 0)}</strong>, et se
            consultent page par page dans l’écran de facturation.
          </p>
        ) : !espacesDisponibles && !erreurEspaces && !erreurLecture && (!facturation || facturationDisponible) ? (
          <Squelette lignes={1} />
        ) : null}

        {espacesDisponibles ? (
          <div className="panel-subsection">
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
          </div>
        ) : null}
      </PanneauConsole>
    </div>
  );
}