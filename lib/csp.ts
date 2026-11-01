/**
 * Politique de securite du contenu (CSP) a nonce.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UN NONCE PAR REQUETE, ET PAS `unsafe-inline`
 * ---------------------------------------------------------------------------
 * `next.config.ts` ne peut pas produire de nonce : les en-tetes y sont fixes au
 * demarrage. Une CSP qui accepterait `'unsafe-inline'` pour les scripts
 * laisserait passer exactement l'injection qu'on veut arreter. Le nonce, lui,
 * change a chaque requete : un script injecte ne peut pas le deviner, alors que
 * les scripts de Next.js le recoivent du serveur.
 *
 * Le module est pur — aucune dependance a `next/server` — pour que la politique
 * se verifie dans les tests Node sans demarrer de serveur. `proxy.ts` l'appelle
 * et pose les deux en-tetes ; `app/layout.tsx` lit le nonce pour le script
 * inline du theme, que Next.js ne peut pas noncer a notre place.
 *
 * ---------------------------------------------------------------------------
 * CE QUE LA POLITIQUE AUTORISE, ET POURQUOI
 * ---------------------------------------------------------------------------
 * - `style-src 'unsafe-inline'` : les composants utilisent des attributs
 *   `style` (positions, largeurs, couleurs). Un nonce ne s'applique pas aux
 *   attributs, donc l'interdire casserait la mise en page sans rien proteger
 *   contre une injection de script. Le risque residuel est une injection de
 *   style, pas d'execution de code.
 * - `frame-ancestors 'self'` : meme choix que `X-Frame-Options: SAMEORIGIN`
 *   dans `next.config.ts`. Les deux disent la meme chose, et `DENY` casserait
 *   un eventuel apercu cadre.
 * - `connect-src 'self'` : le navigateur ne parle qu'a cette origine ; les
 *   clients Supabase sont cote serveur. En developpement seulement, `ws:` est
 *   ajoute pour le websocket de rechargement Next.js.
 * - `upgrade-insecure-requests` n'est pose qu'en production : en local, il
 *   reecrirait `http://localhost` en HTTPS et casserait le serveur de dev.
 */

/** En-tete de requete qui transporte le nonce jusqu'aux composants serveur. */
export const ENTETE_NONCE = "x-nonce";

/** En-tete de reponse qui porte la politique. */
export const ENTETE_CSP = "Content-Security-Policy";

/**
 * Nonce imprevisible, propre a une requete.
 *
 * 16 octets tires par le generateur cryptographique du systeme, ecrits en
 * hexadecimal : 128 bits, soit la meme entropie qu'un UUID v4 sans dependre de
 * `Buffer` ni de `btoa`. La grammaire CSP accepte les caracteres hexadecimaux.
 */
export function creerNonce(): string {
  const octets = new Uint8Array(16);
  crypto.getRandomValues(octets);
  return Array.from(octets, (octet) => octet.toString(16).padStart(2, "0")).join("");
}

/**
 * Politique complete pour un nonce donne.
 *
 * `developpement` est un parametre explicite pour que les tests verifient les
 * deux variantes sans manipuler `NODE_ENV` global.
 */
export function politiqueDeSecurite(
  nonce: string,
  developpement = process.env.NODE_ENV === "development",
): string {
  const scripts = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (developpement) scripts.push("'unsafe-eval'");

  const directives = [
    "default-src 'self'",
    `script-src ${scripts.join(" ")}`,
    // Les gestionnaires d'evenements en attribut (`onclick="..."`) ne sont
    // jamais ecrits par React, qui les attache en JavaScript. Les nommer ici
    // rend le refus explicite plutot que dependant d'un defaut de navigateur.
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${developpement ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ];

  if (!developpement) directives.push("upgrade-insecure-requests");

  return directives.join("; ");
}
