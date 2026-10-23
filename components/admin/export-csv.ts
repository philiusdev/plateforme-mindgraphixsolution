/**
 * L'export CSV des listes paginees.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * La facturation avait deja « Exporter cette page en CSV », ecrit une fois
 * dans son panneau : `serialiserCsv` existe, mais le telechargement — la
 * capture d'un objet URL, un clic programmatique, une liberation differee —
 * etait un bloc copie. Trois listes le voulaient : les boutiques, les demandes,
 * les tickets. Trois copies d'un bloc qui ne rend rien, donc un module.
 *
 * La regle est la meme que pour la facturation : un telechargement porte la
 * PAGE AFFICHEE, pas la table entiere. Le total de la pagination est annonce
 * a l'ecran, la page courante est ce que l'operateur voit, exporter « tout »
 * exigerait une lecture serveur supplementaire qui n'existe pas encore.
 *
 * Le nom de fichier est date : trois exports dans le meme repertoire de
 * telechargement ne doivent pas s'ecraser mutuellement.
 */

import { serialiserCsv } from "@/lib/admin-csv";

/** La date raccourcie d'un nom de fichier : `2026-10-23`. */
function suffixeDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Provoque un telechargement de navigateur, et rien de plus.
 *
 * Ne rend rien et ne leve rien : le CSV est deja fabrique, le navigateur sait
 * ecrire un fichier. L'objet URL est libere dans une minuterie parce que le
 * clic est programme et que revoker immédiatement tuerait le telechargement
 * sur certains navigateurs.
 */
export function televerserCsv(contenu: string, nomFichier: string) {
  const url = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8" }));
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = `${nomFichier}-${suffixeDate()}.csv`;
  lien.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Fabrique et televerse le CSV de la page affichee. */
export function exporterListeCsv(
  nomFichier: string,
  entetes: readonly string[],
  lignes: readonly (readonly unknown[])[],
) {
  televerserCsv(serialiserCsv(entetes, lignes), nomFichier);
}
