import { createHmac, timingSafeEqual } from "node:crypto";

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
 * seulement « cette session a servi il y a moins de trente minutes ». La garde
 * verifie les deux, dans cet ordre : identite Supabase, puis registre, puis
 * fraicheur. Une panne de configuration (cle absente) refuse par ferme, mais
 * la garde ne s'appuie jamais sur ce module pour accorder un droit.
 *
 * La duree est volontairement courte : trente minutes d'inactivite sur une
 * console qui peut archiver un site ou renouveler ses identifiants. Elle est
 * glissante, pas absolue : une session utilisee en continu ne se ferme pas au
 * bout de trente minutes, elle se ferme apres trente minutes sans appel.
 */

export const NOM_COOKIE_ACTIVITE = "mgs-admin-activite";
export const DUREE_INACTIVITE_SECONDES = 30 * 60;

/** Tolerance d'horloge entre le serveur qui signe et celui qui verifie. */
const TOLERANCE_HORLOGE_MS = 60 * 1000;

function cleSignature(): string | null {
  return process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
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
 * Le cookie ne contient aucune donnee sensible : un horodatage, l'adresse
 * (deja connue du navigateur qui la saisit) et une signature.
 */
export function valeurActivite(email: string, maintenant = Date.now()): string | null {
  const cle = cleSignature();
  if (!cle) return null;

  const adresse = normaliser(email);
  if (!adresse) return null;

  const emailEncode = Buffer.from(adresse, "utf8").toString("base64url");
  const charge = `${maintenant}.${adresse}`;
  return `${maintenant}.${emailEncode}.${signer(charge, cle)}`;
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

  // Une valeur trop ancienne a expire ; une valeur trop en avance trahit une
  // horloge deformee ou une tentative de prolongation.
  const age = maintenant - instant;
  if (age > DUREE_INACTIVITE_SECONDES * 1000) return false;
  if (age < -TOLERANCE_HORLOGE_MS) return false;

  let adresse: string;
  try {
    adresse = Buffer.from(emailEncode, "base64url").toString("utf8");
  } catch {
    return false;
  }
  if (adresse !== normaliser(email)) return false;

  const attendu = signer(`${instant}.${adresse}`, cle);
  return signaturesEgales(signature, attendu);
}

/** Options communes du cookie, pour la route de connexion et la garde. */
export function optionsCookieActivite() {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: DUREE_INACTIVITE_SECONDES,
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
