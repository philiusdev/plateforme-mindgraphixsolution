/**
 * Briques d'observabilite des taches periodiques : le temps qu'il reste, et la
 * forme d'une ligne de journal.
 *
 * Le probleme
 * -----------
 * Une tache periodique qui echoue en silence est la plus difficile a diagnostiquer
 * du depot, parce que rien ne signale qu'elle ne fait plus son travail. Une
 * purge de journaux qui n'a retire que la premiere tranche d'un arriere de
 * dizaines de millions de lignes renvoie `ok: true` : le cron est vert, la
 * reponse est verte, et le disque se remplit quand meme. Trois semaines plus
 * tard, le symptome est une base qui n'accepte plus rien, et la cause est un
 * budget de temps atteint il y a longtemps. Il faut donc que le partial soit
 * annonce comme tel, et qu'il soit chiffre.
 *
 * Deux echappatoires font trop de travail dans le meme fichier
 * -----------------------------------------------------------
 * Chacune des fonctions de ce module est triviale. Chacune existe malgre cela,
 * parce que les regles qu'elles encodent sont precisement celles qu'on reecrit
 * differement a chaque appel, et qu'une divergence entre deux appels a une
 * tache periodique se remarque des semaines plus tard : une marge de temps
 * pastee a la main dans deux boucles differentes, ou une mesure du temps
 * ecoulee prise depuis le mauvais point de depart.
 *
 * Ce que ce module ne fait pas
 * -----------------------------
 * Il ne connait ni table, ni cron, ni seuil de conservation. Il ne mesure rien :
 * il fournit le budget, la decision « peut-on encore travailler » et une forme
 * de journal stable. Tout ce qui depend d'une table ou d'une politique de
 * conservation reste dans la route qui possede la table.
 */

/**
 * Duree maximale d'execution d'une fonction serverless chez Vercel.
 *
 * Ce n'est pas une limite de notre code : c'est celle de la plateforme, et elle
 * s'applique a la totalite du temps d'execution, requetes base comprises. Une
 * fonction coupee a ce terme ne renvoie rien du tout — pas de corps de
 * reponse, pas de code de statut — et les transactions ouvertes a cet instant
 * sont annulees par la deconnexion.
 *
 * Consequence pour une tache qui ecrit en base : annuler la transaction
 * annule le travail. Une purge coupee en plein chemin n'a donc supprime AUCUNE
 * des lignes qu'elle avait effacees jusque-la, ce qui est pire qu'une purge
 * partielle. Tout budget d'une tache periodique doit donc etre calcule contre
 * cette duree, pas contre la duree du travail utile.
 */
export const LIMITE_EXECUTION_MS = 60_000;

/**
 * Marge a reserver entre le budget d'une boucle et la limite de la plateforme.
 *
 * Elle couvre ce que la boucle ne controle pas : le retour d'un passage
 * encore en cours au moment ou l'on decide de ne plus en lancer, les requetes
 * de mesure faites apres la boucle, et la serialisation de la reponse.
 *
 * Une marge n'est pas une precaution de style : elle est la part du temps
 * d'execution qui n'est pas au budget, et une boucle qui la consomme est une
 * fonction qui finit par etre tuee sans avoir rendu la main.
 */
export const MARGE_REPONSE_MS = 20_000;

/** Budget de temps d'une tache periodique, mesure depuis son point de depart. */
export type Budget = {
  /** Instant de depart, en millisecondes epoch. */
  debutMs: number;
  /** Duree totale accordee a la boucle, marge de reponse exclue. */
  limiteMs: number;
};

/**
 * Ouvre un budget a l'instant courant.
 *
 * `maintenantMs` est injectable pour que le calcul reste testable et pour que
 * la meme mesure serve a tous les appels de la boucle : un budget mesure depuis
 * deux points de depart differents donne deux arrets differents pour le meme
 * etat du systeme.
 */
export function ouvrirBudget(limiteMs: number, maintenantMs: number = Date.now()): Budget {
  return { debutMs: maintenantMs, limiteMs };
}

/** Duree ecoulee depuis l'ouverture du budget. Jamais negative. */
export function ecouleMs(budget: Budget, maintenantMs: number = Date.now()): number {
  return Math.max(0, maintenantMs - budget.debutMs);
}

/** Duree encore disponible avant epuisement du budget. Jamais negative. */
export function resteMs(budget: Budget, maintenantMs: number = Date.now()): number {
  return Math.max(0, budget.limiteMs - ecouleMs(budget, maintenantMs));
}

/**
 * Un appel de `dureePrevueMs` tient-il encore dans le budget, marge comprise ?
 *
 * La question n'est pas « ai-je du temps ? » mais « ai-je le temps de finir ce
 * que je lance ? ». Une boucle qui teste le reste du budget avant chaque
 * iteration peut tres bien lancer un appel qui deborde : le travail est alors
 * coupe par la plateforme, donc annule, et la boucle a consomme du budget pour
 * produire un echec.
 *
 * `dureePrevueMs` vient de la duree reellement observee au passage precedent.
 * Une prevision mesuree vaut mieux qu'une constante supposee : elle dit ce que
 * la base a fait la derniere fois, la ou une constante dit ce qu'on souvient
 * qu'elle faisait. Elle se trompe quand la base change de regime, et c'est
 * exactement le cas ou l'on veut s'arreter tot plutot que tard.
 */
export function budgetTient(
  budget: Budget,
  dureePrevueMs: number,
  margeMs: number = 0,
  maintenantMs: number = Date.now(),
): boolean {
  return resteMs(budget, maintenantMs) - margeMs >= dureePrevueMs;
}

/**
 * Une ligne de journal serveur, toujours la meme forme.
 *
 * Le prefixe identifie le module comme le fait deja le reste du depot
 * (`[mgs-maintenance]`), et le detail est un objet : une ligne
 * `console.log("texte")` ne se filtre pas, ne s'agrege pas, et ne dit pas
 * combien de passages ont eu lieu. Les evenements qui interessent une tache
 * periodique sont des NOMBRES — combien de passages, combien de lignes, en
 * combien de temps — et un nombre ecrit en toutes lettres dans une phrase
 * n'est plus relisible dans six mois.
 */
export function journaliser(
  prefixe: string,
  message: string,
  details?: Record<string, unknown>,
): void {
  if (details === undefined) console.log(`[${prefixe}] ${message}`);
  else console.log(`[${prefixe}] ${message}`, details);
}