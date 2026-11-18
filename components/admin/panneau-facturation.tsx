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

import { Badge, Bouton, Pagination, Squelette } from "@/components/ui";
import { AdminBillingPanel, montant, type Facturation } from "../admin-billing";

import { compter, nombre } from "./affichage";
import { EnTeteConsole, GrilleKpi, KpiConsole, PanneauConsole } from "./console-ui";
import { TAILLES_PAGE, FILTRES_ESPACES_DEFAUT, PAGE_VIDE, type FiltresEspaces, type Page, type Tenant } from "./contrat";
import { BarreEspaces } from "./liste-espaces";

const LIBELLES_STATUT_ABONNEMENT: Record<string, string> = {
  trialing: "Essai",
  active: "Actif",
  past_due: "Retard",
  unpaid: "Impayé",
  incomplete: "Paiement incomplet",
  incomplete_expired: "Paiement expiré",
  canceled: "Résilié",
  paused: "En pause",
};
const STATUTS_ALERTE = ["past_due", "unpaid", "incomplete", "incomplete_expired"];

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

  return (
    <div className="console-page">
      <EnTeteConsole
        surtitre="Console · Facturation"
        titre="Facturation"
        compteur={espacesDisponibles ? nombre(pagination.total) : undefined}
        description="Abonnements et revenus suivent la page d’espaces affichée. Les factures impayées, elles, sont comptées sur toute la base et se consultent page par page."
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
          libelle="Factures impayées"
          valeur={facturesImpayees === null ? "—" : nombre(facturesImpayees)}
          note={facturationDisponible ? "sur toute la base" : "lecture indisponible"}
        />
        <KpiConsole
          icone="archive"
          ton="neutre"
          libelle="Montant dû"
          valeur={facturationDisponible ? montant(facturation.total_impaye_cents, devise) : "—"}
          note={facturationDisponible ? "somme exacte, pages comprises" : "lecture indisponible"}
        />
      </GrilleKpi>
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

        {/* Les sites et leur abonnement : toujours visibles ici, pas seulement après une recherche. */}
        {facturation?.disponible === true && facturation.abonnements.length > 0 ? (
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Espaces et leur abonnement ({facturation.abonnements.length})</caption>
              <thead>
                <tr>
                  <th scope="col">Espace</th>
                  <th scope="col">Forfait</th>
                  <th scope="col">Statut</th>
                  <th scope="col">Prix</th>
                  <th scope="col">Échéance</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {[...facturation.abonnements]
                  .sort((a, b) => {
                    const enRetard = (s: string) => ["past_due", "unpaid", "incomplete"].includes(s) ? 0 : 1;
                    const prio = enRetard(a.status) - enRetard(b.status);
                    if (prio !== 0) return prio;
                    const fin = (membre: typeof a) => Date.parse(membre.current_period_end ?? "") || Number.MAX_SAFE_INTEGER;
                    return fin(a) - fin(b);
                  })
                  .map((abonnement) => (
                    <tr key={abonnement.id}>
                      <td>
                        <strong>{abonnement.tenant?.name ?? abonnement.tenant_id}</strong>
                        <small>{abonnement.tenant?.slug ?? ""}</small>
                      </td>
                      <td>
                        {abonnement.plan ? <><strong>{abonnement.plan.name}</strong>
                        <small>{abonnement.plan.billing_interval === "year" ? "par an" : "par mois"}</small></> : "—"}
                      </td>
                      <td>
                        <Badge ton={["active", "trialing"].includes(abonnement.status) ? "vert" : STATUTS_ALERTE.includes(abonnement.status) ? "orange" : "neutre"}>
                          {LIBELLES_STATUT_ABONNEMENT[abonnement.status] ?? "Inconnu"}
                        </Badge>
                      </td>
                      <td>{abonnement.plan ? montant(abonnement.plan.price_cents, abonnement.plan.currency) : "—"}</td>
                      <td>
                        {abonnement.current_period_end ? new Date(abonnement.current_period_end).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                        {abonnement.cancel_at_period_end ? <small>fin prévue</small> : null}
                      </td>
                      <td>
                        {peutGerer ? (
                          <div className="actions">
                            {abonnement.status !== "active" && abonnement.status !== "trialing" && abonnement.status !== "incomplete" ? (
                              <Bouton
                                variante="primary"
                                desactive={busy}
                                onClick={() => void onAction({ kind: "billing_subscription", id: abonnement.id, status: "active", current_period_end: null })}>
                                Réactiver
                              </Bouton>
                            ) : null}
                            {abonnement.status !== "canceled" && abonnement.status !== "incomplete" ? (
                              <Bouton
                                variante="text"
                                danger
                                desactive={busy}
                                onClick={() => void onAction({ kind: "billing_subscription", id: abonnement.id, status: "canceled", current_period_end: null })}>
                                Résilier
                              </Bouton>
                            ) : null}
                            {abonnement.status === "incomplete" ? (
                              <span className="muted">En attente du règlement</span>
                            ) : null}
                          </div>
                        ) : <span className="muted">—</span>}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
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
        />
      ) : null}
    </div>
  );
}