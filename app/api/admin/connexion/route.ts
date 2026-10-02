import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { emailInscritAuRegistre } from "@/lib/platform-admin-auth";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Connexion de l'administrateur par lien à usage unique uniquement.
 *
 * `shouldCreateUser: false` interdit la creation d'un compte Supabase.
 * L'adresse est d'abord exigee dans `platform_admins` : aucun lien ne part
 * vers un compte qui n'a pas ete inscrit par un administrateur.
 */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return NextResponse.json(
      { error: "La connexion administrateur n’est pas configurée sur ce déploiement." },
      { status: 503 },
    );
  }

  try {
    if (!(await emailInscritAuRegistre(parsed.data.email))) {
      return NextResponse.json(
        { error: "Cette adresse e-mail n’est pas inscrite au registre des administrateurs." },
        { status: 401 },
      );
    }
  } catch (erreur) {
    console.error("[mgs-admin] Verification du registre avant connexion impossible.", erreur);
    return NextResponse.json(
      { error: "Connexion temporairement indisponible. Réessayez dans un instant." },
      { status: 503 },
    );
  }

  const origine = new URL(request.url).origin;
  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      shouldCreateUser: false,
      // Le projet utilise PKCE : Supabase renvoie un code a la page de retour,
      // qui l'echange cote serveur et pose les cookies avant d'ouvrir la console.
      emailRedirectTo: `${origine}/connexion/termine`,
    },
  });

  if (error) {
    const secondes = error.message.match(/after (\d+) seconds?/i)?.[1];
    if (error.code === "over_email_send_rate_limit" || /rate limit/i.test(error.message)) {
      return NextResponse.json(
        {
          error: secondes
            ? `Un lien a deja ete demande. Laissez passer ${secondes} secondes avant de reessayer.`
            : "Un lien a deja ete demande. Attendez quelques secondes avant de reessayer.",
        },
        { status: 429 },
      );
    }

    console.error("[mgs-admin] Envoi du lien impossible.", error.code, error.message);
    return NextResponse.json(
      { error: "Cet e-mail n'est pas enregistré ou ne dispose pas des droits administrateur." },
      { status: 401 },
    );
  }

  return NextResponse.json({ ok: true });
}
