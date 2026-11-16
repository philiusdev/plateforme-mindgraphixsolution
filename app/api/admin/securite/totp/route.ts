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
import {
  NOMBRE_CODES_RECUPERATION,
  empreintesCodesRecuperation,
  enregistrerCodesRecuperation,
  genererCodesRecuperation,
  lireSyntheseRecuperation,
  type ClientAdminRecuperation,
} from "@/lib/admin-totp-recovery";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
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
 * CODES DE RECUPERATION
 * ---------------------------------------------------------------------------
 * L'activation genere dix codes a usage unique (migration 202611160010),
 * affiches UNE seule fois dans la reponse `verify` : l'enrolement n'est
 * jamais acheve sans que la personne ait recu sa sortie de secours. Les
 * codes substituent le second facteur a la connexion, jamais le code
 * personnel, et une regeneration revoque l'ancien lot dans la meme
 * transaction. La regeneration exige le code personnel du titulaire.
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

const MESSAGE_RECUPERATION_INCOMPLETE =
  "La migration 202611160010 (codes de récupération) n’est pas appliquée sur ce déploiement : la double authentification ne peut pas être enregistrée sans sortie de secours.";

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

const regenerateSchema = z.object({
  mode: z.literal("recovery_regenerate"),
  // Confirmation explicite : la regeneration revoque le lot precedent.
  confirmation: z.literal(true),
}).strict();

const corpsSchema = z.discriminatedUnion("mode", [enrollSchema, verifySchema, disableSchema, regenerateSchema]);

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

/** Le client d'administration vu par le module de récupération. */
function clientRecuperation(admin: ReturnType<typeof getAdminClient>): ClientAdminRecuperation {
  return admin as unknown as ClientAdminRecuperation;
}

/** Suppression best-effort des codes d'un compte ; jamais bloquante. */
async function purgerCodesRecuperation(
  admin: ReturnType<typeof getAdminClient>,
  email: string,
): Promise<boolean> {
  try {
    const { error } = await admin.from("admin_recovery_codes").delete().eq("admin_email", email);
    if (error) {
      console.error("[mgs-admin-totp] Purge des codes de recuperation impossible.", error.code);
      return false;
    }
    return true;
  } catch {
    console.error("[mgs-admin-totp] Purge des codes de recuperation impossible.");
    return false;
  }
}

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
  const synthese = await lireSyntheseRecuperation(clientRecuperation(admin), authorization.email);

  return NextResponse.json({
    disponible,
    politique: politiqueTotp(),
    moi: {
      enrole: Boolean(ligne),
      verifie: Boolean(ligne?.verified),
      depuis: ligne?.updated_at ?? null,
    },
    // Jamais les codes eux-memes : uniquement quand ils ont ete generes et
    // combien il en reste. `null` quand le deploiement ne livre pas encore
    // la migration 202611160010.
    recuperation: synthese === "indisponible"
      ? null
      : { generes_le: synthese.generes_le, restants: synthese.restants, total: synthese.total },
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

    // La 2FA ne s'active jamais sans sa sortie de secours : les codes sont
    // generes et enregistres AVANT l'authentificateur. Si le stockage echoue,
    // rien n'est persiste — jamais une 2FA verifiable sans recours.
    const codesRecuperation = genererCodesRecuperation();
    const generesLe = new Date().toISOString();
    const stockage = await enregistrerCodesRecuperation(
      clientRecuperation(admin),
      authorization.email,
      empreintesCodesRecuperation(codesRecuperation),
    );
    if (stockage !== "ok") {
      return reponse(MESSAGE_RECUPERATION_INCOMPLETE, 503, "SCHEMA_RECUPERATION_INCOMPLET");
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
      // Aucun authentificateur : les codes enregistres sont retires pour ne
      // pas laisser de sortie de secours rattachee a une 2FA inactive.
      await purgerCodesRecuperation(admin, authorization.email);
      return reponseSchemaAbsent(erreurEcriture);
    }
    await journaliserAction(admin, authorization.email, {
      action: "totp_active",
      cible: "admin_authenticators",
      cible_id: authorization.email,
      avant: ligne ? { verified: false } : null,
      apres: { verified: true },
      detail: { politique: politiqueTotp(), codes_recuperation_generes: NOMBRE_CODES_RECUPERATION },
    });
    // Les codes partent UNE fois au navigateur : la reponse ne les renvoie
    // plus jamais ensuite. Sans les codes, la personne repartirait sans
    // aucune sortie de secours — la reponse ne separe jamais les deux.
    return NextResponse.json({
      active: true,
      verifie_a: maintenant,
      codes_recuperation: codesRecuperation,
      generes_le: generesLe,
    }, { headers: ENTETES });
  }

  // --------------------------------------------- RECOVERY_REGENERATE
  if (corps.mode === "recovery_regenerate") {
    // La lecture est faite avant la re-authentification : inutile de demander
    // le code personnel pour un refus 409.
    const { ligne, erreur } = await lireAuthenticateur(admin, authorization.email);
    if (erreur) {
      console.error("[mgs-admin-totp] Lecture des authentificateurs impossible.", erreur.code);
      return reponseSchemaAbsent(erreur);
    }
    if (!ligne?.verified) {
      return reponse(
        "La double authentification doit être activée avant de générer des codes de récupération.",
        409,
        "RECUPERATION_REQUIERT_2FA",
      );
    }
    // Regenerer supprime la sortie de secours precedente : c'est une ecriture
    // sensible, confirmee par le code personnel de l'appelant.
    const confirmation = await exigerReauthentification(request, authorization.email);
    if (confirmation) return confirmation;
    const codesRecuperation = genererCodesRecuperation();
    const generesLe = new Date().toISOString();
    const stockage = await enregistrerCodesRecuperation(
      clientRecuperation(admin),
      authorization.email,
      empreintesCodesRecuperation(codesRecuperation),
    );
    if (stockage !== "ok") {
      return reponse(MESSAGE_RECUPERATION_INCOMPLETE, 503, "SCHEMA_RECUPERATION_INCOMPLET");
    }
    await journaliserAction(admin, authorization.email, {
      action: "totp_recuperation_regenere",
      cible: "admin_recovery_codes",
      cible_id: authorization.email,
      // Jamais les codes : la trace dit combien, pas lesquels. L'ancien lot
      // a ete revoque dans la meme transaction.
      avant: null,
      apres: { total: NOMBRE_CODES_RECUPERATION },
      detail: { raison: "regeneration_manuelle" },
    });
    return NextResponse.json({
      codes_recuperation: codesRecuperation,
      generes_le: generesLe,
      restants: NOMBRE_CODES_RECUPERATION,
    }, { headers: ENTETES });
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
  // La 2FA disparait : ses codes de secours n'ont plus d'usage legitime.
  const recuperationPurgee = await purgerCodesRecuperation(admin, cible);
  await journaliserAction(admin, authorization.email, {
    action: "totp_desactive",
    cible: "admin_authenticators",
    cible_id: cible,
    avant: { verified: ligne.verified },
    apres: null,
    detail: {
      desactive_par_soi: pourSoi,
      desactive_par_proprietaire: estProprietaire,
      recuperation_purge: recuperationPurgee,
    },
  });
  return NextResponse.json({ desactive: true, cible }, { headers: ENTETES });
}
