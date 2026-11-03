import { NextResponse } from "next/server";
import { z } from "zod";

import { verifierOrigineMutation, reponseOrigineRefusee } from "@/lib/admin-origines";
import {
  cookieReauthentificationDureeSecondes,
  cookieReauthentificationNom,
  valeurCookieReauthentification,
} from "@/lib/admin-step-up";
import {
  consommerLimiteConnexion,
  empreinteIpRequete,
  reinitialiserLimiteConnexion,
  reponseLimiteConnexion,
} from "@/lib/admin-rate-limit";
import {
  ADMIN_PROPRIETAIRE_EMAIL,
  phraseSecuriteValide,
  verifierPhraseSecurite,
} from "@/lib/admin-security-phrase";
import { CODE_PHRASE_SECURITE_REQUISE } from "@/lib/admin-step-up-partage";
import {
  NOM_COOKIE_ACTIVITE,
  optionsCookieActivite,
  valeurActivite,
} from "@/lib/admin-session-idle";
import { roleAdministrationPlateforme } from "@/lib/platform-admin-auth";
import { creerClientServeur } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({ phrase: z.string().max(512).optional() });

function erreur(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
}

function reponseSucces(email: string) {
  const activite = valeurActivite(email);
  const reauthentification = valeurCookieReauthentification(email);
  if (!activite || !reauthentification) {
    return erreur("La vérification de session sécurisée est indisponible.", 503);
  }

  const reponse = NextResponse.json({ ok: true }, {
    headers: { "cache-control": "no-store, private" },
  });
  reponse.cookies.set(NOM_COOKIE_ACTIVITE, activite, optionsCookieActivite());
  reponse.cookies.set(cookieReauthentificationNom(), reauthentification, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: cookieReauthentificationDureeSecondes(),
  });
  return reponse;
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
  const adresseCodes = email === ADMIN_PROPRIETAIRE_EMAIL
    ? [email]
    : [email, ADMIN_PROPRIETAIRE_EMAIL];
  const [{ data: codes, error: erreurCodes }, { data: verrou, error: erreurVerrou }] = await Promise.all([
    admin
      .from("admin_security_phrases")
      .select("admin_email,salt,phrase_hash,credential_version")
      .in("admin_email", adresseCodes),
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

  const valides = (codes ?? []).filter((code) => code.credential_version === 2);
  const personnel = valides.find((code) => code.admin_email === email);
  const maitre = valides.find((code) => code.admin_email === ADMIN_PROPRIETAIRE_EMAIL);
  if (!personnel && !maitre) return reponseSucces(email);
  if (!(await consommerLimiteConnexion("verification", request, email))) {
    return reponseLimiteConnexion();
  }

  const corps = schema.safeParse(await request.json().catch(() => null));
  if (!corps.success || !corps.data.phrase) {
    return erreur(
      "Saisissez votre code personnel de 8 caractères pour terminer la connexion.",
      428,
      CODE_PHRASE_SECURITE_REQUISE,
    );
  }
  const phrase = corps.data.phrase;
  const verifier = async (code: typeof personnel) =>
    Boolean(code && phraseSecuriteValide(phrase) &&
      await verifierPhraseSecurite(phrase, code.salt, code.phrase_hash));
  const codePersonnelValide = await verifier(personnel);
  const codeMaitreValide = codePersonnelValide ? false : await verifier(maitre);

  if (!codePersonnelValide && !codeMaitreValide) {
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

  await reinitialiserLimiteConnexion("verification", email);
  return reponseSucces(email);
}
