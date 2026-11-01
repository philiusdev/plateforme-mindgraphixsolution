import { NextResponse } from "next/server";

import {
  cookieReauthentificationDureeSecondes,
  cookieReauthentificationNom,
  valeurCookieReauthentification,
} from "@/lib/admin-step-up";
import {
  consommerLimiteConnexion,
  reponseLimiteConnexion,
  reinitialiserLimiteConnexion,
} from "@/lib/admin-rate-limit";
import {
  NOM_COOKIE_ACTIVITE,
  optionsCookieActivite,
  valeurActivite,
} from "@/lib/admin-session-idle";
import { emailInscritAuRegistre, MESSAGE_ACCES_REFUSE } from "@/lib/platform-admin-auth";
import { creerClientServeur } from "@/lib/supabase/server";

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

  // Limitation avant tout appel a Supabase, et avant toute lecture du registre.
  //
  // Le controle ne doit pas dire si l'adresse existe : il repond 429 pour une
  // adresse inconnue comme pour une adresse connue. Pour les flux sans adresse
  // (PKCE, jeton de fragment), une valeur unique rend le compteur par e-mail
  // inoperant et laisse seule la limite par IP.
  const cleLimite = otpRequest ? email : `anonyme:${crypto.randomUUID()}`;
  const actionLimite = otpRequest ? "verification" : "session";
  if (!(await consommerLimiteConnexion(actionLimite, request, cleLimite))) {
    return reponseLimiteConnexion();
  }

  const supabase = await creerClientServeur();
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

  // Authentification et appartenance confirmees : les essais precedents de
  // cette adresse ne doivent pas la verrouiller a la connexion suivante.
  const adresseConnectee = data.session.user.email?.trim().toLowerCase() ?? "";
  if (adresseConnectee) {
    await reinitialiserLimiteConnexion(otpRequest ? "verification" : "session", adresseConnectee);
  }

  function codeErreurJournal(erreur: unknown): string | undefined {
    if (!erreur || typeof erreur !== "object" || !("code" in erreur)) return undefined;
    const code = (erreur as { code?: unknown }).code;
    return typeof code === "string" && /^[A-Z0-9_-]{1,32}$/.test(code) ? code : undefined;
  }

  const reponse = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  const reauthentification = otpRequest
    ? valeurCookieReauthentification(data.session.user.email ?? "")
    : null;
  if (reauthentification) {
    reponse.cookies.set(cookieReauthentificationNom(), reauthentification, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: cookieReauthentificationDureeSecondes(),
    });
  } else {
    reponse.cookies.set(cookieReauthentificationNom(), "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
  }

  // L'echeance d'inactivite part de cette preuve d'identite, pas de l'ouverture
  // de l'onglet. Elle sera repoussee par chaque appel autorise de la garde.
  const activite = valeurActivite(data.session.user.email ?? "");
  if (activite) {
    reponse.cookies.set(NOM_COOKIE_ACTIVITE, activite, optionsCookieActivite());
  }

  return reponse;
}
