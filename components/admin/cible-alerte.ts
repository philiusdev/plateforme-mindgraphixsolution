/**
 * La cible d'une alerte : l'element precis qu'elle designe.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE
 * ---------------------------------------------------------------------------
 * La cloche menait a l'onglet ; il fallait encore y retrouver la ligne. Une
 * alerte designe presque toujours un enregistrement precis — le site
 * injoignable, la demande en attente, le ticket — et l'identifiant de cet
 * enregistrement voyage avec l'alerte (`cible` dans la reponse). Ce module est
 * la validation, cote ecran, de ce que le serveur a pose : une console qui
 * faisait confiance aux cles d'un objet sans les relire ouvrirait n'importe
 * quel site_id fabrique a la main. Toute valeur absente, malformee ou hors
 * domaine est ignoree — l'alerte retombe alors sur la navigation d'onglet.
 *
 * Le serveur pose la meme forme dans `app/api/admin/notifications/route.ts` ;
 * les deux declarations sont volontairement identiques et se relisent en
 * meme temps.
 */

export const FAMILLES_CIBLE_ALERTE = ["site", "ticket", "demande", "agency-request", "client", "facture"] as const;
export type FamilleCibleAlerte = (typeof FAMILLES_CIBLE_ALERTE)[number];

export type CibleAlerte = {
  famille: FamilleCibleAlerte;
  /** Identifiant stable cote base (uuid pour site, ticket, demande, demande d'agence, client et facture). */
  id: string;
  /** Nom lisible quand il en existe un : la recherche d'onglet en depend. */
  libelle?: string;
  /**
   * Section de fiche visee, derivee cote console depuis la cle de l'alerte
   * (jamais depuis un champ backend nouveau) : « development » quand
   * l'alerte est un deploiement en echec (cle `deployment:...` cote mgs).
   */
  section?: "development";
};

/** Un identifiant plausible : lettres, chiffres, tirets — ni slash ni espace. */
const MOTIF_IDENTIFIANT = /^[A-Za-z0-9_-]{1,64}$/;
const LONGUEUR_LIBELLE_MAX = 120;

/**
 * La cible validee, ou `undefined` quand la valeur n'est pas une cible.
 *
 * Les champs en trop sont retires, pas rejetes : ils n'ont aucune utilite
 * ici et n'ouvrent rien. Un `id` qui ne ressemble pas a un identifiant est
 * refuse net — c'est lui qui commande l'ouverture de la fiche.
 */
export function lireCibleAlerte(valeur: unknown): CibleAlerte | undefined {
  if (!valeur || typeof valeur !== "object") return undefined;
  const candidat = valeur as Record<string, unknown>;
  const famille = candidat.famille;
  if (typeof famille !== "string" || !(FAMILLES_CIBLE_ALERTE as readonly string[]).includes(famille)) {
    return undefined;
  }
  const id = candidat.id;
  if (typeof id !== "string" || !MOTIF_IDENTIFIANT.test(id)) return undefined;
  const libelleBrut = candidat.libelle;
  const libelle = typeof libelleBrut === "string" && libelleBrut.trim()
    ? libelleBrut.trim().slice(0, LONGUEUR_LIBELLE_MAX)
    : undefined;
  return libelle === undefined
    ? { famille: famille as FamilleCibleAlerte, id }
    : { famille: famille as FamilleCibleAlerte, id, libelle };
}
