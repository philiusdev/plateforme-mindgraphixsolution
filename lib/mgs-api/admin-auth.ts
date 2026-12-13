import { appelMgs } from "./server.ts";
import { roleDepuisRegistre } from "../roles-administration.ts";
import type { NiveauAdministration } from "../niveaux-administration.ts";

/**
 * Verification d'une session de console aupres de `mgs-vps`.
 *
 * L'API est la seule autorite : elle verifie la signature Better Auth, la
 * marque TOTP de la session et le role du registre. La console ne duplique ni
 * la liste des administrateurs ni la politique de second facteur.
 */
export type ResultatSessionAdministrateur =
  | { readonly ok: true; readonly email: string; readonly role: NiveauAdministration }
  | {
      readonly ok: false;
      readonly status: 401 | 403 | 503;
      readonly code: string;
      readonly message: string;
    };

type CorpsSession = {
  ok?: unknown;
  administrateur?: { email?: unknown; role?: unknown } | null;
  requires_totp?: unknown;
  requires_enrollment?: unknown;
};

export async function verifierSessionAdministrateur(
  entetes: Headers,
): Promise<ResultatSessionAdministrateur> {
  let reponse: Response;
  try {
    reponse = await appelMgs("/v1/admin/session", {
      method: "POST",
      headers: entetes,
    });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "API_INDISPONIBLE",
      message: "L’accès administrateur est temporairement indisponible.",
    };
  }

  const corps = (await reponse.json().catch(() => null)) as
    | (CorpsSession & { error?: unknown; code?: unknown; message?: unknown })
    | null;

  // `mgs-vps` renvoie `administrateur` avec ces drapeaux quand un challenge ou
  // un enrolement est encore requis : ce test precede donc la branche `ok:true`,
  // sinon une session non prouvee serait traitee comme une session administrateur.
  if (corps?.requires_totp === true || corps?.requires_enrollment === true) {
    return {
      ok: false,
      status: 403,
      code: "DOUBLE_AUTHENTIFICATION_REQUISE",
      message:
        corps.requires_enrollment === true
          ? "Un second facteur (TOTP) doit etre active avant d’acceder a l’administration."
          : "Un second facteur (TOTP) doit etre valide pour cette session.",
    };
  }

  if (reponse.ok && corps?.ok === true && corps.administrateur) {
    const email = typeof corps.administrateur.email === "string"
      ? corps.administrateur.email.trim().toLowerCase()
      : "";
    const role = roleDepuisRegistre(corps.administrateur.role);
    if (email && role) return { ok: true, email, role };
    return {
      ok: false,
      status: 403,
      code: "ADMIN_INCONNU",
      message: "Ce compte n’est pas administrateur de la plateforme.",
    };
  }

  // Meme repli que le relais : les freres top-level `code`/`message`
  // remplacent l'enveloppe imbriquee quand `error` est une chaine.
  const erreurObjet =
    corps?.error && typeof corps.error === "object"
      ? (corps.error as { code?: unknown; message?: unknown })
      : null;
  const code =
    typeof erreurObjet?.code === "string"
      ? erreurObjet.code
      : typeof corps?.code === "string"
        ? corps.code
        : "SESSION_REFUSEE";
  const message =
    typeof erreurObjet?.message === "string"
      ? erreurObjet.message
      : typeof corps?.message === "string" && corps.message.trim()
        ? corps.message
        : typeof corps?.error === "string" && corps.error.trim()
          ? corps.error
          : "Connexion requise.";

  if (reponse.status === 401) return { ok: false, status: 401, code, message };
  if (reponse.status === 403) return { ok: false, status: 403, code, message };
  return { ok: false, status: 503, code, message };
}
