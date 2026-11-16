import { createHash, randomBytes } from "node:crypto";

/**
 * Codes de recuperation du second facteur TOTP des administrateurs.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE EXISTE
 * ---------------------------------------------------------------------------
 * Un administrateur peut perdre l'acces a son second facteur de deux facons :
 * la cle serveur change entre l'enrolement et la connexion (le dechiffrement
 * echoue), ou l'appareil disparait. Sans recours legitime, la seule sortie
 * serait une intervention manuelle en base — un acte invisible et definitif.
 * Ce module cree le recours : dix codes aleatoires a usage unique, generes a
 * l'enrolement, affichables une seule fois, verifies a la connexion comme
 * SUBSTITUT du second facteur uniquement. Le code personnel reste exige
 * comme avant : un code de recuperation ne franchit jamais le facteur
 * principal.
 *
 * ---------------------------------------------------------------------------
 * FORMAT ET STOCKAGE
 * ---------------------------------------------------------------------------
 *   - code : 8 octets aleatoires, hexadecimaux majuscules, affiches en
 *     groupes de quatre (`XXXX-XXXX-XXXX-XXXX`, 64 bits d'entropie) ;
 *   - stockage : SHA-256 hexadecimal du code normalise (64 caracteres),
 *     jamais le code lui-meme ; un lot se cree et se revoque en une
 *     transaction via `regenerer_codes_recuperation_admin()` (migration
 *     202611160010) ;
 *   - consommation : `update admin_recovery_codes set utilise_le = …
 *     where admin_email = … and code_hash = … and utilise_le is null`,
 *     exactement le schema des invitations a usage unique : deux clics
 *     simultanes ne consomment pas deux fois le meme code.
 *
 * Ce module ne parle jamais a la base hors de ces lectures et ecritures, et
 * aucun code en clair n'y est journalise. Imports relatifs volontaires :
 * ce module est importe par les tests Node, qui ne connaissent pas l'alias
 * `@/`.
 */

export const NOMBRE_CODES_RECUPERATION = 10;

type ErreurSupabase = { code?: string | undefined } | null;
type ReponseRequete = { data: unknown; error: ErreurSupabase };

/**
 * Client d'administration tel que les routes l'utilisent : la chaine
 * `from().select()...eq()`, `from().update().eq().eq().is().select()`,
 * `from().delete().eq()` et `rpc()`. Un type structurel suffit — et garde
 * le module importable sans `next/server`.
 */
export type ClientAdminRecuperation = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): PromiseLike<ReponseRequete>;
    };
    update(values: { utilise_le: string }): {
      eq(column: string, value: string): {
        eq(column2: string, value2: string): {
          is(column3: string, value3: null): {
            select(columns4: string): PromiseLike<ReponseRequete>;
          };
        };
      };
    };
    delete(): {
      eq(column: string, value: string): PromiseLike<ReponseRequete>;
    };
  };
  rpc(
    nom: string,
    args: { p_email: string; p_empreintes: string[] },
  ): PromiseLike<ReponseRequete>;
};

const FORMAT_CODE = /^[0-9A-F]{16}$/;
const CODES_SCHEMA_ABSENT = new Set(["42P01", "PGRST205", "PGRST202"]);

/** Normalise un code saisi : espaces et tirets toleres, casse ignoree. */
export function normaliserCodeRecuperation(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const propre = code.toUpperCase().replace(/[-\s]/g, "");
  if (!FORMAT_CODE.test(propre)) return null;
  return propre;
}

/** Affiche le code en groupes de quatre : `XXXX-XXXX-XXXX-XXXX`. */
export function formaterCodeRecuperation(hex: string): string {
  return (hex.match(/.{1,4}/g) ?? []).join("-");
}

/** SHA-256 hexadecimal du code normalise ; jamais du code formate. */
export function empreinteCodeRecuperation(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

/**
 * Dix codes de recuperation lisibles, en groupes de quatre.
 *
 * L'entropie vient de `randomBytes(8)` par code : 64 bits par code, dix
 * codes, chacun a usage unique. Les codes sont des secrets : l'appelant ne
 * doit les renvoyer au navigateur qu'une seule fois, jamais les journaliser.
 */
export function genererCodesRecuperation(): string[] {
  return Array.from({ length: NOMBRE_CODES_RECUPERATION }, () =>
    formaterCodeRecuperation(randomBytes(8).toString("hex").toUpperCase()),
  );
}

export type ResultatRecuperation = "valide" | "invalide" | "indisponible";

/**
 * Enregistre un lot de dix empreintes : l'ancien lot est revoque dans la
 * meme transaction (`regenerer_codes_recuperation_admin`, migration
 * 202611160010). `indisponible` si la migration n'est pas appliquee ou si la
 * base refuse a l'ecriture.
 */
export async function enregistrerCodesRecuperation(
  admin: ClientAdminRecuperation,
  email: string,
  empreintes: string[],
): Promise<"ok" | "indisponible"> {
  const adresse = email.trim().toLowerCase();
  if (!adresse || empreintes.length !== NOMBRE_CODES_RECUPERATION) return "indisponible";
  try {
    const { error } = await admin.rpc("regenerer_codes_recuperation_admin", {
      p_email: adresse,
      p_empreintes: empreintes,
    });
    if (error) {
      console.error("[mgs-admin-recovery] Rotation des codes de recuperation impossible.", error.code ?? "inconnue");
      return "indisponible";
    }
    return "ok";
  } catch {
    console.error("[mgs-admin-recovery] Rotation des codes de recuperation impossible.");
    return "indisponible";
  }
}

/** Empreintes normalisees des codes en clair, pour stockage ou rotation. */
export function empreintesCodesRecuperation(codes: string[]): string[] {
  return codes.map((code) => {
    const normalise = normaliserCodeRecuperation(code);
    return normalise ? empreinteCodeRecuperation(normalise) : "";
  });
}

/**
 * Verifie un code de recuperation SANS le consommer.
 *
 * Reserve au parcours informatif de `/api/admin/session`, qui ne pose jamais
 * le cookie d'activite : la porte d'activation reste
 * `/api/admin/security-phrase/verify-login`, seule a consommer le code.
 */
export async function previsualiserCodeRecuperation(
  admin: ClientAdminRecuperation,
  email: string,
  code: string,
): Promise<ResultatRecuperation> {
  const adresse = email.trim().toLowerCase();
  const normalise = normaliserCodeRecuperation(code);
  if (!adresse || !normalise) return "invalide";
  try {
    const { data, error } = await admin
      .from("admin_recovery_codes")
      .select("code_hash,utilise_le")
      .eq("admin_email", adresse);
    if (error) {
      if (typeof error.code === "string" && CODES_SCHEMA_ABSENT.has(error.code)) return "indisponible";
      console.error("[mgs-admin-recovery] Lecture des codes de recuperation impossible.", error.code ?? "inconnue");
      return "indisponible";
    }
    const empreinte = empreinteCodeRecuperation(normalise);
    const lignes = Array.isArray(data) ? data : [];
    return lignes.some((ligne) => {
      const entree = ligne as { code_hash?: unknown; utilise_le?: unknown } | null;
      const valeur = entree?.code_hash;
      return typeof valeur === "string" && valeur === empreinte && !entree?.utilise_le;
    }) ? "valide" : "invalide";
  } catch {
    console.error("[mgs-admin-recovery] Lecture des codes de recuperation impossible.");
    return "indisponible";
  }
}

/**
 * Verifie un code de recuperation et le consomme en une seule ecriture
 * atomique. `invalide` couvre le code faux, mal forme ou deja utilise ;
 * `indisponible` couvre la lecture/ecriture impossible (jamais un passe-droit).
 */
export async function verifierEtConsommerCodeRecuperation(
  admin: ClientAdminRecuperation,
  email: string,
  code: string,
): Promise<ResultatRecuperation> {
  const adresse = email.trim().toLowerCase();
  const normalise = normaliserCodeRecuperation(code);
  if (!adresse || !normalise) return "invalide";
  const empreinte = empreinteCodeRecuperation(normalise);
  try {
    const { data, error } = await admin
      .from("admin_recovery_codes")
      .update({ utilise_le: new Date().toISOString() })
      .eq("admin_email", adresse)
      .eq("code_hash", empreinte)
      .is("utilise_le", null)
      .select("admin_email");
    if (error) {
      if (typeof error.code === "string" && CODES_SCHEMA_ABSENT.has(error.code)) return "indisponible";
      console.error("[mgs-admin-recovery] Consommation du code de recuperation impossible.", error.code ?? "inconnue");
      return "indisponible";
    }
    const lignes = Array.isArray(data) ? data : data ? [data] : [];
    return lignes.length > 0 ? "valide" : "invalide";
  } catch {
    console.error("[mgs-admin-recovery] Consommation du code de recuperation impossible.");
    return "indisponible";
  }
}

/** Synthese pour l'ecran de securite : jamais les codes eux-memes. */
export type SyntheseRecuperation = {
  generes_le: string | null;
  restants: number;
  total: number;
};

/**
 * Compte les codes restants d'un compte. `indisponible` si la table n'est
 * pas livree (migration 202611160010) ou illisible.
 */
export async function lireSyntheseRecuperation(
  admin: ClientAdminRecuperation,
  email: string,
): Promise<SyntheseRecuperation | "indisponible"> {
  const adresse = email.trim().toLowerCase();
  if (!adresse) return { generes_le: null, restants: 0, total: 0 };
  try {
    const { data, error } = await admin
      .from("admin_recovery_codes")
      .select("cree_le,utilise_le")
      .eq("admin_email", adresse);
    if (error) {
      if (typeof error.code === "string" && CODES_SCHEMA_ABSENT.has(error.code)) return "indisponible";
      console.error("[mgs-admin-recovery] Lecture des codes de recuperation impossible.", error.code ?? "inconnue");
      return "indisponible";
    }
    const lignes = (Array.isArray(data) ? data : []) as { cree_le?: unknown; utilise_le?: unknown }[];
    if (lignes.length === 0) return { generes_le: null, restants: 0, total: 0 };
    const restants = lignes.filter((ligne) => !ligne.utilise_le).length;
    const generes_le = lignes.reduce<string | null>((maximum, ligne) => {
      const valeur = typeof ligne.cree_le === "string" ? ligne.cree_le : null;
      if (!valeur) return maximum;
      return !maximum || valeur > maximum ? valeur : maximum;
    }, null);
    return { generes_le, restants, total: lignes.length };
  } catch {
    console.error("[mgs-admin-recovery] Lecture des codes de recuperation impossible.");
    return "indisponible";
  }
}


