import { getAdminClient } from "./supabase-admin";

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
 */

/** Duree au dela de laquelle une boutique appelante est consideree inactive. */
export const FENETRE_ACTIVITE_MS = 90 * 60 * 1000;

/** Duree pendant laquelle un resultat de test est reutilise sans retester. */
export const DUREE_VALIDITE_PROBE_MS = 5 * 60 * 1000;

/**
 * Delai maximal accorde a une boutique. Au-dela on la declare injoignable : ce
 * qui compte pour un client, c'est que la page charge vite, pas qu'elle
 * finisse par repondre un jour.
 */
const DELAI_PROBE_MS = 8000;

export type EtatSite = "joignable" | "injoignable" | "inconnu";

/**
 * Mots-prives et adresses de boucle. Une URL de boutique saisie dans la console
 * ne devrait jamais y conduire, mais si elle y conduit un jour, la console ne doit
 * pas se transformer en sonde du reseau interne : elle teste des sites clients,
 * pas des hotes voisins.
 */
const CIBLE_INTERDITE =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|::1|\[?::1\]?|172\.(1[6-9]|2\d|3[01])\.)/i;

export function urlEstTestable(brute: string | null | undefined): boolean {
  if (!brute) return false;
  let u: URL;
  try {
    u = new URL(brute);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  return !CIBLE_INTERDITE.test(u.hostname);
}

/**
 * Teste une adresse et renvoie l'etat, ou `inconnu` si le test n'a pas pu etre
 * conduit (URL absente ou non testable). `inconnu` n'est jamais traite comme une
 * panne : on ne sait pas, ce n'est pas la meme chose que savoir que c'est casse.
 */
export async function testerUrl(url: string | null | undefined): Promise<EtatSite> {
  if (!urlEstTestable(url)) return "inconnu";
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), DELAI_PROBE_MS);
  try {
    // HEAD d'abord : la page peut etre lourde, et la seule question posee est
    // « le serveur repond-il ? ». Un serveur qui refuse HEAD mais sert GET est
    // traite comme joignable : c'est bien le cas d'usage attendu ici.
    const rep = await fetch(url as string, {
      method: "HEAD",
      signal: controleur.signal,
      redirect: "follow",
      cache: "no-store",
      headers: { "user-agent": "MGS-Console/1.0 (test de joignabilite)" },
    });
    if (rep.status < 500) return "joignable";
    return "injoignable";
  } catch {
    // Reseau coupe, DNS en panne, certificat expire, delai depasse : dans tous
    // ces cas la boutique n'est pas joignable par le client non plus.
    return "injoignable";
  } finally {
    clearTimeout(minuteur);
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

export async function testerSite(site: SiteATester): Promise<ResultatProbe> {
  const testeAt = new Date().toISOString();
  // Un resultat recent suffit : retester a chaque affichage(transformerait la
  // console en charge continue sur les sites clients) et retarderait l'affichage
  // pour rien.
  if (site.probed_at && Date.now() - Date.parse(site.probed_at) < DUREE_VALIDITE_PROBE_MS) {
    return { siteId: site.id, etat: etatDepuisDrapeau(site.reachable), testeAt: site.probed_at };
  }
  if (!urlEstTestable(site.url)) return { siteId: site.id, etat: "inconnu", testeAt };
  return { siteId: site.id, etat: await testerUrl(site.url), testeAt };
}

function etatDepuisDrapeau(joignable: boolean | null): EtatSite {
  if (joignable === null) return "inconnu";
  return joignable ? "joignable" : "injoignable";
}

/**
 * Teste une liste de sites et enregistre les resultats.
 *
 * L'echec d'ecriture n'est pas remonte comme une erreur de test : la joignabilite
 * d'une boutique ne doit pas dependre de la capacite de la console a ecrire.
 */
export async function enregistrerProbes(sites: SiteATester[]): Promise<ResultatProbe[]> {
  const resultats: ResultatProbe[] = [];
  for (const site of sites) {
    resultats.push(await testerSite(site));
  }
  const supabase = getAdminClient();
  for (const r of resultats) {
    await supabase
      .from("sites")
      .update({ probed_at: r.testeAt, reachable: r.etat === "joignable" ? true : r.etat === "injoignable" ? false : null })
      .eq("id", r.siteId);
  }
  return resultats;
}
