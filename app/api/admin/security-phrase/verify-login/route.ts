import { NextResponse } from "next/server";
import { z } from "zod";

import { verifierOrigineMutation, reponseOrigineRefusee } from "@/lib/admin-origines";
import { verifierTotpConnexion, type ClientAdminTotp } from "@/lib/admin-totp-connexion";
import {
  verifierEtConsommerCodeRecuperation,
  type ClientAdminRecuperation,
} from "@/lib/admin-totp-recovery";
import {
  consommerLimiteConnexion,
  empreinteIpRequete,
  reinitialiserLimiteConnexion,
  reponseLimiteConnexionIndisponible,
  reponseLimiteConnexion,
} from "@/lib/admin-rate-limit";
import {
  ADMIN_PROPRIETAIRE_EMAIL,
  hacherPhraseSecurite,
  phraseSecuriteValide,
  verifierPhraseSecurite,
} from "@/lib/admin-security-phrase";
import { journaliserAction } from "@/lib/admin-journal";
import {
  CODE_PHRASE_SECURITE_A_CONFIGURER,
  CODE_PHRASE_SECURITE_REQUISE,
} from "@/lib/admin-step-up-partage";
import {
  NOM_COOKIE_ACTIVITE,
  optionsCookieActivite,
  valeurActivite,
} from "@/lib/admin-session-idle";
import { roleAdministrationPlateforme } from "@/lib/platform-admin-auth";
import { creerClientServeur } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  phrase: z.string().max(512).optional(),
  confirmation: z.string().max(512).optional(),
  // Second facteur TOTP, exige seulement si la 2FA du compte est verifiee.
  totp_code: z.string().trim().max(16).optional(),
  // Code de recuperation : substitut du second facteur (jamais du code
  // personnel), consomme a usage unique par cette route.
  recovery_code: z.string().trim().max(64).optional(),
});

function erreur(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
}

function reponseSucces(email: string) {
  const activite = valeurActivite(email);
  if (!activite) {
    return erreur("La vérification de session sécurisée est indisponible.", 503);
  }

  const reponse = NextResponse.json({ ok: true }, {
    headers: { "cache-control": "no-store, private" },
  });
  reponse.cookies.set(NOM_COOKIE_ACTIVITE, activite, optionsCookieActivite());
  return reponse;
}

/**
 * Decide si la session peut etre activee au regard du second facteur.
 *
 * Un compte sans 2FA active franchit cette etape sans rien changer. Un compte
 * avec 2FA verifiee recoit `{ requires_totp: true, pending_totp: <email> }` au
 * premier appel : aucun cookie d'activite n'est pose et la session reste
 * « en attente de 2FA ». L'appel suivant doit renvoyer le code personnel ET
 * `totp_code` — ou `recovery_code`, qui remplace le second facteur a usage
 * unique et ne remplace jamais le code personnel. Un code faux est
 * journalise et refuse ; un code de recuperation correct est consomme en
 * une ecriture atomique et journalise comme `totp_recovery_utilise`.
 *
 * Retourne `{ activation: true }` quand la porte est franchie ; l'appelant
 * pose alors le cookie d'activite et journalise la connexion.
 */
async function finaliserAvecTotp(
  admin: ReturnType<typeof getAdminClient>,
  email: string,
  totpCode?: string,
  recoveryCode?: string,
): Promise<{ activation: true } | { activation: false; response: NextResponse }> {
  const codeDeSecours = typeof recoveryCode === "string" ? recoveryCode.trim() : "";
  if (codeDeSecours) {
    // Le code de secours n'a rien a remplacer si la 2FA n'est pas verifiable :
    // on l'interroge d'abord, SANS soumettre de code — le code de recuperation
    // n'est consomme que si la porte l'exige vraiment.
    const etat = await verifierTotpConnexion(admin as unknown as ClientAdminTotp, email, null);
    if (etat.statut === "indisponible") {
      console.error("[mgs-admin-login-security] Second facteur indisponible avant code de secours.", etat.detail);
      return {
        activation: false,
        response: erreur("La double authentification est temporairement indisponible.", 503, "TOTP_INDISPONIBLE"),
      };
    }
    if (etat.statut === "schema_absent" || etat.statut === "non_requis") {
      // Aucune 2FA verifiee : le code de secours n'est pas consomme.
      return { activation: true };
    }
    const resultat = await verifierEtConsommerCodeRecuperation(
      admin as unknown as ClientAdminRecuperation,
      email,
      codeDeSecours,
    );
    if (resultat === "indisponible") {
      return {
        activation: false,
        response: erreur("La double authentification est temporairement indisponible.", 503, "TOTP_INDISPONIBLE"),
      };
    }
    if (resultat === "invalide") {
      await journaliserAction(admin, email, {
        action: "totp_recovery_echec",
        cible: "admin_recovery_codes",
        cible_id: email,
        avant: null,
        apres: null,
        detail: { etape: "connexion" },
      });
      return {
        activation: false,
        response: erreur("Code de récupération incorrect.", 403, "RECUPERATION_CODE_INCORRECT"),
      };
    }
    await journaliserAction(admin, email, {
      action: "totp_recovery_utilise",
      cible: "admin_recovery_codes",
      cible_id: email,
      avant: null,
      apres: null,
      detail: { etape: "connexion" },
    });
    return { activation: true };
  }

  const etat = await verifierTotpConnexion(admin as unknown as ClientAdminTotp, email, totpCode ?? null);

  if (etat.statut === "indisponible") {
    console.error("[mgs-admin-login-security] Second facteur indisponible.", etat.detail);
    return {
      activation: false,
      response: erreur("La double authentification est temporairement indisponible.", 503, "TOTP_INDISPONIBLE"),
    };
  }
  if (etat.statut === "schema_absent") {
    // La table ne peut pas contenir de 2FA si elle n'existe pas : pass-through.
    console.error("[mgs-admin-login-security] admin_authenticators absente : second facteur ignore.");
    return { activation: true };
  }
  if (etat.statut === "sans_code") {
    // « En attente de 2FA » : aucun cookie d'activite n'est pose ailleurs.
    return {
      activation: false,
      response: NextResponse.json(
        { requires_totp: true, pending_totp: email },
        { status: 200, headers: { "cache-control": "no-store, private" } },
      ),
    };
  }
  if (etat.statut === "code_invalide") {
    await journaliserAction(admin, email, {
      action: "totp_verification_login_echec",
      cible: "admin_authenticators",
      cible_id: email,
      avant: null,
      apres: null,
      detail: { etape: "connexion" },
    });
    return {
      activation: false,
      response: erreur("Code de double authentification incorrect.", 403, "TOTP_CODE_INCORRECT"),
    };
  }
  if (etat.statut === "code_valide") {
    await journaliserAction(admin, email, {
      action: "totp_verification_login_succes",
      cible: "admin_authenticators",
      cible_id: email,
      avant: null,
      apres: null,
      detail: { etape: "connexion" },
    });
  }
  // "non_requis" et "code_valide" : la porte est franche.
  return { activation: true };
}

async function journaliserConnexion(
  admin: ReturnType<typeof getAdminClient>,
  email: string,
  request: Request,
) {
  await journaliserAction(admin, email, {
    action: "administrateur_connecte",
    cible: "platform_admins",
    cible_id: email,
    avant: { session_active: false },
    apres: { session_active: true },
    detail: {
      ip_hash: empreinteIpRequete(request),
      user_agent: request.headers.get("user-agent")?.slice(0, 512) ?? null,
    },
  });
}

export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const supabase = await creerClientServeur();
  const { data: session, error: erreurSession } = await supabase.auth.getUser();
  const email = session.user?.email?.trim().toLowerCase();
  if (erreurSession || !email) return erreur("Connexion requise.", 401);

  let role;
  try {
    role = await roleAdministrationPlateforme(supabase, email);
  } catch {
    return erreur("Le registre des administrateurs est temporairement indisponible.", 503);
  }
  if (!role) return erreur("Ce compte n’est pas administrateur de la plateforme.", 403);

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return erreur("La vérification de sécurité est indisponible.", 503);
  }
  const [{ data: personnel, error: erreurCodes }, { data: verrou, error: erreurVerrou }] = await Promise.all([
    admin
      .from("admin_security_phrases")
      .select("admin_email,salt,phrase_hash,credential_version")
      .eq("admin_email", email)
      .maybeSingle(),
    admin
      .from("admin_security_attempts")
      .select("locked_at,locked_until")
      .eq("admin_email", email)
      .maybeSingle(),
  ]);
  if (erreurCodes || erreurVerrou) {
    console.error("[mgs-admin-login-security] Lecture de sécurité impossible.", erreurCodes?.code ?? erreurVerrou?.code);
    return erreur("La vérification de sécurité est indisponible.", 503);
  }
  if (
    email !== ADMIN_PROPRIETAIRE_EMAIL &&
    (verrou?.locked_at ||
      (typeof verrou?.locked_until === "string" && Date.parse(verrou.locked_until) > Date.now()))
  ) {
    return erreur(
      "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.",
      423,
      "COMPTE_ADMIN_VERROUILLE",
    );
  }

  const codePersonnelConfigure = personnel?.credential_version === 2;
  const limite = await consommerLimiteConnexion("verification", request, email);
  if (limite === "indisponible") return reponseLimiteConnexionIndisponible();
  if (limite === "limitee") {
    return reponseLimiteConnexion();
  }

  const corps = schema.safeParse(await request.json().catch(() => null));
  if (!corps.success || !corps.data.phrase) {
    return erreur(
      codePersonnelConfigure
        ? "Saisissez votre code personnel de 8 caractères pour terminer la connexion."
        : "Créez votre code personnel de 8 caractères pour terminer la connexion.",
      428,
      codePersonnelConfigure ? CODE_PHRASE_SECURITE_REQUISE : CODE_PHRASE_SECURITE_A_CONFIGURER,
    );
  }
  const phrase = corps.data.phrase;
  if (!codePersonnelConfigure) {
    if (!phraseSecuriteValide(phrase) || corps.data.confirmation !== phrase) {
      return erreur("Confirmez deux fois le même code de 8 caractères, sans espace.", 400);
    }
    let empreinte: Awaited<ReturnType<typeof hacherPhraseSecurite>>;
    try {
      empreinte = await hacherPhraseSecurite(phrase);
    } catch (cause) {
      console.error("[mgs-admin-login-security] Création du code impossible.", cause);
      return erreur("Le code personnel n’a pas pu être enregistré.", 503);
    }
    const valeursCode = {
      admin_email: email,
      salt: empreinte.salt,
      phrase_hash: empreinte.hash,
      credential_version: 2,
      failed_attempts: 0,
      failure_window_started_at: null,
      locked_until: null,
      updated_at: new Date().toISOString(),
    };
    const { data: ancienCode, error: erreurMiseAJour } = await admin
      .from("admin_security_phrases")
      .update(valeursCode)
      .eq("admin_email", email)
      .eq("credential_version", 1)
      .select("admin_email")
      .maybeSingle();
    if (erreurMiseAJour) {
      console.error("[mgs-admin-login-security] Mise à jour du code impossible.", erreurMiseAJour.code);
      return erreur("Le code personnel n’a pas pu être enregistré.", 503);
    }
    if (!ancienCode) {
      const { error: erreurInsertion } = await admin.from("admin_security_phrases").insert(valeursCode);
      if (erreurInsertion?.code === "23505") {
        return erreur("Un code personnel vient d’être configuré pour ce compte. Rechargez puis saisissez-le.", 409);
      }
      if (erreurInsertion) {
        console.error("[mgs-admin-login-security] Enregistrement du code impossible.", erreurInsertion.code);
        return erreur("Le code personnel n’a pas pu être enregistré.", 503);
      }
    }
    await journaliserAction(admin, email, {
      action: "phrase_securite_configuree",
      cible: "platform_admins",
      cible_id: email,
      avant: null,
      apres: { code_securite_configure: true },
      detail: { origine: "premiere_connexion" },
    });
    const etape = await finaliserAvecTotp(admin, email, corps.data.totp_code, corps.data.recovery_code);
    if (!etape.activation) return etape.response;
    await reinitialiserLimiteConnexion("verification", email);
    const reponse = reponseSucces(email);
    if (reponse.ok) await journaliserConnexion(admin, email, request);
    return reponse;
  }
  const codePersonnelValide = Boolean(
    personnel &&
    phraseSecuriteValide(phrase) &&
    await verifierPhraseSecurite(phrase, personnel.salt, personnel.phrase_hash),
  );

  if (!codePersonnelValide) {
    const { data: verrouCree, error: erreurTentatives } = await admin.rpc("noter_echec_code_securite_admin", {
      p_email: email,
      p_ip_hash: empreinteIpRequete(request),
      p_user_agent: request.headers.get("user-agent")?.slice(0, 512) ?? null,
    });
    if (erreurTentatives) {
      console.error("[mgs-admin-login-security] Échec de comptage impossible.", erreurTentatives.code);
      return erreur("La vérification de sécurité est indisponible.", 503);
    }
    const { data: etatApresEchec, error: erreurEtat } = await admin
      .from("admin_security_attempts")
      .select("failed_attempts,locked_at")
      .eq("admin_email", email)
      .maybeSingle();
    if (erreurEtat || !etatApresEchec) {
      console.error("[mgs-admin-login-security] État après échec illisible.", erreurEtat?.code);
      return erreur("Le verrouillage de sécurité est temporairement indisponible.", 503);
    }
    if (
      email !== ADMIN_PROPRIETAIRE_EMAIL &&
      (typeof verrouCree === "string" ||
        etatApresEchec.locked_at ||
        etatApresEchec.failed_attempts >= 3)
    ) {
      await journaliserAction(admin, email, {
        action: "compte_administrateur_verrouille",
        cible: "platform_admins",
        cible_id: email,
        avant: { acces_verrouille: false },
        apres: { acces_verrouille: true },
        detail: { motif: "trois_codes_personnels_incorrects" },
      });
      return erreur(
        "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.",
        423,
        "COMPTE_ADMIN_VERROUILLE",
      );
    }
    return erreur("Code de sécurité incorrect.", 403, "PHRASE_SECURITE_INCORRECTE");
  }

  const { data: reinitialise, error: erreurTentatives } = await admin.rpc(
    "reinitialiser_echecs_code_securite_admin",
    { p_email: email },
  );
  if (erreurTentatives) {
    console.error("[mgs-admin-login-security] Réinitialisation des tentatives impossible.", erreurTentatives.code);
    return erreur("La vérification de sécurité est indisponible.", 503);
  }
  if (reinitialise !== true && email !== ADMIN_PROPRIETAIRE_EMAIL) {
    return erreur(
      "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.",
      423,
      "COMPTE_ADMIN_VERROUILLE",
    );
  }

  const etape = await finaliserAvecTotp(admin, email, corps.data.totp_code, corps.data.recovery_code);
  if (!etape.activation) return etape.response;
  await reinitialiserLimiteConnexion("verification", email);
  const reponse = reponseSucces(email);
  if (reponse.ok) await journaliserConnexion(admin, email, request);
  return reponse;
}
