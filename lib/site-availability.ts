import { request as requestHttp, Agent as AgentHttp } from "node:http";
import { request as requestHttps, Agent as AgentHttps } from "node:https";
import type { LookupFunction } from "node:net";
import type { LookupAddress } from "node:dns";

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
 * eleve. Toute sa conception decoule de la seule chose qu'un tableau de bord
 * ne peut pas se permettre : ne pas repondre. Un ecran qui expire n'affiche
 * rien du tout, alors qu'un ecran qui repond vite avec quelques centaines
 * d'etats reels et le reste en « inconnu » reste utile — et le cache memoire
 * de cinq minutes fait converger le reste a l'usage.
 *
 * Depuis la bascule vers mgs-vps, ce module n'ecrit plus rien en base : les
 * resultats vivent dans un cache memoire au niveau du module, bornes par
 * `DUREE_VALIDITE_PROBE_MS`. Le seul consommateur reel est la sonde
 * `/api/health` (les autres mentions du depot sont des commentaires) ; il
 * recoit la liste des sites actifs depuis mgs et les sonde ici directement
 * en HTTP. « inconnu » (budget epuise, URL non testable) n'est jamais
 * memorise comme une mesure : on ne fabrique pas une donnee qu'on n'a pas
 * mesuree, et on ne la persiste pas davantage.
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
 * Nombre de sondes menees de front.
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
 * Budget de temps du lot entier de sondes (HEAD puis GET de repli).
 *
 * Ce n'est pas une optimisation, c'est une condition d'existence : au-dela de
 * la limite d'execution d'une fonction serverless, la sonde ne repond plus du
 * tout, et une sonde muette pendant un incident est exactement le moment ou
 * elle sert. Au-dela du budget, les sites non testes sont rendus « inconnu » :
 * on ne fabrique pas une donnee qu'on n'a pas mesuree.
 */
const BUDGET_LOT_MS = 8_000;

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

export type SiteATester = { id: string; url: string | null };

/**
 * Resultat brut d'un test. Aucune fonction de ce module ne touche une base :
 * la liste des sites vient de mgs-vps, les sondes partent d'ici en HTTP
 * direct, et le resultat ne vit que dans le cache memoire du module.
 */
export type ResultatProbe = { siteId: string; etat: EtatSite; testeAt: string };

/**
 * Cache memoire des sondes, par URL.
 *
 * Remplace l'ancienne ecriture en base (`sites.probed_at` / `reachable`) :
 * un resultat de moins de `DUREE_VALIDITE_PROBE_MS` est reutilise tel quel,
 * sans retester, et rien n'est persiste. Un resultat rendu `inconnu` faute
 * de temps n'entre jamais dans le cache : ce n'est pas une mesure, et le
 * memoriser ferait passer un defaut de budget pour un etat du site.
 */
const cacheProbes = new Map<string, { etat: EtatSite; testeAtMs: number }>();

function lireCacheProbe(url: string): ResultatProbe["etat"] | null {
  const entree = cacheProbes.get(url);
  if (!entree) return null;
  if (Date.now() - entree.testeAtMs >= DUREE_VALIDITE_PROBE_MS) {
    cacheProbes.delete(url);
    return null;
  }
  return entree.etat;
}

/**
 * Le test d'un site, en tenant compte du budget du lot.
 *
 * Trois chemins :
 *
 *   cache     le resultat date de moins de `DUREE_VALIDITE_PROBE_MS` : on le
 *             reutilise tel quel.
 *   inconnu   URL non testable, ou budget epuise : on rend `inconnu`.
 *             `inconnu` n'est pas « injoignable » : c'est la difference entre
 *             « la boutique ne repond pas » et « je n'ai pas eu le temps de
 *             demander ».
 *   mesure    la sonde a ete conduite jusqu'a son terme : on rend son etat
 *             et on le memorise.
 */
async function mesurerSite(
  site: SiteATester,
  signalLot: AbortSignal | null,
  echeanceSondes: number,
): Promise<ResultatProbe> {
  const testeAt = new Date().toISOString();
  const url = site.url;
  if (!urlEstTestable(url)) return { siteId: site.id, etat: "inconnu", testeAt };
  // Un resultat recent suffit : retester a chaque sonde transformerait la
  // console en charge continue sur les sites clients et retarderait la
  // reponse pour rien.
  const enCache = lireCacheProbe(url as string);
  if (enCache) return { siteId: site.id, etat: enCache, testeAt };
  // Verifie avant de partir, pas seulement pendant : une file de milliers de
  // sites en attente doit se vider en rendant `inconnu`, pas en ouvrant dix
  // mille requetes que l'echeance va interrompre une par une.
  if (signalLot && (signalLot.aborted || Date.now() >= echeanceSondes)) {
    return { siteId: site.id, etat: "inconnu", testeAt };
  }
  const etat = await testerUrl(url, signalLot ?? undefined);
  // Coupee par le budget du lot, pas par le site : la boutique n'a pas repondu
  // « non », elle n'a pas eu la place de repondre. La declarer injoignable
  // pecherait une panne qui n'existe pas.
  if (signalLot?.aborted) return { siteId: site.id, etat: "inconnu", testeAt };
  cacheProbes.set(url as string, { etat, testeAtMs: Date.now() });
  return { siteId: site.id, etat, testeAt };
}

/**
 * Teste une liste de sites, en HTTP direct, sans rien ecrire.
 *
 * Les sondes tournent dans un pool de `CONCURRENCE_TACHES` workers, avec un
 * budget global : au-dela, les sites non testes rendent `inconnu`. Les
 * resultats aboutis sont memorises pour `DUREE_VALIDITE_PROBE_MS` ; c'est
 * le seul « enregistrement » qui subsiste depuis la bascule vers mgs-vps.
 */
export async function sonderSites(
  sites: readonly SiteATester[],
  budgetMs: number = BUDGET_LOT_MS,
): Promise<ResultatProbe[]> {
  if (sites.length === 0) return [];
  const echeance = Date.now() + budgetMs;
  const controleurLot = new AbortController();
  const minuteurLot = setTimeout(() => controleurLot.abort(), budgetMs);
  try {
    return await paralleleBorne(
      sites,
      CONCURRENCE_TACHES,
      (site) => mesurerSite(site, controleurLot.signal, echeance),
      Math.floor(Date.now() / BUDGET_LOT_MS),
    );
  } finally {
    clearTimeout(minuteurLot);
  }
}

/**
 * Teste un site seul, sans budget de lot : pour un site demande isolement.
 */
export async function testerSite(site: SiteATester): Promise<ResultatProbe> {
  return mesurerSite(site, null, Number.POSITIVE_INFINITY);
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
 * L'ancien `enregistrerProbes` ecrivait chaque resultat dans `sites`
 * (`probed_at`, `reachable`) via Supabase. Il est remplace par
 * `sonderSites` ci-dessus : meme pool, meme budget, mais aucun ecrit —
 * le cache memoire du module porte seul les resultats, pour la duree de
 * vie du processus. Son seul consommateur etait `/api/health`.
 */
