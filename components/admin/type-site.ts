/* Libelles FR des types de site. Une seule source de verite : les ecrans,
   les exports CSV et les assistants lisent tous ce module au lieu de
   recopie ou d'exposer le code technique. Une valeur hors referentiel est
   repassee telle quelle : elle porte un diagnostic, elle n'est pas du bruit. */

export const LIBELLES_TYPE_SITE: Record<string, string> = {
  boutique: "Boutique",
  vitrine: "Vitrine",
  application: "Application",
  custom: "Sur mesure",
};

export function libelleTypeSite(valeur: string | null | undefined): string {
  if (!valeur) return "Type inconnu";
  return LIBELLES_TYPE_SITE[valeur] ?? valeur;
}
