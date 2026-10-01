/**
 * Les niveaux d'administration de la plateforme — et rien d'autre.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER SEPARE DE `lib/platform-admin-auth.ts`
 * ---------------------------------------------------------------------------
 * L'ordre des niveaux est une regle que deux fois doit lire : la garde serveur,
 * qui refuse une requete sous-alimentee, et la console, qui decide quels onglets
 * montrer. Dupliquer la liste dans le client aurait deux definitions qui
 * divergent au premier changement de migration — et la console afficherait un
 * onglet que la garde refuse, ce qui se lit comme une panne.
 *
 * Ce module ne contient donc QUE la regle, sans aucune dependance : ni
 * Supabase, ni `next/server`, ni `next/headers`. Il peut etre importe par un
 * composant client. `lib/platform-admin-auth.ts` le reexporte, donc les
 * appelants serveur continuent d'importer la garde par le meme chemin qu'avant,
 * et il n'y a toujours qu'une seule definition du niveau.
 *
 * Ce module n'est PAS la porte d'acces : il ne lit ni cookie ni base, et ne
 * refuse rien. La porte reste `requirePlatformAdmin()`, seule habilitee a dire
 * ce que quelqu'un a le droit de faire.
 */

/**
 * Les trois niveaux, du plus faible au plus fort.
 *
 * Les valeurs sont celles de la colonne `platform_admins.role` : le niveau et
 * le role sont volontairement le meme mot, pour qu'aucune chaine ne puisse les
 * separer. `lecture` voit, `admin` agit, `superadmin` gere les comptes.
 */
export type NiveauAdministration = "lecture" | "admin" | "superadmin";

/** Les niveaux, dans l'ordre du plus faible au plus fort. */
export const NIVEAUX_ADMINISTRATION: readonly NiveauAdministration[] = ["lecture", "admin", "superadmin"];

/**
 * Rang de chaque niveau. La comparaison se fait par ce rang, jamais par
 * comparaison de chaines : l'ordre des niveaux est une regle du code, il ne doit
 * pas dependre de l'ordre d'ecriture du tableau ci-dessus.
 */
export const RANG_DES_NIVEAUX: Record<NiveauAdministration, number> = {
  lecture: 1,
  admin: 2,
  superadmin: 3,
};

/** Vrai quand la valeur est un niveau du code. Une valeur inconnue ne l'est pas. */
export function estNiveauAdministration(valeur: unknown): valeur is NiveauAdministration {
  return typeof valeur === "string" && (NIVEAUX_ADMINISTRATION as readonly string[]).includes(valeur);
}

/**
 * Vrai quand `role` atteint au moins `exige`.
 *
 * Le rang du niveau inconnu est `0`, donc un role illisible ne passe rien : le
 * defaut prudent est de refuser, jamais d'ouvrir. Une liste d'onglets filtree
 * par cette fonction montre alors moins d'onglets plutot que d'en montrer trop,
 * ce qui est le sens de l'erreur.
 */
export function niveauAtteint(role: NiveauAdministration, exige: NiveauAdministration): boolean {
  return RANG_DES_NIVEAUX[role] >= RANG_DES_NIVEAUX[exige];
}