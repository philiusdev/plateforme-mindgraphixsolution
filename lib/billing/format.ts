/**
 * Formatage des montants de facturation en centimes.
 *
 * Les ecrans d'administration et du catalogue partagent cette conversion pour
 * qu'une formule et sa facture affichent la meme devise et la meme precision.
 */
export function formaterMontant(centimes: number, devise = "XOF") {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: devise,
    maximumFractionDigits: 0,
  }).format(centimes / 100);
}
