/**
 * Historique des publications de la vitrine, lu depuis le journal d'audit.
 *
 * Le centre de controle publie le contenu de la vitrine a travers
 * `agency_site_content` et journalise chaque publication avec l'action
 * `contenu_vitrine_modifie`. Ce module ne cree aucune table : il donne une
 * forme stable et sure aux lignes de `public.admin_audit_log`, pour que la
 * route d'historique n'ait pas a deviner quelles sections ont change ni a
 * exposer les documents complets au navigateur.
 *
 * Le calcul compare les cles de premier niveau seulement. Une section ajoutee
 * plus tard par le site reste donc visible comme « modifiee » sans que la
 * console ait besoin de connaitre sa forme.
 *
 * Le code reste sans accents, comme le reste de la plateforme ; les messages
 * destines a l'administrateur sont accentues dans la route et les composants.
 */

/** Une version publiee, telle que l'ecran d'historique la consomme. */
export type VersionVitrine = {
  id: number;
  at: string;
  acteur: string;
  sections: string[];
};

/** Action ecrite par `app/api/admin/agency/vitrine/route.ts` a chaque publication. */
export const ACTION_HISTORIQUE_VITRINE = "contenu_vitrine_modifie";

/** Action ecrite par la restauration d'une version. */
export const ACTION_RESTAURATION_VITRINE = "contenu_vitrine_restaure";

function estObjet(valeur: unknown): valeur is Record<string, unknown> {
  return Boolean(valeur && typeof valeur === "object" && !Array.isArray(valeur));
}

/**
 * Serialisation stable d'une valeur JSON.
 *
 * `JSON.stringify` conserve l'ordre d'insertion des cles : deux documents
 * identiques mais construits dans un ordre different passeraient pour
 * differents. On trie donc les cles a chaque niveau et on ignore les valeurs
 * `undefined`, qui ne representent pas une donnee publiee.
 */
function serialiserStable(valeur: unknown): string {
  if (valeur === undefined) return "undefined";
  if (valeur === null || typeof valeur !== "object") {
    return JSON.stringify(valeur) ?? "null";
  }
  if (Array.isArray(valeur)) {
    return `[${valeur.map(serialiserStable).join(",")}]`;
  }
  const objet = valeur as Record<string, unknown>;
  const cles = Object.keys(objet)
    .filter((cle) => objet[cle] !== undefined)
    .sort();
  return `{${cles.map((cle) => `${JSON.stringify(cle)}:${serialiserStable(objet[cle])}`).join(",")}}`;
}

/**
 * Cles de premier niveau reellement modifiees entre deux documents JSON.
 *
 * Renvoie l'union triee des cles dont la valeur differe, en ignorant les cles
 * absentes ou `undefined` des deux cotes. Si l'un des deux documents n'est pas
 * un objet, aucune comparaison n'a de sens : la liste est vide.
 */
export function sectionsModifiees(avant: unknown, apres: unknown): string[] {
  if (!estObjet(avant) || !estObjet(apres)) return [];

  const cles = new Set([...Object.keys(avant), ...Object.keys(apres)]);
  const modifiees: string[] = [];
  for (const cle of cles) {
    const valeurAvant = avant[cle];
    const valeurApres = apres[cle];
    if (valeurAvant === undefined && valeurApres === undefined) continue;
    if (serialiserStable(valeurAvant) !== serialiserStable(valeurApres)) {
      modifiees.push(cle);
    }
  }
  return modifiees.sort();
}

/**
 * Convertit une ligne d'audit en version affichable.
 *
 * L'identifiant peut arriver en chaine (selon le pilote et la taille du
 * `bigint`) : on le ramene a un nombre fini, ou a `0` si la valeur est
 * illisible. Aucun document complet ne sort d'ici, seulement les sections.
 */
export function versionDepuisLigne(ligne: {
  id: number | string;
  at: string;
  acteur: string;
  avant: unknown;
  apres: unknown;
}): VersionVitrine {
  const identifiant = typeof ligne.id === "number" ? ligne.id : Number(ligne.id);
  return {
    id: Number.isFinite(identifiant) ? identifiant : 0,
    at: ligne.at,
    acteur: ligne.acteur,
    sections: sectionsModifiees(ligne.avant, ligne.apres),
  };
}
