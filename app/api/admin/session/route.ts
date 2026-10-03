import { NextResponse } from "next/server";

import { emailInscritAuRegistre } from "@/lib/platform-admin-auth";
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

  if (otpRequest) {
    try {
      if (!(await emailInscritAuRegistre(email))) {
        return NextResponse.json(
          { error: "Cette adresse n’est plus inscrite au registre des administrateurs." },
          { status: 403 },
        );
      }
    } catch (erreur) {
      console.error("[mgs-admin] verification du registre avant OTP impossible.", erreur);
      return NextResponse.json(
        { error: "Connexion temporairement indisponible. Réessayez dans un instant." },
        { status: 503 },
      );
    }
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
    console.error(`[mgs-admin] ${otpRequest ? "OTP" : "session"} refuse(e) :`, error?.message);
    return NextResponse.json(
      { error: otpRequest ? "Code invalide ou expiré." : "Lien invalide ou expiré." },
      { status: 401 },
    );
  }

  try {
    if (!(await emailInscritAuRegistre(data.session.user.email))) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: "Cette adresse n’est plus inscrite au registre des administrateurs." },
        { status: 403 },
      );
    }
  } catch (erreur) {
    await supabase.auth.signOut();
    console.error("[mgs-admin] verification du registre apres connexion impossible.", erreur);
    return NextResponse.json(
      { error: "Connexion temporairement indisponible. Réessayez dans un instant." },
      { status: 503 },
    );
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
