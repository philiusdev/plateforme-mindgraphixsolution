/**
 * Validateur d'hotes pour toute URL construite depuis une entree utilisateur
 * avant qu'elle ne serve a une requete sortante.
 *
 * Regles, dans l'ordre ou elles sont appliquees :
 *   1. longueur bornee (2048 caracteres) ;
 *   2. URL bien formee, protocole `https:` uniquement ;
 *   3. aucun identifiant dans l'URL (`user:pass@hote`) ;
 *   4. aucun hote local ou interne de la plateforme ;
 *   5. aucun hote litteral d'IP privee (ranges 10/8, 172.16/12, 192.168/16,
 *      127/8, 169.254/16, 0/8 et leurs equivalents IPv6, y compris les adresses
 *      IPv4 mappees `::ffff:a.b.c.d`) ;
 *   6. port restreint au port HTTPS standard (443) ou absent ;
 *   7. aucun caractere de controle ou espace (une URL avec espace n'est pas
 *      une URL, c'est une injection).
 *
 * Une URL qui passe ce validateur peut encore designer un hote qui se resout
 * en adresse privee : la verification DNS est donc proposee separement par
 * `resoudreHotePublic`, que le validateur appelant doit utiliser avant
 * d'ouvrir le socket. Cette separation existe parce que le validateur est
 * synchrone et testable hors reseau.
 *
 * Les redirections 3xx ne sont JAMAIS suivies aveuglement : tout appelant qui
 * choisit de suivre une redirection doit repasser la cible par ce meme
 * validateur (voir `validerRedirectionSecurisee`), sinon la redirection est
 * la porte derobee qui invalide toutes les regles ci-dessus.
 */

import { isIP } from "node:net";

import { adresseEstPublique, nomHoteEstLocal } from "./public-network.ts";

export const URL_SORTANTE_LONGUEUR_MAX = 2048;

export type UrlSortanteValidee = {
  url: URL;
  /** Hote tel que normalise par le parseur. */
  hote: string;
};

export type ResultatValidationUrl =
  | { ok: true; valeur: UrlSortanteValidee }
  | { ok: false; erreur: string };

const CARACTERES_INTERDITS = /[\u0000-\u0020\u007f]/;

/**
 * Vrai pour les litteraux IPv4 et IPv6 non publics, y compris les plages
 * de transition et les formes `::ffff:a.b.c.d`. S'appuie sur
 * `adresseEstPublique` (public-network) pour ne pas maintenir deux listes.
 */
export function hoteLitteralPublic(hote: string): boolean {
  const nu = hote.replace(/^\[|\]$/g, "");
  if (isIP(nu) === 0) return true; // nom de domaine : la resolution DNS juge
  return adresseEstPublique(nu);
}

/** Validation structurelle, sans reseau. */
export function validerUrlSortante(brute: unknown): ResultatValidationUrl {
  if (typeof brute !== "string") {
    return { ok: false, erreur: "L’URL doit être une chaîne de caractères." };
  }
  const valeur = brute.trim();
  if (!valeur) return { ok: false, erreur: "L’URL est vide." };
  if (valeur.length > URL_SORTANTE_LONGUEUR_MAX) {
    return { ok: false, erreur: "L’URL dépasse la longueur maximale autorisée." };
  }
  if (CARACTERES_INTERDITS.test(valeur)) {
    return { ok: false, erreur: "L’URL contient des caractères interdits." };
  }

  let url: URL;
  try {
    url = new URL(valeur);
  } catch {
    return { ok: false, erreur: "L’URL est invalide." };
  }

  if (url.protocol !== "https:") {
    return { ok: false, erreur: "L’URL doit utiliser HTTPS." };
  }
  if (url.username || url.password) {
    return { ok: false, erreur: "Les identifiants intégrés à l’URL ne sont pas autorisés." };
  }
  if (url.port && url.port !== "443") {
    return { ok: false, erreur: "Seul le port HTTPS standard est autorisé." };
  }

  const hote = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!hote) return { ok: false, erreur: "L’URL ne désigne aucun hôte." };
  if (nomHoteEstLocal(hote)) {
    return { ok: false, erreur: "L’hôte local ou interne n’est pas autorisé." };
  }
  const hoteNu = hote.replace(/^\[|\]$/g, "");
  if (isIP(hoteNu) !== 0 && !adresseEstPublique(hoteNu)) {
    return { ok: false, erreur: "L’URL pointe vers une adresse réseau privée ou réservée." };
  }
  // Forme IPv4 decimal/octal/hex (`2130706433`, `0x7f.0.0.1`) : `new URL` la
  // normalise en IPv4, les tests sur la forme originale trompent donc la cible
  // telle quelle. Le parseur a deja reduit `hoteNu` ; ce qui compte est ce
  // qu'il rend, pas ce que le demandeur a ecrit.
  return { ok: true, valeur: { url, hote } };
}

/**
 * Valide une cible de redirection 3xx. La cible est resolue par rapport a
 * l'URL d'origine et re-validee par les memes regles : une redirection ne
 * peut pas mener ailleurs que ce que la validation initiale autorisait.
 * Renvoie `null` quand la redirection est refusable, la cible sinon.
 */
export function validerRedirectionSecurisee(location: string | null, base: URL): URL | null {
  if (!location) return null;
  let cible: URL;
  try {
    cible = new URL(location, base);
  } catch {
    return null;
  }
  const resultat = validerUrlSortante(cible.toString());
  return resultat.ok ? resultat.valeur.url : null;
}
