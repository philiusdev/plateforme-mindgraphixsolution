/**
 * Politique de suppression definitive d'un site ou d'un espace client.
 *
 * ---------------------------------------------------------------------------
 * SUPPRIMER N'EST PAS ARCHIVER
 * ---------------------------------------------------------------------------
 * L'archivage pose une date et laisse toutes les lignes en place. La suppression
 * efface la ligne et, par les cles etrangeres en cascade, les identifiants, les
 * tickets, les deploiements, les webhooks et les jobs qui en dependent. Il faut
 * donc deux garde-fous explicites : le nom exact a recopier, et un refus des
 * dependances qui ne doivent jamais disparaitre par accident.
 *
 * Les deux regles sont ici, hors de la route, pour que l'ecran et le serveur
 * lisent la meme definition. Une seconde liste de blocages cote client
 * finirait, au premier changement, par autoriser ce que le serveur refuse.
 */

export type DependancesSite = {
  factures: number;
  tickets: number;
  identifiants: number;
  deploiements: number;
  webhooks: number;
  jobs: number;
};

export type DependancesEspace = {
  sites: number;
  membres: number;
  abonnements: number;
  factures: number;
};

export type BlocageSuppression = { code: string; message: string } | null;

/**
 * Le nom recopie doit etre exact, a l'espace pres autour de la saisie.
 *
 * La casse est volontairement conservee : une confirmation forte ne doit pas
 * etre un clic de plus, et « faso mode » n'est pas le nom affiche par l'ecran.
 */
export function confirmationSuppressionValide(nom: string, saisie: string): boolean {
  const attendu = nom.trim();
  return attendu.length > 0 && saisie.trim() === attendu;
}

/**
 * Ce qui interdit de supprimer un site.
 *
 * Les pieces comptables sont la seule dependance bloquante : une facture
 * rattachee au site est preservee par l'archivage, jamais par une suppression.
 * Les autres dependances suivent la cascade et sont comptees dans le journal
 * pour qu'on sache ce qui a reellement disparu.
 */
export function blocageSuppressionSite(dependances: DependancesSite): BlocageSuppression {
  if (dependances.factures > 0) {
    return {
      code: "factures_presentes",
      message: `Ce site porte ${dependances.factures} facture${dependances.factures > 1 ? "s" : ""}. La suppression effacerait ces pièces comptables : archivez le site pour conserver son historique.`,
    };
  }
  return null;
}

/**
 * Ce qui interdit de supprimer un espace client.
 *
 * Un espace garde ses sites, son abonnement et ses factures : les trois sont des
 * refus explicites plutot qu'une cascade silencieuse. Les membres, eux, sont des
 * acces a l'espace ; ils disparaissent avec lui, et leur nombre est journalise.
 */
export function blocageSuppressionEspace(dependances: DependancesEspace): BlocageSuppression {
  if (dependances.sites > 0) {
    return {
      code: "sites_presents",
      message: `Cet espace porte encore ${dependances.sites} site${dependances.sites > 1 ? "s" : ""}. Supprimez ou détachez d’abord ses sites avant de supprimer l’espace.`,
    };
  }
  if (dependances.abonnements > 0) {
    return {
      code: "abonnement_present",
      message: "Cet espace porte un abonnement. Résiliez l’abonnement ou archivez l’espace pour conserver la trace de la relation commerciale.",
    };
  }
  if (dependances.factures > 0) {
    return {
      code: "factures_presentes",
      message: `Cet espace porte ${dependances.factures} facture${dependances.factures > 1 ? "s" : ""}. Archivez l’espace pour conserver ces pièces comptables.`,
    };
  }
  return null;
}
