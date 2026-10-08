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

import { Statistique } from "@/components/ui";

import { nombre, ratioSitesJoignables } from "./affichage";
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
  onNaviguer,
}: {
  mesures: Mesures | null;
  onNaviguer: (onglet: Tab) => void;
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
  };
  const lues = mesures ?? vides;

  return (
    <section className="metrics" aria-label="Mesures de la plateforme">
      <Statistique
        libelle="Clients actifs"
        valeur={nombre(lues.active_tenants)}
        action={{ libelle: "Voir les clients", declencher: () => onNaviguer("sites") }}
      />
      <Statistique
        libelle="Sites joignables"
        valeur={ratioSitesJoignables(lues)}
        precision={lues.total_sites === null ? undefined : "au dernier test / enregistrés"}
        action={{ libelle: "Voir les sites", declencher: () => onNaviguer("sites") }}
      />
      <Statistique
        libelle="Devis à traiter"
        valeur={nombre(lues.open_leads)}
        action={{ libelle: "Traiter les demandes", declencher: () => onNaviguer("support") }}
      />
      <Statistique
        libelle="Tickets ouverts"
        valeur={nombre(lues.open_tickets)}
        action={{ libelle: "Voir les tickets", declencher: () => onNaviguer("support") }}
      />
    </section>
  );
}

/** Au moins une mesure n'a pas pu etre comptee. */
export function mesuresIncompletes(mesures: Mesures | null): boolean {
  if (!mesures) return false;
  return Object.values(mesures).some((valeur) => valeur === null);
}
