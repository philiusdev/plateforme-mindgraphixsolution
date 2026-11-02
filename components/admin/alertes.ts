/**
 * Le filtre du panneau de notifications.
 *
 * Le panneau montre toutes les alertes, lues et non lues, dans un ordre
 * chronologique. Au bout de quelques jours, une alerte de facturation se perd
 * entre deux tickets resolus : le filtre repond aux deux questions qu'on se
 * pose devant la cloche — « qu'est-ce qui concerne la facturation ? » et
 * « qu'est-ce que je n'ai pas encore lu ? ».
 *
 * Il reste cote client : les preferences ont deja borne les categories que
 * l'API renvoie, et une seconde requete pour filtrer une liste deja chargee
 * ferait clignoter le panneau sans rien prouver de plus.
 */
export type CategorieAlerte = "support" | "billing" | "development" | "security";
export type FiltreAlerte = "toutes" | CategorieAlerte;

export const FILTRES_ALERTES: { valeur: FiltreAlerte; libelle: string }[] = [
  { valeur: "toutes", libelle: "Toutes" },
  { valeur: "support", libelle: "Support" },
  { valeur: "billing", libelle: "Facturation" },
  { valeur: "development", libelle: "Sites, déploiements et domaines" },
  { valeur: "security", libelle: "Sécurité administrateurs" },
];

type AlerteFiltrable = {
  category: CategorieAlerte;
  read_at: string | null;
};

/**
 * Les alertes qui passent le filtre, dans leur ordre d'origine.
 *
 * `nonLuesSeulement` est un second axe, pas une categorie de plus : on peut
 * vouloir « les tickets non lus » sans perdre les autres categories quand on
 * decoche la case. Un filtre inconnu ne doit pas vider le panneau : il retombe
 * sur « toutes ».
 */
export function filtrerAlertes<T extends AlerteFiltrable>(
  alertes: readonly T[],
  filtre: FiltreAlerte,
  nonLuesSeulement = false,
): T[] {
  return alertes.filter((alerte) => {
    if (filtre !== "toutes" && alerte.category !== filtre) return false;
    if (nonLuesSeulement && alerte.read_at) return false;
    return true;
  });
}

/** Le nombre affiche a cote d'une categorie, avec le meme filtre que la liste. */
export function compterAlertes<T extends AlerteFiltrable>(
  alertes: readonly T[],
  filtre: FiltreAlerte,
  nonLuesSeulement = false,
): number {
  return filtrerAlertes(alertes, filtre, nonLuesSeulement).length;
}
