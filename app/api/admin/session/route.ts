import { NextResponse } from "next/server";

import {
  cookieReauthentificationDureeSecondes,
  cookieReauthentificationNom,
  valeurCookieReauthentification,
} from "@/lib/admin-step-up";
import {
  consommerLimiteConnexion,
  reponseLimiteConnexionIndisponible,
  reponseLimiteConnexion,
  reinitialiserLimiteConnexion,
} from "@/lib/admin-rate-limit";
import {
  NOM_COOKIE_ACTIVITE,
  optionsCookieActivite,
} from "@/lib/admin-session-idle";
import { ADMIN_PROPRIETAIRE_EMAIL } from "@/lib/admin-security-phrase";
import { emailInscritAuRegistre, MESSAGE_ACCES_REFUSE } from "@/lib/platform-admin-auth";
import { creerClientServeur } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Adoption d'une session issue d'un lien magique ou validation d'un OTP.
 *
 * Supabase PKCE renvoie un parametre `code` dans la query string, pas les jetons
 * dans le fragment. Le callback l'echange donc cote serveur pour que les cookies
 * httpOnly soient poses avant le retour au tableau de bord. Le format historique
 * du fragment reste accepte pour les liens deja emis.
 *
 * Le code PKCE et les jetons sont valides par Supabase avant que la session soit
 * ecrite. Le navigateur ne recoit jamais les cookies de session en JavaScript.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 400 });
  }

  const charge = body as Record<string, unknown>;
  const code = typeof charge.code === "string" ? charge.code.trim() : "";
  const accessToken = typeof charge.access_token === "string" ? charge.access_token : "";
  const refreshToken = typeof charge.refresh_token === "string" ? charge.refresh_token : "";
  const email = typeof charge.email === "string" ? charge.email.trim().toLowerCase() : "";
  const token = typeof charge.token === "string" ? charge.token.trim() : "";
  const tokenHash = typeof charge.token_hash === "string" ? charge.token_hash.trim() : "";
  const tokenType = charge.type;
  const demandeStepUp = charge.step_up === true;
  const hashRequest = Boolean(tokenHash || tokenType);
  const otpRequest = Boolean(email || token);
  if (otpRequest && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{8}$/.test(token))) {
    return NextResponse.json({ error: "Adresse e-mail ou code invalide." }, { status: 400 });
  }
  if (hashRequest && (tokenHash.length < 32 || tokenHash.length > 256 || tokenType !== "magiclink")) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 400 });
  }
  if (!otpRequest && !hashRequest && ((!code || code.length > 2048) && (!accessToken || !refreshToken))) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 400 });
  }
  if (demandeStepUp && !otpRequest) {
    return NextResponse.json({ error: "La confirmation critique exige un code e-mail." }, { status: 400 });
  }

  // Limitation avant tout appel a Supabase, et avant toute lecture du registre.
  //
  // Le controle ne doit pas dire si l'adresse existe : il repond 429 pour une
  // adresse inconnue comme pour une adresse connue. Pour les flux sans adresse
  // (PKCE, jeton de fragment), une valeur unique rend le compteur par e-mail
  // inoperant et laisse seule la limite par IP.
  const cleLimite = otpRequest ? email : `anonyme:${crypto.randomUUID()}`;
  const actionLimite = otpRequest ? "verification" : "session";
  const limite = await consommerLimiteConnexion(actionLimite, request, cleLimite);
  if (limite === "indisponible") return reponseLimiteConnexionIndisponible();
  if (limite === "limitee") {
    return reponseLimiteConnexion();
  }

  const supabase = await creerClientServeur();
  if (demandeStepUp) {
    const { data: sessionActuelle, error: erreurSessionActuelle } = await supabase.auth.getUser();
    if (erreurSessionActuelle || sessionActuelle.user?.email?.trim().toLowerCase() !== email) {
      return NextResponse.json(
        { error: "Reconnectez-vous au compte concerné avant de confirmer cette action." },
        { status: 401, headers: { "Cache-Control": "no-store, private" } },
      );
    }
  }
  let result = otpRequest
    ? await supabase.auth.verifyOtp({ email, token, type: "email" })
    : hashRequest
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" })
      : code
        ? await supabase.auth.exchangeCodeForSession(code)
        : await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
  if (otpRequest && result.error) {
    result = await supabase.auth.verifyOtp({ email, token, type: "magiclink" });
  }
  const { data, error } = result;

  if (error || !data.session) {
    console.error(`[mgs-admin] ${otpRequest ? "OTP" : "session"} refusé(e).`);
    return NextResponse.json(
      { error: otpRequest ? "Code invalide ou expiré." : "Lien invalide ou expiré." },
      { status: 401 },
    );
  }

  try {
    if (!(await emailInscritAuRegistre(data.session.user.email))) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: MESSAGE_ACCES_REFUSE },
        { status: 403 },
      );
    }
  } catch (erreur) {
    await supabase.auth.signOut();
    console.error("[mgs-admin] Vérification du registre après connexion impossible.", {
      code: codeErreurJournal(erreur),
    });
    return NextResponse.json(
      { error: "Connexion temporairement indisponible. Réessayez dans un instant." },
      { status: 503 },
    );
  }

  const adresseConnectee = data.session.user.email?.trim().toLowerCase() ?? "";
  const emailsCode = adresseConnectee === ADMIN_PROPRIETAIRE_EMAIL
    ? [adresseConnectee]
    : [adresseConnectee, ADMIN_PROPRIETAIRE_EMAIL];
  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    await supabase.auth.signOut({ scope: "local" });
    return NextResponse.json(
      { error: "La vérification de sécurité est indisponible." },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }
  const [{ data: codes, error: erreurCodes }, { data: verrou, error: erreurVerrou }] = await Promise.all([
    admin
      .from("admin_security_phrases")
      .select("admin_email,credential_version")
      .in("admin_email", emailsCode),
    admin
      .from("admin_security_attempts")
      .select("locked_at,locked_until")
      .eq("admin_email", adresseConnectee)
      .maybeSingle(),
  ]);
  if (erreurCodes || erreurVerrou) {
    await supabase.auth.signOut({ scope: "local" });
    console.error("[mgs-admin] Vérification du second facteur impossible.", erreurCodes?.code ?? erreurVerrou?.code);
    return NextResponse.json(
      { error: "La vérification de sécurité est temporairement indisponible." },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    );
  }
  if (
    adresseConnectee !== ADMIN_PROPRIETAIRE_EMAIL &&
    (verrou?.locked_at ||
      (typeof verrou?.locked_until === "string" && Date.parse(verrou.locked_until) > Date.now()))
  ) {
    await supabase.auth.signOut({ scope: "local" });
    const reponse = NextResponse.json(
      {
        error: "Compte verrouillé après trois codes incorrects. Un autre administrateur doit le débloquer.",
        code: "COMPTE_ADMIN_VERROUILLE",
      },
      { status: 423, headers: { "Cache-Control": "no-store, private" } },
    );
    reponse.cookies.set(NOM_COOKIE_ACTIVITE, "", { ...optionsCookieActivite(), maxAge: 0 });
    reponse.cookies.set(cookieReauthentificationNom(), "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
    return reponse;
  }
  // Authentification et appartenance confirmees : les essais precedents de
  // cette adresse ne doivent pas la verrouiller a la connexion suivante.
  if (adresseConnectee) {
    await reinitialiserLimiteConnexion(otpRequest ? "verification" : "session", adresseConnectee);
  }

  if (demandeStepUp) {
    const valeur = valeurCookieReauthentification(adresseConnectee);
    if (!valeur) {
      return NextResponse.json(
        { error: "La confirmation critique est indisponible. Réessayez." },
        { status: 503, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    const reponse = NextResponse.json(
      { ok: true, step_up_confirmed: true },
      { headers: { "Cache-Control": "no-store, private" } },
    );
    reponse.cookies.set(cookieReauthentificationNom(), valeur, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: cookieReauthentificationDureeSecondes(),
    });
    return reponse;
  }

  const codePersonnelConfigure = (codes ?? []).some((ligne) =>
    ligne.admin_email === adresseConnectee && ligne.credential_version === 2,
  );

  function codeErreurJournal(erreur: unknown): string | undefined {
    if (!erreur || typeof erreur !== "object" || !("code" in erreur)) return undefined;
    const code = (erreur as { code?: unknown }).code;
    return typeof code === "string" && /^[A-Z0-9_-]{1,32}$/.test(code) ? code : undefined;
  }

  const reponse = NextResponse.json(
    { ok: true, security_phrase_required: true, security_phrase_configured: codePersonnelConfigure },
    { headers: { "Cache-Control": "no-store, private" } },
  );
  reponse.cookies.set(NOM_COOKIE_ACTIVITE, "", { ...optionsCookieActivite(), maxAge: 0 });
  reponse.cookies.set(cookieReauthentificationNom(), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return reponse;
}
