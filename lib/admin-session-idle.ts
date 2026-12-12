import { createHmac, timingSafeEqual } from "node:crypto";

import {
  DUREE_INACTIVITE_MINUTES,
  DUREE_SESSION_MAX_MINUTES,
} from "./duree-inactivite.ts";

/**
 * Expiration d'inactivite de la session d'administration.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI UN COOKIE SIGNE, ET PAS UN MINUTEUR D'INTERFACE
 * ---------------------------------------------------------------------------
 * Une session Supabase reste valide tant que son jeton de rafraichissement
 * vit. Un poste laisse ouvert, ou une session volee, garde donc l'acces a toute
 * la plateforme. Un minuteur cote navigateur ne protegerait de rien : il
 * suffirait de recharger la page pour repartir. La preuve d'activite doit etre
 * cote serveur, et elle ne peut pas etre un simple horodatage : un attaquant
 * qui detient les cookies la reecrirait. Le cookie porte donc un horodatage
 * signe par HMAC, avec la cle de service comme secret, et l'adresse connectee
 * dans la charge — un cookie d'une autre adresse ne vaut rien.
 *
 * Le cookie est rafraichi par la garde (`requirePlatformAdmin`) a chaque appel
 * autorise, et pose par `/api/admin/session` apres une verification reussie.
 * Un ecran peut rester ouvert : ce sont les appels qui comptent, pas le temps
 * d'affichage.
 *
 * ---------------------------------------------------------------------------
 * CE N'EST PAS UNE SECONDE AUTHENTIFICATION
 * ---------------------------------------------------------------------------
 * Ce module ne dit jamais « cette personne est administrateur » : il repond
 * seulement « cette session a servi il y a moins de douze heures ». La garde
 * verifie les deux, dans cet ordre : identite Supabase, puis registre, puis
 * fraicheur. Une panne de configuration (cle absente) refuse par ferme, mais
 * la garde ne s'appuie jamais sur ce module pour accorder un droit.
 *
 * La duree est volontairement mesuree : douze heures d'inactivite sur une
 * console qui peut archiver un site ou renouveler ses identifiants. Elle est
 * glissante, pas absolue : une session utilisee en continu ne se ferme pas au
 * bout de douze heures d'activite, elle se ferme apres douze heures sans
 * appel — toujours plafonnee a douze heures depuis son debut (les deux
 * bornes convergent, voir `lib/duree-inactivite.ts`).
 */

export const NOM_COOKIE_ACTIVITE = "mgs-admin-activite";
export const DUREE_INACTIVITE_SECONDES = DUREE_INACTIVITE_MINUTES * 60;
export const DUREE_SESSION_MAX_SECONDES = DUREE_SESSION_MAX_MINUTES * 60;

/** Tolerance d'horloge entre le serveur qui signe et celui qui verifie. */
const TOLERANCE_HORLOGE_MS = 60 * 1000;

function cleSignature(): string | null {
  // Secret dedie a la preuve d'activite. Le repli sur la cle de service
  // Supabase garde les sessions deja ouvertes valides pendant la bascule ;
  // il disparaitra avec le dernier appel Supabase de la console.
  return (
    process.env.MGS_ACTIVITE_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    null
  );
}

function signer(valeur: string, cle: string): string {
  return createHmac("sha256", cle).update(valeur).digest("hex");
}

function signaturesEgales(a: string, b: string): boolean {
  const tamponA = Buffer.from(a, "utf8");
  const tamponB = Buffer.from(b, "utf8");
  // `timingSafeEqual` exige des longueurs egales ; une longueur differente est
  // deja un refus, pas une fuite d'information.
  if (tamponA.length !== tamponB.length) return false;
  return timingSafeEqual(tamponA, tamponB);
}

function normaliser(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Valeur a poser apres une connexion reussie, ou `null` si la cle manque.
 * Le cookie ne contient aucune donnee sensible : un horodatage de derniere
 * activite, la date de debut de session pour limiter sa duree absolue, et une
 * signature sur les deux valeurs.
 */
export function valeurActivite(email: string, maintenant = Date.now(), sessionDebut = maintenant): string | null {
  const cle = cleSignature();
  if (!cle) return null;

  const adresse = normaliser(email);
  if (!adresse) return null;

  const sessionDebutValide = Number.isSafeInteger(sessionDebut) ? sessionDebut : maintenant;
  const emailEncode = Buffer.from(`${adresse}|${sessionDebutValide}`, "utf8").toString("base64url");
  const charge = `${sessionDebutValide}.${maintenant}.${adresse}`;
  return `${maintenant}.${emailEncode}.${signer(charge, cle)}`;
}

export function sessionDebutDepuisValeur(valeur: string | null | undefined): number | null {
  if (!valeur) return null;

  const morceaux = valeur.split(".");
  if (morceaux.length !== 3) return null;

  const [, emailEncode] = morceaux;
  try {
    const payload = Buffer.from(emailEncode, "base64url").toString("utf8");
    const separateur = payload.lastIndexOf("|");
    if (separateur <= 0) return null;
    const sessionDebut = Number(payload.slice(separateur + 1));
    return Number.isSafeInteger(sessionDebut) && sessionDebut > 0 ? sessionDebut : null;
  } catch {
    return null;
  }
}

/**
 * `true` seulement si la valeur est signee, intacte, recente, et liee a cette
 * adresse. Toute anomalie ferme : valeur absente, morceaux manquants,
 * horodatage dans le futur au-dela de la tolerance, signature differente.
 */
export function activiteRecente(
  valeur: string | null | undefined,
  email: string,
  maintenant = Date.now(),
): boolean {
  const cle = cleSignature();
  if (!cle || !valeur) return false;

  const morceaux = valeur.split(".");
  if (morceaux.length !== 3) return false;

  const [horodatage, emailEncode, signature] = morceaux;
  const instant = Number(horodatage);
  if (!Number.isSafeInteger(instant) || instant <= 0) return false;

  let payload: string;
  try {
    payload = Buffer.from(emailEncode, "base64url").toString("utf8");
  } catch {
    return false;
  }

  const separateur = payload.lastIndexOf("|");
  if (separateur <= 0) return false;

  const adresse = payload.slice(0, separateur);
  const sessionDebut = Number(payload.slice(separateur + 1));
  if (adresse !== normaliser(email)) return false;
  if (!Number.isSafeInteger(sessionDebut) || sessionDebut <= 0) return false;

  // Une valeur trop ancienne a expire ; une valeur trop en avance trahit une
  // horloge deformee ou une tentative de prolongation. La session est refusee
  // si elle depasse la duree absolue autorisee de 12h ou si l'activite est
  // en retard de plus de douze heures.
  const ageActivite = maintenant - instant;
  if (ageActivite > DUREE_INACTIVITE_SECONDES * 1000) return false;
  if (ageActivite < -TOLERANCE_HORLOGE_MS) return false;

  const ageSession = maintenant - sessionDebut;
  if (ageSession > DUREE_SESSION_MAX_SECONDES * 1000) return false;
  if (ageSession < -TOLERANCE_HORLOGE_MS) return false;

  const attendu = signer(`${sessionDebut}.${instant}.${adresse}`, cle);
  return signaturesEgales(signature, attendu);
}

/** Options communes du cookie, pour la route de connexion et la garde. */
export function optionsCookieActivite() {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: DUREE_SESSION_MAX_SECONDES,
  };
}

/**
 * Lit un cookie dans l'en-tete brut d'une requete.
 *
 * Volontairement sans `next/headers` : ce module reste importable par les tests
 * Node et par la garde, qui recoit deja un `Request`.
 */
export function valeurCookie(request: Request, nom: string): string | null {
  const entete = request.headers.get("cookie");
  if (!entete) return null;

  for (const morceau of entete.split(";")) {
    const index = morceau.indexOf("=");
    if (index === -1) continue;
    if (morceau.slice(0, index).trim() !== nom) continue;
    try {
      return decodeURIComponent(morceau.slice(index + 1).trim());
    } catch {
      // Cookie mal encode : traite comme absent, donc comme une session a
      // reauthentifier. Ne jamais laisser une erreur de decodage remonter.
      return null;
    }
  }
  return null;
}
