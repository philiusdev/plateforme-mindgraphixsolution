import {
  dechiffrerSecretTotp,
  verifierCodeTotp,
} from "./admin-totp.ts";

/**
 * Second facteur TOTP au moment de la connexion.
 *
 * ---------------------------------------------------------------------------
 * POLITIQUE DE VERROUILLAGE
 * ---------------------------------------------------------------------------
 * Le second facteur n'est exige QUE pour un compte dont la ligne
 * `admin_authenticators.verified` vaut `true`. Aucune politique d'environnement
 * ne change cette regle :
 *
 *   - `TOTP_ADMIN_POLICY` absente ou `optional` : meme regle ;
 *   - `TOTP_ADMIN_POLICY=required` : le second facteur reste exige seulement
 *     si l'administrateur a termine un enrolement. Un admin sans enrolement
 *     passe — c'est l'echappatoire documentee (voir docs/2FA-ADMIN.md) : poser
 *     la variable ne force jamais un facteur que le compte ne possede pas,
 *     sinon le proprietaire se fermerait la porte a lui-meme ;
 *   - la 2FA n'est exigee pour personne tant qu'aucun code n'a ete enregistre.
 *
 * La raison d'etre est la disponibilite : la table `admin_authenticators`
 * (migration 202611090001) est la seule preuve qu'une 2FA existe. Si elle est
 * absente (`42P01` / `PGRST205`), personne n'a pu s'enroler, donc personne ne
 * peut etre en attente d'une 2FA : le login passe et la sonde serveur le dit.
 * Toute autre erreur de lecture ferme la connexion (503), jamais l'ouvre.
 *
 * Ce module ne pose aucun cookie et n'ecrit aucun journal : il repond seulement
 * « ce code est-il valable pour ce compte ? ». Les routes decident de quoi
 * signer, refuser et journaliser.
 *
 * Imports relatifs volontaires : ce module est importe par les tests Node, qui
 * ne connaissent pas l'alias `@/`.
 */

/**
 * Client d'administration tel que les routes l'utilisent : la chaine
 * `from().select().eq().maybeSingle()`, rien d'autre. Un type structurel
 * suffit — et garde le module importable sans `next/server`.
 */
export type ClientAdminTotp = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): PromiseLike<{
          data: unknown;
          error: { code?: string | undefined } | null;
        }>;
      };
    };
  };
};

export type ResultatTotpConnexion =
  /** Aucune 2FA active : le login continue exactement comme avant. */
  | { statut: "non_requis" }
  /** 2FA active, aucun code soumis : la session n'est pas activee. */
  | { statut: "sans_code" }
  /** Code soumis, six chiffres invalides ou mauvais code. */
  | { statut: "code_invalide" }
  /** Code soumis, verifie contre le secret stocke (fenetre +/- 1 periode). */
  | { statut: "code_valide" }
  /**
   * Table absente (migration 202611090001 non appliquee) : personne n'a pu s'enroler. */
  | { statut: "schema_absent" }
  /** Lecture ou dechiffrement impossible : on ferme la porte. */
  | {
      statut: "indisponible";
      /**
       * Diagnostic interne : jamais renvoye au client, seulement pour que les
       * journaux serveur disent si la cle serveur est le probleme (`cle`),
       * la lecture de la base (`lecture`), ou autre chose (`autre`).
       */
      detail: "cle" | "lecture" | "autre";
    };

const CODES_SCHEMA_ABSENT = new Set(["42P01", "PGRST205"]);

/**
 * Lit l'etat du second facteur d'un administrateur et, si un code est soumis,
 * le verifie contre le secret chiffre en base.
 *
 * `codeSoumis` peut etre absent (premier appel) ou mal forme : ce sont deux
 * reponses distinctes, et aucune ne touche le secret.
 *
 * `indisponible` distingue en `detail` — pour les journaux serveur, jamais
 * pour le client — une cle serveur absente ou differente (`cle`, ligne
 * alteree incluse) d'une lecture de base en faute (`lecture`) ou d'un
 * retour illisible (`autre`).
 */
export async function verifierTotpConnexion(
  admin: ClientAdminTotp,
  email: string,
  codeSoumis?: string | null,
): Promise<ResultatTotpConnexion> {
  const adresse = email.trim().toLowerCase();
  if (!adresse) return { statut: "non_requis" };

  let reponse: { data: unknown; error: { code?: string | undefined } | null };
  try {
    reponse = await admin
      .from("admin_authenticators")
      .select("secret_ciphertext,secret_iv,secret_tag,verified")
      .eq("admin_email", adresse)
      .maybeSingle();
  } catch (erreur) {
    const code = typeof erreur === "object" && erreur !== null && "code" in erreur
      ? String((erreur as { code?: unknown }).code ?? "")
      : "";
    console.error("[mgs-admin-totp-connexion] Lecture du second facteur impossible.", code || "inconnue");
    return { statut: "indisponible", detail: "lecture" };
  }

  const { data, error } = reponse;
  if (error) {
    if (typeof error.code === "string" && CODES_SCHEMA_ABSENT.has(error.code)) {
      return { statut: "schema_absent" };
    }
    console.error("[mgs-admin-totp-connexion] Lecture du second facteur impossible.", error.code ?? "inconnue");
    return { statut: "indisponible", detail: "lecture" };
  }
  if (data !== null && (typeof data !== "object" || Array.isArray(data))) {
    console.error("[mgs-admin-totp-connexion] Retour de lecture illisible.");
    return { statut: "indisponible", detail: "autre" };
  }

  const ligne = data as {
    secret_ciphertext?: unknown;
    secret_iv?: unknown;
    secret_tag?: unknown;
    verified?: unknown;
  } | null;
  // Ligne absente ou enrolement jamais verifie : le compte n'a pas de 2FA.
  if (!ligne || ligne.verified !== true) return { statut: "non_requis" };

  const code = typeof codeSoumis === "string" ? codeSoumis.trim() : "";
  if (!code) return { statut: "sans_code" };
  if (!/^\d{6}$/.test(code)) return { statut: "code_invalide" };

  const secret = dechiffrerSecretTotp({
    secret_ciphertext: String(ligne.secret_ciphertext ?? ""),
    secret_iv: String(ligne.secret_iv ?? ""),
    secret_tag: String(ligne.secret_tag ?? ""),
  });
  if (!secret) {
    // Cle absente, modifiee, ou ligne alteree : jamais un « pass-through ».
    console.error("[mgs-admin-totp-connexion] Second facteur illisible (cle absente, differente ou ligne alteree).");
    return { statut: "indisponible", detail: "cle" };
  }
  return verifierCodeTotp(secret, code) ? { statut: "code_valide" } : { statut: "code_invalide" };
}
