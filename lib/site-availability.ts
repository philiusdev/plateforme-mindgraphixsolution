import { request as requestHttp, Agent as AgentHttp } from "node:http";
import { request as requestHttps, Agent as AgentHttps } from "node:https";
import type { LookupFunction } from "node:net";
import type { LookupAddress } from "node:dns";

import { getAdminClient } from "./supabase-admin";
import { resoudreHotePublic, urlEstTestable } from "./public-network";
export { urlEstTestable } from "./public-network";

/**
 * Joignabilite reelle d'une boutique.
 *
 * `last_seen_at` repond a « la boutique nous a-t-elle appele recemment ? ».
 * C'est une mesure d'activite, pas de disponibilite : une boutique sans visite
 * depuis deux heures y passe pour eteinte, et une boutique dont le site est
 * tombe y passe pour vivante tant qu'un service l'interroge. Les deux etats
 * meritent d'etre nommes separement, et c'est ce que fait ce module :
 *
 *   joignable : l'adresse publique repond-elle ?
 *   actif     : la boutique a-t-elle appele l'API recemment ?
 *
 * Un site joignable mais inactif est une boutique qui n'a pas de visiteur. Ce
 * n'est pas une panne, et la console doit pouvoir le dire sans dramatiser.
 *
 * Ce module teste des sites CLIENTS, en nombre inconnu et potentiellement
 * eleve. Toute la conception de `enregistrerProbes` decoule de la seule chose
 * qu'un tableau de bord ne peut pas se permettre : ne pas repondre. Un ecran
 * qui expire n'affiche rien du tout, alors qu'un ecran qui repond vite avec
 * quelques centaines d'etats reels et le reste en « inconnu » reste utile —
 * et le cache de cinq minutes fait converger le reste a l'usage.
 */

/** Duree au dela de laquelle une boutique appelante est consideree inactive. */
export const FENETRE_ACTIVITE_MS = 90 * 60 * 1000;

/** Duree pendant laquelle un resultat de test est reutilise sans retester. */
export const DUREE_VALIDITE_PROBE_MS = 5 * 60 * 1000;

export type EtatSite = "joignable" | "injoignable" | "inconnu";

/**
 * Delai maximal accorde a une tentative HTTP. Au-dela, la tentative est
 * abandonnee et une autre methode prend le relais.
 *
 * Quatre secondes, et non deux et demi : un demarrage a froid Vercel depasse
 * regulierement 2,5 s sans que la boutique soit en panne. Une alerte « site
 * injoignable » doit signaler une indisponibilite reelle, pas une lenteur
 * passagere. Le budget du lot reste la garde-fou : si les tentatives depassent
 * sa part reservee aux sondes, le site est rendu `inconnu` et rien n'est ecrit.
 *
 * Chaque methode HTTP est bornee a 4 s ; le controle global laisse ensuite
 * une seconde methode (GET) verifier les sites dont la page d'accueil tarde ou
 * refuse HEAD.
 */
const DELAI_TENTATIVE_PROBE_MS = 4000;
const DELAI_PROBE_MS = DELAI_TENTATIVE_PROBE_MS * 2 + 500;

/**
 * Pause avant la derniere verification, quand HEAD et GET ont tous deux
 * echoue. Elle laisse passer un incident reseau d'un instant sans transformer
 * une lenteur isolee en `reachable = false` persistant.
 */
const DELAI_CONFIRMATION_PROBE_MS = 250;

/**
 * Nombre de taches menees de front — d'abord les sondes, puis les ecritures,
 * qui ne se recouvrent jamais.
 *
 * 16 pour trois raisons. Un worker tient une connexion sortante et rien
 * d'autre : c'est une borne de sockets et de requetes, pas de memoire. Cela
 * couvre une palmaree de boutiques en une ou deux vagues, ce qui est le lot
 * reel de la console, au lieu d'une vague par boutique. Et au-dela, ce n'est
 * plus le pool qui limite quoi que ce soit : c'est le budget, donc augmenter
 * cette valeur ne ferait que transformer des limites en rafales.
 *
 * Pas de `Promise.all` sur la liste entiere : a 10 000 sites, ouvrir 10 000
 * sockets d'un coup est la maniere la plus courte de faire tomber l'instance
 * qui affiche le tableau de bord. Pas de dependance non plus : un pool de
 * workers tient dans vingt lignes et ne rajoute rien au bundle.
 */
const CONCURRENCE_TACHES = 16;

/**
 * Budget de temps du lot entier, sondes (HEAD puis GET de repli) puis ecritures.
 *
 * Ce n'est pas une optimisation, c'est une condition d'existence : au-dela de
 * la limite d'execution d'une fonction serverless, le tableau de bord ne
 * repond plus du tout, et un tableau de bord muet pendant un incident est
 * exactement le moment ou il sert. Au-dela du budget, les sites non testes
 * sont rendus « inconnu » et ne sont PAS ecrits : on ne fabrique pas une
 * donnee qu'on n'a pas mesuree.
 */
const BUDGET_LOT_MS = 8_000;

/**
 * Part du budget reservee a l'ecriture des resultats deja obtenus.
 *
 * Une sonde qui aboutit n'a pas interest a etre perdue : son resultat serait
 * re-sonde au prochain affichage, donc repete pour rien. Les deux tiers du
 * budget vont donc aux sondes, et le dernier tiers a l'ecriture des resultats,
 * dont le nombre est borne par le nombre de sondes reussies.
 */
const PART_ECRITURE = 0.3;

/**
 * Teste une adresse et renvoie l'etat, ou `inconnu` si le test n'a pas pu etre
 * conduit (URL absente ou non testable). `inconnu` n'est jamais traite comme une
 * panne : on ne sait pas, ce n'est pas la meme chose que savoir que c'est casse.
 *
 * `signal` permet a l'appelant d'interrompre la sonde sans la confondre avec un
 * echec du site : une requete coupee par le budget du lot n'a pas appris que la
 * boutique etait tombee, et c'est a l'appelant de la traduire en `inconnu`.
 */
export async function testerUrl(url: string | null | undefined, signal?: AbortSignal): Promise<EtatSite> {
  if (!urlEstTestable(url)) return "inconnu";
  const cible = new URL(url as string);
  const nomHote = cible.hostname.replace(/^\[|\]$/g, "");
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), DELAI_PROBE_MS);
  // Le lien entre le budget du lot et la requete en cours. Sans lui, une sonde
  // deja partie continue de courir apres l'echeance : le budget bornerait le
  // demarrage des sondes, pas leur duree, et donc pas la reponse.
  const interrompre = () => controleur.abort();
  if (signal?.aborted) controleur.abort();
  else signal?.addEventListener("abort", interrompre, { once: true });
  let adressesValidees: Promise<LookupAddress[]> | null = null;
  const lookupSecurise: LookupFunction = (_hostname, options, callback) => {
    adressesValidees ??= resoudreHotePublic(nomHote);
    void adressesValidees.then(
      (adresses) => {
        if (options.all) callback(null, adresses);
        else callback(null, adresses[0].address, adresses[0].family);
      },
      (cause: unknown) => {
        const erreur = cause instanceof Error ? cause : new Error("Résolution DNS refusée.");
        callback(Object.assign(erreur, { code: "EACCES" }), "", 0);
      },
    ).catch((cause: unknown) => {
      console.error("[site-availability] Échec interne pendant la sonde DNS.", cause instanceof Error ? cause.message : cause);
    });
  };
  try {
    const envoyer = cible.protocol === "https:" ? requestHttps : requestHttp;
    const demander = (method: "HEAD" | "GET") => new Promise<number>((resolve, reject) => {
      const agent = cible.protocol === "https:"
        ? new AgentHttps({ keepAlive: false })
        : new AgentHttp({ keepAlive: false });
      const tentative = new AbortController();
      const minuteurTentative = setTimeout(
        () => tentative.abort(),
        DELAI_TENTATIVE_PROBE_MS,
      );
      const interrompre = () => tentative.abort();
      if (controleur.signal.aborted) tentative.abort();
      else controleur.signal.addEventListener("abort", interrompre, { once: true });

      const requete = envoyer(cible, {
        method,
        agent,
        lookup: lookupSecurise,
        signal: tentative.signal,
        headers: { "user-agent": "MGS-Console/1.0 (test de joignabilite)" },
      }, (reponse) => {
        const statut = reponse.statusCode;
        if (statut === undefined) {
          reponse.destroy();
          reject(new Error("Réponse HTTP sans code de statut."));
          return;
        }
        resolve(statut);
        if (method === "GET") reponse.destroy();
        else reponse.resume();
      });
      requete.once("error", reject);
      requete.once("close", () => {
        clearTimeout(minuteurTentative);
        controleur.signal.removeEventListener("abort", interrompre);
        agent.destroy();
      });
      requete.end();
    });

    // Pas de suivi de redirection : une URL publique ne doit pas pouvoir
    // rediriger la requête vers un hôte interne. Les réponses 3xx prouvent
    // néanmoins que l'adresse publique répond. Certains hébergements sont
    // lents ou traitent mal HEAD sur leur page d'accueil ; un GET borné permet
    // de distinguer ce cas d'une boutique réellement injoignable.
    try {
      const statutHead = await demander("HEAD");
      if (statutHead < 500) return "joignable";
    } catch {
      if (controleur.signal.aborted) return "injoignable";
    }

    try {
      const statutGet = await demander("GET");
      if (statutGet < 500) return "joignable";
    } catch {
      if (controleur.signal.aborted) return "injoignable";
    }

    // HEAD et GET ont echoue : une seule mesure negative ne suffit pas a
    // declarer la boutique en panne. Un dernier GET, apres une courte pause,
    // absorbe l'incident reseau d'un instant. Si le budget du lot a interrompu
    // la sonde, on ne fabrique pas de verdict : `mesurerSite` traduira l'arret
    // en `inconnu`.
    if (!controleur.signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, DELAI_CONFIRMATION_PROBE_MS));
      try {
        const statutConfirmation = await demander("GET");
        if (statutConfirmation < 500) return "joignable";
      } catch {
        // La confirmation a echoue elle aussi : la boutique reste injoignable.
      }
    }

    return "injoignable";
  } catch {
    // Reseau coupe, DNS en panne, certificat expire, delai depasse : dans tous
    // ces cas la boutique n'est pas joignable par le client non plus.
    return "injoignable";
  } finally {
    clearTimeout(minuteur);
    signal?.removeEventListener("abort", interrompre);
  }
}

export function siteEstActif(lastSeenAt: string | null | undefined, maintenant: number): boolean {
  if (!lastSeenAt) return false;
  const t = Date.parse(lastSeenAt);
  if (Number.isNaN(t)) return false;
  return maintenant - t <= FENETRE_ACTIVITE_MS;
}

type SiteATester = { id: string; url: string | null; probed_at: string | null; reachable: boolean | null };

/**
 * Resultat brut d'un test, avant enregistrement. La fonction ne touche pas la
 * base : c'est l'appelant qui decide, ce qui permet a la sonde de repondre
 * immediatement sans ecrire a chaque consultation du tableau de bord.
 */
export type ResultatProbe = { siteId: string; etat: EtatSite; testeAt: string };

/**
 * Une mesure et ce qu'elle merite comme ecriture.
 *
 * `aEcrire` est la reponse a une question que l'ancien code ne se posait pas :
 * a-t-on reellement teste cette boutique ? Un resultat relu du cache, ou rendu
 * `inconnu` faute de temps, ne doit pas etre ecrit — sinon la base enregistre
 * « teste a l'instant » pour un test qui n'a pas eu lieu, et la sonde de sante
 * cesse de pouvoir dire quels tests sont perimes.
 */
type Mesure = { resultat: ResultatProbe; aEcrire: boolean };

function mesure(site: SiteATester, etat: EtatSite, testeAt: string, aEcrire: boolean): Mesure {
  return { resultat: { siteId: site.id, etat, testeAt }, aEcrire };
}

function etatDepuisDrapeau(joignable: boolean | null): EtatSite {
  if (joignable === null) return "inconnu";
  return joignable ? "joignable" : "injoignable";
}

/**
 * Le test d'un site, en tenant compte du budget du lot.
 *
 * Trois chemins, et le seul qui ecrit est celui qui a reellement interrogé le
 * serveur :
 *
 *   cache     le resultat date de moins de `DUREE_VALIDITE_PROBE_MS` : on le
 *             reutilise tel quel, et on n'ecrit rien.
 *   inconnu   URL non testable, ou budget epuise : on rend `inconnu`, et on
 *             n'ecrit rien. `inconnu` n'est pas « injoignable » : c'est la
 *             difference entre « la boutique ne repond pas » et « je n'ai pas
 *             eu le temps de demander ».
 *   mesure    la sonde a ete conduite jusqu'a son terme : on rend son etat et
 *             on ecrit.
 */
async function mesurerSite(
  site: SiteATester,
  signalLot: AbortSignal | null,
  echeanceSondes: number,
): Promise<Mesure> {
  const testeAt = new Date().toISOString();
  // Un resultat recent suffit : retester a chaque affichage(transformerait la
  // console en charge continue sur les sites clients) et retarderait l'affichage
  // pour rien.
  if (site.probed_at && Date.now() - Date.parse(site.probed_at) < DUREE_VALIDITE_PROBE_MS) {
    return mesure(site, etatDepuisDrapeau(site.reachable), site.probed_at, false);
  }
  if (!urlEstTestable(site.url)) return mesure(site, "inconnu", testeAt, false);
  // Verifie avant de partir, pas seulement pendant : une file de milliers de
  // sites en attente doit se vider en rendant `inconnu`, pas en ouvrant dix
  // mille requetes que l'echeance va interrompre une par une.
  if (signalLot && (signalLot.aborted || Date.now() >= echeanceSondes)) {
    return mesure(site, "inconnu", testeAt, false);
  }
  const etat = await testerUrl(site.url, signalLot ?? undefined);
  // Coupee par le budget du lot, pas par le site : la boutique n'a pas repondu
  // « non », elle n'a pas eu la place de repondre. La declarer injoignable
  // pecherait une panne qui n'existe pas, et l'ecrire en base rendrait cette
  // panne persistante jusqu'au prochain affichage.
  if (signalLot?.aborted) return mesure(site, "inconnu", testeAt, false);
  return mesure(site, etat, testeAt, true);
}

/**
 * Teste un site seul, sans budget : le comportement historique, pour un site
 * demande isolement.
 */
export async function testerSite(site: SiteATester): Promise<ResultatProbe> {
  return (await mesurerSite(site, null, Number.POSITIVE_INFINITY)).resultat;
}

/**
 * Applique `tache` a chaque entree, avec au plus `concurrences` taches en vol,
 * et rend les resultats dans l'ordre des entrees.
 *
 * L'ordre de retour est une partie du contrat : l'appelant peut donc relier
 * chaque resultat a son site sans porter d'identifiant dans la valeur.
 *
 * `rotation` decalage de depart, pour que le lot ne consomme pas toujours la
 * meme tete de liste. Sans lui, a 10 000 sites, tout le budget partirait sur les
 * 16 premiers a chaque ouverture, et la queue ne serait jamais testee : ses
 * resultats vieilliraient indefiniment et ces boutiques resteraient « inconnu »
 * pour toujours. Le decalage avance avec l'horloge, d'une position par tranche
 * de `BUDGET_LOT_MS` : les ouvertures espacees regardent donc des bouts
 * differents de la liste, et comme il avance d'une seule position a la fois,
 * aucune position n'est sautee — la queue finit toujours par etre atteinte.
 *
 * `tache` ne doit pas lever : un rejet ferait echouer le lot et laisserait les
 * autres workers continuer en arriere-plan.
 */
async function paralleleBorne<T, R>(
  entrees: readonly T[],
  concurrences: number,
  tache: (entree: T, index: number) => Promise<R>,
  rotation = 0,
): Promise<R[]> {
  const resultats: R[] = new Array<R>(entrees.length);
  if (entrees.length === 0) return resultats;
  let reste = entrees.length;
  let curseur = ((rotation % entrees.length) + entrees.length) % entrees.length;
  const worker = async (): Promise<void> => {
    while (reste > 0) {
      // La prise d'un indice est synchrone du decrement : deux workers ne
      // peuvent donc jamais repartir sur le meme site.
      const index = curseur;
      reste -= 1;
      curseur = index + 1 === entrees.length ? 0 : index + 1;
      resultats[index] = await tache(entrees[index], index);
    }
  };
  const nombre = Math.min(concurrences, entrees.length);
  await Promise.all(Array.from({ length: nombre }, worker));
  return resultats;
}

/**
 * Teste une liste de sites et enregistre les resultats.
 *
 * Trois garanties, et chacune corrige une boucle sequentielle sans borne :
 *
 *   * les sondes tournent dans un pool de `CONCURRENCE_TACHES` workers, avec un
 *     budget global : au-dela, les sites non testes rendent `inconnu` ;
 *   * seuls les sites reellement sondes sont ecrits — un resultat relu du cache
 *     ne declenche aucune transaction, ce que le code precedent faisait pour
 *     chaque boutique, donc aussi a chaque affichage ;
 *   * les ecritures passent par le meme pool, et leur nombre est borne par le
 *     nombre de sondes qui ont abouti dans le budget.
 *
 * L'echec d'ecriture n'est pas remonte comme une erreur de test : la
 * joignabilite d'une boutique ne doit pas dependre de la capacite de la
 * console a ecrire.
 */
export async function enregistrerProbes(sites: SiteATester[]): Promise<ResultatProbe[]> {
  if (sites.length === 0) return [];

  const depart = Date.now();
  const echeanceSondes = depart + Math.floor(BUDGET_LOT_MS * (1 - PART_ECRITURE));
  const echeanceLot = depart + BUDGET_LOT_MS;

  const controleurLot = new AbortController();
  const minuteurLot = setTimeout(() => controleurLot.abort(), echeanceSondes - Date.now());
  let mesures: Mesure[];
  try {
    mesures = await paralleleBorne(
      sites,
      CONCURRENCE_TACHES,
      (site) => mesurerSite(site, controleurLot.signal, echeanceSondes),
      Math.floor(Date.now() / BUDGET_LOT_MS),
    );
  } finally {
    clearTimeout(minuteurLot);
  }

  // Un seul ecrit par boutique, et un seul critere : la sonde a-t-elle abouti ?
  const aEcrire = mesures.flatMap((m) => (m.aEcrire ? [m.resultat] : []));

  if (aEcrire.length > 0) {
    const supabase = getAdminClient();
    let echecs = 0;
    await paralleleBorne(aEcrire, CONCURRENCE_TACHES, async (r) => {
      // Le budget prime, ici aussi : un resultat non enregistre sera re-sonde
      // au prochain affichage, donc rattrape, alors qu'une transaction en sus
      // fait perdre le tableau de bord.
      if (Date.now() >= echeanceLot) return;
      const { error } = await supabase
        .from("sites")
        .update({ probed_at: r.testeAt, reachable: r.etat === "joignable" ? true : r.etat === "injoignable" ? false : null })
        .eq("id", r.siteId);
      if (error) echecs += 1;
    });
    // Au journal, jamais remonte : la joignabilite affichee reste vraie, et le
    // journal seul permet de voir que la base n'a pas suivi.
    if (echecs > 0) console.error(`[mgs-sonde] ${echecs} resultat(s) de joignabilite non enregistre(s).`);
  }

  return mesures.map((m) => m.resultat);
}
