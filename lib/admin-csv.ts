/**
 * Serialisation CSV partagee par les exports de la console.
 *
 * Regle unique : tout fichier telecharge commence par un BOM UTF-8 (sans lui,
 * Excel Windows lit les accents francais comme des caracteres chinois), chaque
 * cellule est entre guillemets, et toute cellule dont le premier caractere
 * significatif est celui d'une formule (`= + - @`, apres les espaces,
 * tabulations et retours chariot) ou qui commence par un caractere de
 * controle est prefixee d'une apostrophe. Sans cela, un nom de client ou un
 * libelle contenant `=cmd|...` s'ouvre comme une formule et la console devient
 * un vecteur d'injection de tableur.
 */

const FORMULE_CSV = /^[\u0000-\u0020]*[=+\-@]/;
const CONTROLE_EN_TETE = /^[\u0000-\u001F]/;

export function celluleCsv(value: unknown): string {
  let texte = value === null || value === undefined ? "" : String(value);
  if (FORMULE_CSV.test(texte) || CONTROLE_EN_TETE.test(texte)) texte = `'${texte}`;
  return `"${texte.replaceAll('"', '""')}"`;
}

export function serialiserLigneCsv(ligne: readonly unknown[]): string {
  return ligne.map(celluleCsv).join(";");
}

export function serialiserCsv(
  entetes: readonly string[],
  lignes: readonly (readonly unknown[])[],
): string {
  return "\uFEFF" + `${[entetes, ...lignes]
    .map(serialiserLigneCsv)
    .join("\r\n")}`;
}
