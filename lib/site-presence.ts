import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Presence des boutiques : la plateforme a-t-elle vu cette boutique recemment ?
 *
 * Une seule source de verite, `public.sites.last_seen_at`, et une seule regle
 * pour en tirer un etat. Tout ce qui affiche « en ligne » ou « hors ligne »
 * passe par `siteEstEnLigne` : la sonde et le tableau de bord lisent la meme
 * donnee avec la meme fenetre, donc ne peuvent pas se contredire.
 *
 * L'etat n'est jamais stocke, il se derive de l'horodatage a chaque lecture.
 * La colonne `health_status` faisait le contraire : elle garderait « en_ligne »
 * indefiniment alors que le calcul disait « hors ligne », et le tableau de bord
 * affichait les deux a cote l'un de l'autre. Un etat duplique est toujours
 * bon pour une source et faux pour l'autre ; mieux vaut le calcul unique.
 *
 * Ce qui est stocke reste donc un simple horodatage, et meme lui n'est ecrit
 * que lorsqu'il a grandi. La regle qui decide de l'ecriture vit en base
 * (`public.noter_presence_site`, migration 202610020001) et non ici : c'est le
 * seul endroit ou la comparaison peut se faire, et elle s'y fait sous le
 * verrou de la ligne qu'elle vise. Aucun etat derive ne revient dans le
 * depot : ni colonne « en ligne », ni cache d'activite, ni compteur.
 */

/**
 * Duree sans appel API au-dela de laquelle une boutique est consideree hors
 * ligne.
 *
 * Volontairement large : une boutique n'appelle `/api/v1/*` que lorsqu'une page
 * a besoin de la plateforme, pas en permanence. Une fenetre courte ferait
 * clignoter l'etat au moindre creux de trafic, et l'observateur apprendrait
 * vite a l'ignorer.
 *
 * Seul endroit du depot ou cette duree est ecrite. Les trois consommateurs
 * (tableau de bord, sonde, ecriture a l'authentification) l'importent.
 */
export const FENETRE_PRESENCE_MS = 90 * 60 * 1000;

/**
 * Fenetre de reecriture de `last_seen_at`, en minutes, passee a
 * `noter_presence_site`.
 *
 * Un neuvieme de la fenetre de presence, derive plutot qu'ecrit en dur : les
 * deux durees n'ont de sens que l'une par rapport a l'autre, donc changer la
 * fenetre de lecture doit changer aussi celle d'ecriture. Le rapport compte,
 * pas la valeur — `FENETRE_PRESENCE_MS / 9 / 60_000` vaut 10 minutes ici, et
 * vaudrait autre chose si la fenetre de presence changeait.
 *
 * Ce que le rapport achete et ce qu'il coute
 * -----------------------------------------
 * Ce qu'il coute : au pire, l'horodatage stocke a dix minutes du dernier
 * appel reel, donc une boutique vue il y a quatre-vingt-dix minutes peut etre
 * declaree hors ligne dix minutes trop tot. Dix minutes sur quatre-vingt-dix ne
 * se voient pas sur un tableau de bord, et ne se voient surtout pas comme une
 * panne : la marge existe deja, elle est seulement un dixieme plus etroite.
 *
 * Ce qu'il achete : l'ecriture. Une boutique qui sature sa limite de soixante
 * requetes par minute passait de soixante ecritures de presence par minute a
 * une seule, soit une ecriture pour six cents requetes. Sur le chemin le plus
 * chaud de la plateforme, ou chaque ecriture coute plus qu'une lecture, c'est
 * la difference entre deux ecritures par requete et une seule.
 *
 * Le minimum a une minute, parce qu'une fenetre nulle ou negative ferait
 * reecrire a chaque appel et rendrait la regle inerte. La fonction SQL
 * applique le meme garde-fou (`greatest(1, ...)`).
 */
export const FENETRE_RAFRAICHISSEMENT_PRESENCE_MIN = Math.max(
  1,
  Math.round(FENETRE_PRESENCE_MS / 9 / 60_000),
);

/**
 * Etat calcule d'une boutique.
 *
 * `maintenant` est injectable pour que tous les sites d'une meme reponse soient
 * evalues au meme instant, et pour que l'appel reste testable.
 */
export function siteEstEnLigne(
  lastSeenAt: string | null | undefined,
  maintenant: number = Date.now(),
): boolean {
  if (!lastSeenAt) return false;
  const vu = Date.parse(lastSeenAt);
  if (Number.isNaN(vu)) return false;
  // Un horodatage dans le futur vient d'une horloge desynchronisee : on ne le
  // compte pas comme une preuve de disponibilite.
  const ecart = maintenant - vu;
  return ecart >= 0 && ecart < FENETRE_PRESENCE_MS;
}

/**
 * Note qu'une boutique vient de s'authentifier avec succes.
 *
 * Appelee par `authenticateSite` : une requete qui passe l'authentification
 * prouve que la boutique repond reellement, mieux qu'un battement de coeur
 * declare. C'est donc ici, et seulement ici, que la presence se rafraichit.
 *
 * La decision d'ecrire n'est plus prise ici. `public.noter_presence_site`
 * compare en base `last_seen_at` a la fenetre de reecriture ci-dessus et
 * n'ecrit que si la presence est plus vieille : l'application n'a donc plus a
 * lire la ligne pour decider, et surtout elle n'ecrit plus a chaque requete.
 *
 * Cette fonction n'echoue jamais, et le contrat tient toujours
 * -----------------------------------------------------------
 * Elle n'a jamais echoue, et rien de ce qui suit ne l'a rendu valide par
 * megarde :
 *
 *   1. la requete est deja decidee quand elle arrive ici. La cle du site a ete
 *      comparee au secret, l'espace a ete resolu, la limite de debit est
 *      accordee. Refuser maintenant ferait echouer un appel metier
 *      parfaitement legitime pour une note d'activite, qui n'a aucun droit
 *      de veto sur une reponse deja acquise ;
 *   2. la presence se derive d'un horodatage, donc un peu plus ancien ne
 *      change aucun etat calcule — il retarde seulement la prochaine
 *      reecriture, qui sera faite par un appel suivant ;
 *   3. l'appel porte sur une base qui peut etre en cours de deploiement. Une
 *      migration pas encore appliquee fait echouer l'appel de fonction, et le
 *      deploiement doit pouvoir ouvrir une boutique avant que sa migration
 *      soit posee sur toutes les regions.
 *
 * Une seule issue distingue l'echec du fonctionnement normal
 * -------------------------------------------------------------------
 * La fonction de base renvoie l'horodatage ecrit, ou `null` lorsqu'elle n'a
 * rien eu a ecrire parce que la presence etait deja recente. Les deux cas sont
 * normaux et disent la meme chose pour l'appelant : la presence de cette
 * boutique est a jour. Seul un echec — reseau coupe, fonction absente, base
 * injoignable — renvoie `false` et se journalise.
 *
 * Journaliser l'absence de reecriture comme un avertissement remplirait le
 * journal d'evenements attendus, qui sont la quasi-totalite des appels : le
 * jour ou une vraie erreur passerait, personne ne la lirait plus. C'est
 * exactement l'alarme permanente qui disparait, et l'alarme qui manquera est
 * celle du jour du vrai incident.
 *
 * Deux horloges, et ce qu'il faut en attendre
 * -------------------------------------------
 * L'horodatage est desormais ecrit par la base (`now()` dans la fonction), donc
 * dans l'horloge de la base, ce qui est coherent avec la regle qui la compare.
 * `siteEstEnLigne` continue de comparer a l'horloge de l'application : les
 * deux horloges se rencontrent. Une desynchronisation ne peut pas rendre une
 * boutique joignable a tort — le garde-fou ci-dessus traite un horodatage
 * posterieur a l'heure de lecture comme une absence de preuve — mais elle peut
 * la declarer hors ligne pendant la duree exacte de l'ecart. C'est le prix,
 * minime et borne, d'avoir retire une ecriture par requete authentifiee.
 */
export async function noterPresenceSite(
  supabase: SupabaseClient<any, any, any>,
  siteId: string,
): Promise<boolean> {
  try {
    const { error } = await supabase.rpc("noter_presence_site", {
      p_site_id: siteId,
      p_fenetre_minutes: FENETRE_RAFRAICHISSEMENT_PRESENCE_MIN,
    });
    if (error) {
      console.error("[mgs-api] Presence du site non rafraichie.", error.message);
      return false;
    }
    // Deux reponses legitimement distinctes de la fonction de base, une seule
    // sortie pour l'appelant : un horodatage quand la base vient d'ecrire, et
    // `null` quand elle n'a rien eu a ecrire parce que la presence datait de
    // moins de FENETRE_RAFRAICHISSEMENT_PRESENCE_MIN minutes — le cas attendu de
    // la grande majorite des requetes, qui ne se journalise donc pas. `null`
    // couvre aussi l'absence de ligne a mettre a jour, ce qui ne peut pas
    // arriver ici puisque le site vient d'etre resolu, et qui n'est pas
    // davantage une erreur pour un appel deja authentifie.
    return true;
  } catch (error) {
    console.error("[mgs-api] Presence du site non rafraichie.", error);
    return false;
  }
}