/**
 * Serialisation CSV de la console, avec neutralisation des formules.
 *
 * Toute cellule dont le premier caractere non blanc est `=`, `+`, `-` ou `@`
 * est precedee d'une apostrophe : un tableur qui ouvre le fichier n'execute
 * pas la cellule comme une formule. La regle vaut aussi quand la cellule
 * commence par des espaces, tabulations ou retours a la ligne — Excel et
 * LibreOffice ignorent ces caracteres avant d'evaluer.
 */

/** Espaces, tabulations, retours et caracteres de controle en tete de cellule. */
const BLANCS_INITIAUX = /^[\s]*/;

/** Caracteres qui ouvrent une formule dans les tableurs courants. */
const DEBUTS_FORMULE = /^[=+\-@]/;

export function celluleCsv(value: unknown): string {
  let texte = value === null || value === undefined ? "" : String(value);
  const debut = BLANCS_INITIAUX.exec(texte)?.[0] ?? "";
  if (DEBUTS_FORMULE.test(texte.slice(debut.length))) texte = `'${texte}`;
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
