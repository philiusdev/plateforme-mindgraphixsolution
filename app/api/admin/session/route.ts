import { NextResponse } from "next/server";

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
 * Adoption d'une session issue d'un lien magique.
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
  const tokenHash = typeof charge.token_hash === "string" ? charge.token_hash.trim() : "";
  const tokenType = charge.type;
  const hashRequest = Boolean(tokenHash || tokenType);
  if (hashRequest && (tokenHash.length < 32 || tokenHash.length > 256 || tokenType !== "magiclink")) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 400 });
  }
  const sessionRequest = Boolean(accessToken || refreshToken);
  if (
    (code && (code.length > 2048 || hashRequest || sessionRequest)) ||
    (hashRequest && (code || sessionRequest)) ||
    (sessionRequest && (!accessToken || !refreshToken || code || hashRequest)) ||
    (!code && !hashRequest && !sessionRequest)
  ) {
    return NextResponse.json({ error: "Lien invalide ou expiré." }, { status: 400 });
  }
  // Limitation avant tout appel a Supabase, et avant toute lecture du registre.
  //
  // Le controle ne doit pas dire si l'adresse existe : il repond 429 pour une
  // adresse inconnue comme pour une adresse connue. Pour les flux sans adresse
  // (PKCE, jeton de fragment), une valeur unique rend le compteur par e-mail
  // inoperant et laisse seule la limite par IP.
  const limite = await consommerLimiteConnexion("session", request, `anonyme:${crypto.randomUUID()}`);
  if (limite === "indisponible") return reponseLimiteConnexionIndisponible();
  if (limite === "limitee") {
    return reponseLimiteConnexion();
  }

  const supabase = await creerClientServeur();
  const result = hashRequest
    ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" })
    : code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
  const { data, error } = result;

  if (error || !data.session) {
    console.error("[mgs-admin] Session refusée.");
    return NextResponse.json(
      { error: "Lien invalide ou expiré." },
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
    console.error("[mgs-admin] Vérification du code de sécurité impossible.", erreurCodes?.code ?? erreurVerrou?.code);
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
    return reponse;
  }
  // Authentification et appartenance confirmees : les essais precedents de
  // cette adresse ne doivent pas la verrouiller a la connexion suivante.
  if (adresseConnectee) {
    await reinitialiserLimiteConnexion("session", adresseConnectee);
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
  return reponse;
}
