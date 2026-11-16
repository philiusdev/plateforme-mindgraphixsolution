import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import {
  ISSUER_TOTP,
  chiffrementTotpDisponible,
  chiffrerSecretTotp,
  construireUrlOtpauth,
  genererSecretTotp,
  normaliserSecretTotp,
  verifierCodeTotp,
} from "@/lib/admin-totp";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { verifierLimiteAdmin, PROFIL_STRICT } from "@/lib/rate-limit-admin-http";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Double authentification TOTP (Google Authenticator / Authy) des
 * administrateurs de la plateforme.
 *
 * ---------------------------------------------------------------------------
 * TOTP FACULTATIF, PRÊT À ACTIVER
 * ---------------------------------------------------------------------------
 * La connexion n'exige rien tant que la variable serveur `TOTP_ADMIN_POLICY`
 * vaut `required` (voir docs/2FA-ADMIN.md). Ce module livre la phase
 * d'enrôlement complète ; le raccordement au login est un chantier séparé.
 *
 * ---------------------------------------------------------------------------
 * SELF-SERVICE, ET UNE SEULE EXCEPTION
 * ---------------------------------------------------------------------------
 * Chaque administrateur enrôle SON propre TOTP : enroll et verify n'agissent
 * que sur l'adresse de la session. La désactivation, elle, ne peut pas être
 * un simple « se déconnecter de son second facteur » : celui qui tient la
 * session pourrait éteindre la protection pour mieux revenir. D'où :
 *
 *   - le propriétaire peut désactiver la 2FA de n'importe qui (y compris la
 *     sienne) ;
 *   - un administrateur non propriétaire peut désactiver la 2FA d'un AUTRE
 *     administrateur non propriétaire — jamais la sienne, jamais celle du
 *     propriétaire ;
 *   - un administrateur qui a perdu son authentificateur demande donc à un
 *     autre administrateur, ou au propriétaire.
 *
 * `dashboard.view` (détenue par tous les rôles) cote la porte d'entrée : il
 * n'existe pas de permission « gérer SA 2FA » dans le catalogue, et exiger
 * `platform_admins.manage` rendrait la self-service impossible.
 *
 * ---------------------------------------------------------------------------
 * LE SECRET
 * ---------------------------------------------------------------------------
 * Le secret n'est renvoyé qu'UNE fois, en réponse à `enroll`, pour affichage
 * du lien et de la clé manuelle. Il n'est jamais persisté avant la vérification
 * réussie ; il est alors stocké chiffré (AES-256-GCM, clé `MGS_COMPTES_FOURNISSEURS_CLE`)
 * dans `admin_authenticators`, en colonnes hexadécimales exigées par la
 * migration 202611090001. Aucune réponse ne le renvoie ensuite, et il n'est
 * relu que pour vérifier un code.
 *
 * Sans `MGS_COMPTES_FOURNISSEURS_CLE` valide côté serveur, l'activation est
 * refusée avec un message explicite — jamais un faux succès.
 *
 * Chaque action est journalisée dans `admin_audit_log` (acteur = email de
 * session). Le secret et les codes n'y figurent jamais.
 */

const ENTETES = { "Cache-Control": "no-store, private" };
const TAILLE_CORPS_MAX = 8 * 1024;

const MESSAGE_CLE_ABSENTE =
  "MGS_COMPTES_FOURNISSEURS_CLE n’est pas configurée côté serveur : la double authentification ne peut pas être enregistrée.";

const enrollSchema = z.object({ mode: z.literal("enroll") }).strict();

const verifySchema = z.object({
  mode: z.literal("verify"),
  secret: z.string().trim().min(1).max(256),
  code: z.string().trim().regex(/^\d{6}$/),
  // Confirmation explicite exigée : pour le propriétaire comme pour tout
  // administrateur, activer la 2FA est un acte volontaire et testé.
  confirmation: z.literal(true),
}).strict();

const disableSchema = z.object({
  mode: z.literal("disable"),
  // Adresse à désactiver ; absente = l'appelant lui-même (soumis aux règles).
  target: z.string().trim().toLowerCase().email().max(320).optional(),
  confirmation: z.literal(true),
}).strict();

const corpsSchema = z.discriminatedUnion("mode", [enrollSchema, verifySchema, disableSchema]);

function reponse(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status, headers: ENTETES });
}

function politiqueTotp(): "required" | "optional" {
  return process.env.TOTP_ADMIN_POLICY === "required" ? "required" : "optional";
}

/** Ligne d'authentificateur lue côté serveur (jamais renvoyée). */
type LigneAuthenticateur = {
  admin_email: string;
  secret_ciphertext: string;
  secret_iv: string;
  secret_tag: string;
  verified: boolean;
  updated_at: string;
};

async function lireAuthenticateur(
  admin: ReturnType<typeof getAdminClient>,
  email: string,
): Promise<{ ligne: LigneAuthenticateur | null; erreur: { code?: string } | null }> {
  const { data, error } = await admin
    .from("admin_authenticators")
    .select("admin_email,secret_ciphertext,secret_iv,secret_tag,verified,updated_at")
    .eq("admin_email", email)
    .maybeSingle();
  return { ligne: (data as LigneAuthenticateur | null) ?? null, erreur: error };
}

function reponseSchemaAbsent(error: { code?: string } | null) {
  if (error?.code === "42P01" || error?.code === "PGRST205") {
    return reponse(
      "La migration 202611090001 des authentificateurs administrateur n’est pas encore appliquée sur ce déploiement.",
      503,
      "SCHEMA_TOTP_INCOMPLET",
    );
  }
  return reponse("Les authentificateurs sont momentanément indisponibles.", 503, "TOTP_INDISPONIBLE");
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const disponible = chiffrementTotpDisponible();
  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponse("La double authentification n’est pas configurée sur ce déploiement.", 503, "TOTP_NON_CONFIGURE");
  }

  const { ligne, erreur } = await lireAuthenticateur(admin, authorization.email);
  if (erreur) {
    console.error("[mgs-admin-totp] Lecture des authentificateurs impossible.", erreur.code);
    return reponseSchemaAbsent(erreur);
  }

  return NextResponse.json({
    disponible,
    politique: politiqueTotp(),
    moi: {
      enrole: Boolean(ligne),
      verifie: Boolean(ligne?.verified),
      depuis: ligne?.updated_at ?? null,
    },
    est_proprietaire: authorization.role === "owner",
    peut_gerer_autres: authorization.role === "owner" || authorization.role === "administrator",
  }, { headers: ENTETES });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  let brut: string;
  try {
    brut = await request.text();
  } catch {
    return reponse("La requête est illisible.", 400);
  }
  if (brut.length > TAILLE_CORPS_MAX) {
    return reponse("La requête dépasse la taille maximale autorisée.", 413);
  }
  let json: unknown;
  try {
    json = brut ? JSON.parse(brut) : null;
  } catch {
    return reponse("Le corps JSON est invalide.", 400);
  }
  const parsed = corpsSchema.safeParse(json);
  if (!parsed.success) {
    return reponse("Requête invalide.", 400);
  }
  const corps = parsed.data;

  // La verification d'un code TOTP a six chiffres est le seul point ou ce
  // fichier compare un secret court : elle porte une limite stricte, distincte
  // du debit modere de la console, avec blocage progressif par compte et par IP.
  if (corps.mode === "verify") {
    const limite = verifierLimiteAdmin(PROFIL_STRICT, "admin-totp-verification", request, authorization.email);
    if (limite) return limite;
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponse("La double authentification n’est pas configurée sur ce déploiement.", 503, "TOTP_NON_CONFIGURE");
  }

  // ------------------------------------------------------------- ENROLL
  if (corps.mode === "enroll") {
    if (!chiffrementTotpDisponible()) {
      return reponse(MESSAGE_CLE_ABSENTE, 503, "TOTP_NON_CONFIGURE");
    }
    const { ligne, erreur } = await lireAuthenticateur(admin, authorization.email);
    if (erreur) {
      console.error("[mgs-admin-totp] Lecture des authentificateurs impossible.", erreur.code);
      return reponseSchemaAbsent(erreur);
    }
    if (ligne?.verified) {
      // Ne jamais ré-enrôler en douce : un secret de remplacement écraserait
      // le second facteur actif de la session volée.
      return reponse(
        "La double authentification est déjà activée pour ce compte. Un autre administrateur ou le propriétaire doit la désactiver avant un nouvel enrôlement.",
        409,
        "TOTP_DEJA_ACTIVE",
      );
    }

    const secret = genererSecretTotp();
    const url = construireUrlOtpauth({ secret, email: authorization.email, issuer: ISSUER_TOTP });
    await journaliserAction(admin, authorization.email, {
      action: "totp_enrolement_genere",
      cible: "admin_authenticators",
      cible_id: authorization.email,
      avant: ligne ? { verified: false } : null,
      apres: { enrole: true, verifie: false },
      detail: { issuer: ISSUER_TOTP, algorithme: "SHA1", chiffres: 6, periode: 30 },
    });
    // Le secret part UNE fois au navigateur, pour l'affichage du lien et de la
    // clé manuelle. Il n'est persisté qu'après une vérification réussie.
    return NextResponse.json({
      enrolement: {
        secret,
        url,
        issuer: ISSUER_TOTP,
        algorithme: "SHA1",
        chiffres: 6,
        periode: 30,
      },
    }, { status: 201, headers: ENTETES });
  }

  // ------------------------------------------------------------- VERIFY
  if (corps.mode === "verify") {
    if (!chiffrementTotpDisponible()) {
      return reponse(MESSAGE_CLE_ABSENTE, 503, "TOTP_NON_CONFIGURE");
    }
    const secret = normaliserSecretTotp(corps.secret);
    if (!secret) {
      return reponse("Le secret d’enrôlement est invalide.", 400, "TOTP_SECRET_INVALIDE");
    }

    // Un second facteur déjà actif ne se remplace pas par un simple appel :
    // il faut d'abord le désactiver (voir les règles de `disable`).
    const { ligne, erreur } = await lireAuthenticateur(admin, authorization.email);
    if (erreur) {
      console.error("[mgs-admin-totp] Lecture des authentificateurs impossible.", erreur.code);
      return reponseSchemaAbsent(erreur);
    }
    if (ligne?.verified) {
      return reponse(
        "La double authentification est déjà activée pour ce compte. Un autre administrateur ou le propriétaire doit la désactiver avant un nouvel enrôlement.",
        409,
        "TOTP_DEJA_ACTIVE",
      );
    }

    if (!verifierCodeTotp(secret, corps.code)) {
      await journaliserAction(admin, authorization.email, {
        action: "totp_verification_echouee",
        cible: "admin_authenticators",
        cible_id: authorization.email,
        avant: null,
        apres: null,
        detail: { etape: "activation" },
      });
      return reponse("Code incorrect. Vérifiez l’heure de votre appareil et réessayez.", 403, "TOTP_CODE_INCORRECT");
    }

    let chiffre;
    try {
      chiffre = chiffrerSecretTotp(secret);
    } catch (erreurChiffrement) {
      console.error("[mgs-admin-totp] Chiffrement impossible.", {
        code: erreurChiffrement instanceof Error ? erreurChiffrement.name : "unknown",
      });
      return reponse(MESSAGE_CLE_ABSENTE, 503, "TOTP_NON_CONFIGURE");
    }

    const maintenant = new Date().toISOString();
    const { error: erreurEcriture } = await admin
      .from("admin_authenticators")
      .upsert({
        admin_email: authorization.email,
        ...chiffre,
        verified: true,
        updated_at: maintenant,
      }, { onConflict: "admin_email" });
    if (erreurEcriture) {
      console.error("[mgs-admin-totp] Enregistrement des authentificateurs impossible.", erreurEcriture.code);
      return reponseSchemaAbsent(erreurEcriture);
    }
    await journaliserAction(admin, authorization.email, {
      action: "totp_active",
      cible: "admin_authenticators",
      cible_id: authorization.email,
      avant: ligne ? { verified: false } : null,
      apres: { verified: true },
      detail: { politique: politiqueTotp() },
    });
    // La réponse ne renvoie jamais le secret : l'enrôlement est terminé.
    return NextResponse.json({ active: true, verifie_a: maintenant }, { headers: ENTETES });
  }

  // ------------------------------------------------------------- DISABLE
  const cible = corps.target ?? authorization.email;
  const estProprietaire = authorization.role === "owner";
  const pourSoi = cible === authorization.email;

  if (!estProprietaire && pourSoi) {
    return reponse(
      "Votre double authentification doit être désactivée par un autre administrateur ou par le propriétaire.",
      403,
      "TOTP_DESACTIVATION_TIERCE",
    );
  }
  if (!estProprietaire) {
    // Un administrateur non propriétaire ne peut pas désactiver la 2FA du
    // propriétaire, ni celle d'un compte qui n'est pas administrateur.
    const { data: cibleEnregistree, error: erreurCible } = await admin
      .from("platform_admins")
      .select("role")
      .eq("email", cible)
      .maybeSingle();
    if (erreurCible) {
      console.error("[mgs-admin-totp] Lecture du registre impossible.", erreurCible.code);
      return reponse("La désactivation est momentanément indisponible.", 503, "TOTP_INDISPONIBLE");
    }
    if (!cibleEnregistree) {
      return reponse("Ce compte n’est pas administrateur de la plateforme.", 404, "TOTP_CIBLE_INCONNUE");
    }
    if (cibleEnregistree.role === "owner") {
      return reponse(
        "Seul le propriétaire peut désactiver sa propre double authentification.",
        403,
        "TOTP_DESACTIVATION_PROPRIETAIRE",
      );
    }
  }

  const { ligne, erreur } = await lireAuthenticateur(admin, cible);
  if (erreur) {
    console.error("[mgs-admin-totp] Lecture des authentificateurs impossible.", erreur.code);
    return reponseSchemaAbsent(erreur);
  }
  if (!ligne) {
    return reponse("Aucune double authentification enregistrée pour ce compte.", 404, "TOTP_INEXISTANT");
  }

  // `dechiffrerSecretTotp` n'est pas nécessaire ici : la désactivation supprime
  // la ligne sans jamais toucher au secret en clair.
  const { error: erreurSuppression } = await admin
    .from("admin_authenticators")
    .delete()
    .eq("admin_email", cible);
  if (erreurSuppression) {
    console.error("[mgs-admin-totp] Suppression des authentificateurs impossible.", erreurSuppression.code);
    return reponseSchemaAbsent(erreurSuppression);
  }
  await journaliserAction(admin, authorization.email, {
    action: "totp_desactive",
    cible: "admin_authenticators",
    cible_id: cible,
    avant: { verified: ligne.verified },
    apres: null,
    detail: {
      desactive_par_soi: pourSoi,
      desactive_par_proprietaire: estProprietaire,
    },
  });
  return NextResponse.json({ desactive: true, cible }, { headers: ENTETES });
}
