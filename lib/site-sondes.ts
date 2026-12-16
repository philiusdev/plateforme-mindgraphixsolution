/**
 * Historique des sondes de joignabilite d'un site : lecture defensive du
 * payload et libelles.
 *
 * Le service rend `{ site_id, sondes: [{ reachable, http_status,
 * probed_at }] }`, plus recent d'abord, borne en nombre. Ce module ramene
 * ce payload a une forme que la fiche peut afficher sans rien inventer :
 * une mesure indispensable absente ou illisible rend la lecture entiere
 * indisponible (la fiche le dit et propose de reessayer) plutot que de
 * dessiner une liste tronquee ou fausse. Une liste reellement vide reste
 * un fait accepte, distinct d'un echec de lecture.
 */

/** Un passage de sonde persiste : joignable ou non, code HTTP vu le cas echeant. */
export type SondeSite = {
  reachable: boolean;
  http_status: number | null;
  probed_at: string;
};

export type HistoriqueSondes = {
  site_id: string;
  sondes: SondeSite[];
};

function texteOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur ? valeur : null;
}

/**
 * Ramene le payload du service a la forme de la fiche, ou `null` si une
 * mesure indispensable est illisible (`reachable` non booleen, `http_status`
 * ni entier ni null, `probed_at` absent ou non datable). `http_status`
 * absent vaut `null` : le passage n'a vu aucune reponse HTTP.
 */
export function normaliserSondes(valeur: unknown): HistoriqueSondes | null {
  if (!valeur || typeof valeur !== "object") return null;
  const corps = valeur as Record<string, unknown>;
  if (!Array.isArray(corps.sondes)) return null;
  const sondes: SondeSite[] = [];
  for (const entree of corps.sondes) {
    if (!entree || typeof entree !== "object") return null;
    const ligne = entree as Record<string, unknown>;
    if (typeof ligne.reachable !== "boolean") return null;
    const probedAt = texteOuNull(ligne.probed_at);
    if (!probedAt || !Number.isFinite(Date.parse(probedAt))) return null;
    let httpStatus: number | null = null;
    if (ligne.http_status === undefined || ligne.http_status === null) {
      httpStatus = null;
    } else if (
      typeof ligne.http_status === "number" &&
      Number.isFinite(ligne.http_status) &&
      Number.isInteger(ligne.http_status)
    ) {
      httpStatus = ligne.http_status;
    } else {
      return null;
    }
    sondes.push({ reachable: ligne.reachable, http_status: httpStatus, probed_at: probedAt });
  }
  return { site_id: texteOuNull(corps.site_id) ?? "", sondes };
}

export type EtatSonde = {
  libelle: string;
  ton: "vert" | "rouge";
};

/** Pastille d'un passage : joignable sur le vert, injoignable sur le rouge. */
export function etatSonde(sonde: SondeSite): EtatSonde {
  return sonde.reachable
    ? { libelle: "Joignable", ton: "vert" }
    : { libelle: "Injoignable", ton: "rouge" };
}

/**
 * Un instant additif relu defensivement (`unreachable_since` de la ligne
 * site) : chaine datable telle quelle, sinon `null` — champ absent chez
 * un ancien backend, valeur illisible. L'appelant masque alors la ligne,
 * sans date inventee ni erreur.
 */
export function instantValideOuNull(valeur: unknown): string | null {
  const texte = texteOuNull(valeur);
  if (!texte || !Number.isFinite(Date.parse(texte))) return null;
  return texte;
}
