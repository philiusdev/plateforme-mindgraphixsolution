/**
 * Causes et libelles d'une ligne de la liste des sites, sans React.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE
 * ---------------------------------------------------------------------------
 * La liste affichait « Etat non recu », « Sans visite », « Aucun appel recu »
 * et « Non renseignee » sans dire ce que le signal mesure ni quoi faire. Les
 * regles ci-dessous nomment seulement ce que les payloads existants disent
 * deja : la reponse de la route status relaye par la console, la presence
 * authentifiee par cle de site, et l'adresse publique du site.
 *
 * La route status de mgs, relue en lecture seule, rend aujourd'hui un 200
 * sans champ d'erreur (`source: "base"`, `synchronise: false`,
 * `deployment_status` en base) : elle n'interroge pas Vercel et ne porte
 * donc aucune cause fournisseur. `analyserCauseStatutSite` rend alors `null`
 * et l'appelant retombe sur le libelle honnete « Etat Vercel non synchronise »,
 * sans inventer de raison. Quand un refus explicite traverse le relais
 * (`{ error: string, code?: string }`, forme produite par
 * `lib/mgs-api/admin-proxy.ts` a partir de `{ error: { code, message } }` de
 * mgs), le code et le message sont memorises tels quels par site.
 */

/** Code explicite du jeton Vercel invalide, tel que mgs le produit (`ErreurFournisseur`). */
export const CODE_JETON_VERCEL_INVALIDE = "JETON_VERCEL_INVALIDE";

/** Titre au survol du badge d'expiration garde pour un domaine custom sans date. */
export const TITRE_EXPIRATION_DOMAINE_NON_RENSEIGNEE =
  "Date d’expiration non enregistrée — renseignez-la dans la fiche du site";

/** Une erreur explicite relue dans la reponse status : rien au-dela du payload. */
export type CauseStatutSite = { code: string | null; message: string | null };

function chaineNettoyee(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : null;
}

/**
 * Relit la cause dans la reponse de `GET /api/admin/sites/{id}/status`.
 *
 * Deux formes reelles, rien d'autre :
 * - le relais console en non-200 : `{ error: "message", code?: "CODE" }` ;
 * - l'enveloppe mgs avant relais : `{ error: { code, message } }`.
 *
 * Le 200 actuel de la route status (etat lu en base, sans erreur) et tout
 * corps illisible rendent `null` : aucune cause n'est inventee.
 */
export function analyserCauseStatutSite(corps: unknown): CauseStatutSite | null {
  if (!corps || typeof corps !== "object") return null;
  const source = corps as Record<string, unknown>;
  const erreur = source.error;
  if (typeof erreur === "string" && erreur.trim()) {
    return { code: chaineNettoyee(source.code), message: erreur.trim() };
  }
  if (erreur && typeof erreur === "object" && !Array.isArray(erreur)) {
    const objet = erreur as Record<string, unknown>;
    const code = chaineNettoyee(objet.code);
    const message = chaineNettoyee(objet.message);
    return code || message ? { code, message } : null;
  }
  return null;
}

/**
 * Vrai seulement pour la cause explicite du jeton Vercel invalide : le code
 * stable de mgs, ou son message (« Le jeton Vercel configure est invalide ou
 * expire… », diagnostic fournisseurs de la vue Systeme compris). Une cause
 * generique ne declenche jamais la navigation vers les fournisseurs.
 */
export function estCauseJetonVercelInvalide(cause: CauseStatutSite | null | undefined): boolean {
  if (!cause) return false;
  if (cause.code === CODE_JETON_VERCEL_INVALIDE) return true;
  const message = (cause.message ?? "").toLowerCase();
  return message.includes("jeton vercel") && message.includes("invalide");
}

/**
 * Ligne discrete de cause sous « Etat non recu ». Pour le jeton invalide, le
 * libelle court que mgs affiche deja dans son diagnostic fournisseurs ; le
 * message complet reste au survol. Pour toute autre cause explicite, le
 * message relu tel quel, sinon son code.
 */
export function libelleCauseStatutSite(cause: CauseStatutSite): string {
  if (estCauseJetonVercelInvalide(cause)) return "Clé d’accès Vercel invalide ou expirée";
  return cause.message ?? cause.code ?? "";
}

/** Une cause fournisseur relue pour l'affichage : courte, complete au survol, et son orientation. */
export type CauseFournisseurAffichee = {
  causeCourte: string;
  /** Le message complet quand il differe de la cause courte, sinon `null`. */
  titreComplet: string | null;
  jetonVercelInvalide: boolean;
};

/**
 * La cause unique affichee par `CauseFournisseur`, relue dans un payload deja
 * connu. Sans code ni message, `null` : le composant ne rend rien et aucune
 * raison n'est inventee — le libelle honnete de l'appelant reste seul.
 */
export function analyserCauseFournisseur(
  cause: CauseStatutSite | null | undefined,
): CauseFournisseurAffichee | null {
  if (!cause) return null;
  const courte = libelleCauseStatutSite(cause).trim();
  if (!courte) return null;
  const message = cause.message?.trim() ?? null;
  return {
    causeCourte: courte,
    titreComplet: message && message !== courte ? message : null,
    jetonVercelInvalide: estCauseJetonVercelInvalide(cause),
  };
}

/** Les mots de la cellule Activite : titre, sous-texte discret, prefixe de date. */
export type LibellesActiviteSite = {
  titre: string;
  sousTexte: string | null;
  prefixeDate: string | null;
};

/**
 * Nomme ce que `last_seen_at` mesure reellement : le dernier appel
 * authentifie par la cle du site (`noterPresenceSite`). Sans date, le titre
 * dit « Aucun appel authentifie » ; avec une date, elle est toujours
 * prefixee « Dernier appel authentifie — », que le site soit actif ou non :
 * la colonne se nomme par son signal dans tous les cas, jamais par un mot
 * que ce signal ne mesure pas.
 */
export function libellesActiviteSite(actif: boolean, lastSeenAt: string | null): LibellesActiviteSite {
  if (!lastSeenAt) {
    return {
      titre: "Aucun appel authentifié",
      sousTexte: "Seuls les appels authentifiés sont comptés ici",
      prefixeDate: null,
    };
  }
  if (!actif) {
    return { titre: "Sans activité", sousTexte: null, prefixeDate: "Dernier appel authentifié —" };
  }
  return { titre: "Activité récente", sousTexte: null, prefixeDate: "Dernier appel authentifié —" };
}

/** Vrai pour un sous-domaine `*.vercel.app` (adresse avec ou sans protocole). */
export function estSousDomaineVercelApp(url: string | null | undefined): boolean {
  if (!url?.trim()) return false;
  let hote: string;
  try {
    hote = new URL(url.trim()).hostname;
  } catch {
    hote = url.trim().split(/[/?#]/)[0]!.replace(/^https?:\/\//i, "").split(":")[0] ?? "";
  }
  const nom = hote.trim().toLowerCase();
  return nom === "vercel.app" || nom.endsWith(".vercel.app");
}

/**
 * Vrai quand le badge « Non renseignee » n'a rien a renouveler : pas de date
 * enregistree et adresse en sous-domaine Vercel. Des qu'une date existe, ou
 * pour un domaine custom, le badge garde son comportement habituel.
 */
export function doitMasquerBadgeExpirationDomaine(
  url: string | null | undefined,
  domainExpiresAt: string | null,
): boolean {
  return !domainExpiresAt && estSousDomaineVercelApp(url);
}
