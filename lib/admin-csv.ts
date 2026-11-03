function celluleCsv(value: unknown): string {
  let texte = value === null || value === undefined ? "" : String(value);
  if (/^[\t\r\n ]*[=+\-@]/.test(texte)) texte = `'${texte}`;
  return `"${texte.replaceAll('"', '""')}"`;
}

export function serialiserLigneCsv(ligne: readonly unknown[]): string {
  return ligne.map(celluleCsv).join(";");
}

export function serialiserCsv(
  entetes: readonly string[],
  lignes: readonly (readonly unknown[])[],
): string {
  return `\uFEFF${[entetes, ...lignes]
    .map(serialiserLigneCsv)
    .join("\r\n")}`;
}
