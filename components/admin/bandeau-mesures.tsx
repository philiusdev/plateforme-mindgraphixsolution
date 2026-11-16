/**
 * Le bandeau de mesures.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Quatre mesures, quatre balises, quatre fois les memes regles : un libelle en
 * capitales, une valeur qu'il ne faut pas confondre avec une absence, et une
 * precision qui dit l'unite. C'etait ecrit dans l'ecran, au milieu du code de
 * chargement, et l'onglet de facturation en avait recopie une variante pour ses
 * abonnements. La tuile est donc une primitive d'interface — fournie, importee,
 * jamais reecrite ici — et ce module ne garde que la lecture des mesures.
 */

import { KpiCard } from "@/components/ui";

import { nombre, ratioSitesJoignables } from "./affichage";
import { roleAutorisePermission } from "@/lib/permissions-administration";

import type { Mesures, Tab } from "./contrat";

/**
 * Les quatre mesures du bandeau.
 *
 * Les libelles et les unites sont ceux d'avant, a la lettre pres : « Clients
 * actifs », « Sites joignables » et son rapport au dernier test, « Devis
 * a traiter », « Tickets ouverts ». Une mesure illisible reste « — », jamais
 * zero : l'avertissement sous le bandeau dit pourquoi, et un zero de
 * remplacement ferait croire a une plateforme vide.
 *
 * La precision ne porte que l'unite du rapport, la seule des quatre dont la
 * valeur ne se lit pas seule. Les trois autres sont des comptes, et un compte
 * n'a pas besoin d'etre annonce deux fois.
 */
export function BandeauMesures({
  mesures,
  role,
  onNaviguer,
  onFiltrerSites,
}: {
  mesures: Mesures | null;
  role: import("@/lib/niveaux-administration").NiveauAdministration;
  onNaviguer: (onglet: Tab) => void;
  /**
   * Ouvre la liste des sites deja filtree sur un etat.
   *
   * Sans ce rappel, « 4 sites injoignables » serait un nombre qu'il faut
   * retrouver a la main dans une liste de dix mille lignes. La mesure et le
   * filtre qui la detaille doivent etre le meme geste.
   */
  onFiltrerSites?: (etat: string) => void;
}) {
  /*
   * Les mesures sont lues AVEC l'onglet d'arrivee, jamais apres : le bandeau
   * fait partie de l'entete, il ne depend d'aucun onglet. Mais tant qu'elles
   * n'ont pas ete lues, `metrics` n'existe pas dans l'objet renvoye — une lecture
   * ciblee ne renvoie que les sections demandees — et le bandeau affiche donc
   * des « — » plutot que de ne pas s'afficher : une entete qui saute apres coup
   * ferait descendre toute la page d'une rangee.
   */
  const vides: Mesures = {
    active_tenants: null,
    total_sites: null,
    live_sites: null,
    unreachable_sites: null,
    idle_sites: null,
    open_leads: null,
    open_tickets: null,
    failed_operations: null,
  };
  const lues = mesures ?? vides;

  const voirClients = roleAutorisePermission(role, "clients.view");
  const voirSites = roleAutorisePermission(role, "sites.view");
  const voirDemandes = roleAutorisePermission(role, "support.view");

  return (
    <section className="metrics" aria-label="Mesures de la plateforme">
      {voirClients && (
        <KpiCard
          libelle="Clients actifs"
          valeur={nombre(lues.active_tenants)}
          action={{ libelle: "Voir les clients", declencher: () => onNaviguer("sites") }}
        />
      )}
      {voirSites && (
        <KpiCard
          libelle="Sites en service"
          valeur={nombre(lues.live_sites)}
          precision="au dernier test"
          action={{ libelle: "Voir les sites", declencher: () => onNaviguer("sites") }}
        />
      )}
      {voirSites && (
        <KpiCard
          libelle="Sites injoignables"
          valeur={nombre(lues.unreachable_sites)}
          precision="au dernier test"
          action={
            onFiltrerSites
              ? { libelle: "Voir ces sites", declencher: () => onFiltrerSites("injoignable") }
              : undefined
          }
        />
      )}
      {voirSites && (
        <KpiCard
          libelle="Sites sans visite"
          valeur={nombre(lues.idle_sites)}
          precision="joignables, sans appel récent"
          action={
            onFiltrerSites
              ? { libelle: "Voir ces sites", declencher: () => onFiltrerSites("sans-visite") }
              : undefined
          }
        />
      )}
      {voirDemandes && (
        <>
          <KpiCard
            libelle="Demandes commerciales ouvertes"
            valeur={nombre(lues.open_leads)}
            action={{ libelle: "Voir les demandes", declencher: () => onNaviguer("support") }}
          />
          <KpiCard
            libelle="Tickets ouverts"
            valeur={nombre(lues.open_tickets)}
            action={{ libelle: "Voir les tickets", declencher: () => onNaviguer("support") }}
          />
        </>
      )}
    </section>
  );
}

/** Au moins une mesure n'a pas pu etre comptee. */
export function mesuresIncompletes(
  mesures: Mesures | null,
  role: import("@/lib/niveaux-administration").NiveauAdministration,
): boolean {
  if (!mesures) return false;
  const visibles = [
    ...(roleAutorisePermission(role, "clients.view") ? [mesures.active_tenants] : []),
    ...(roleAutorisePermission(role, "sites.view")
      ? [mesures.total_sites, mesures.live_sites, mesures.unreachable_sites, mesures.idle_sites, mesures.failed_operations]
      : []),
    ...(roleAutorisePermission(role, "support.view") ? [mesures.open_leads, mesures.open_tickets] : []),
  ];
  return visibles.some((valeur) => valeur === null);
}
