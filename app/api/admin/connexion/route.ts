import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Connexion de l'administrateur par lien a usage unique.
 *
 * Choix delibere : l'administrateur n'a pas de mot de passe. Un mot de passe
 * d'administration est un secret de long terme a stocker, a faire
 * tourner et a perdre ; un lien a usage unique expire en quelques minutes et
 * ne peut pas etre reutilise. C'est aussi la meme mecanique que l'espace
 * client, donc un seul reflexe a apprendre.
 *
 * `shouldCreateUser: false` : la page de connexion ne doit pas creer de
 * compte. Un email inconnu ne doit pas non plus etre distingue d'un email
 * connu, sinon le formulaire permettrait d'enumerer les administrateurs.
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

  const origine = new URL(request.url).origin;
  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      shouldCreateUser: false,
      // Le lien doit revenir sur une page qui LIT le fragment : il porte les
      // jetons apres le `#`, partie de l'URL que le serveur ne recoit jamais.
      // Revenir a la racine fonctionnait mais la garde serveur ne trouvait
      // aucun cookie et renvoyait vers la connexion — le clic « ne faisait
      // rien ». `/connexion/termine` pose les cookies puis redirige vers `/`.
      emailRedirectTo: `${origine}/connexion/termine`,
    },
  });

  // Un compte inconnu renvoie une erreur de GoTrue. On repond quand meme
  // « ok » : la reponse ne doit rien reveler sur les comptes existants.
  if (error) {
    const compteInexistant =
      error.code === "otp_expired" ||
      error.code === "user_not_found" ||
      /signups not allowed|not found/i.test(error.message);

    // GoTrue applique cette limite AVANT de regarder si le compte existe :
    // la signaler ne revele donc rien, et evite un message d'echec trompeur
    // quand on a simplement clique deux fois.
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

    if (!compteInexistant) {
      console.error("[mgs-admin] Envoi du lien impossible.", error.message);
      return NextResponse.json(
        { error: "Le lien n’a pas pu être envoyé. Réessayez dans un instant." },
        { status: 502 },
      );
    }
  }

  return NextResponse.json({ ok: true });
}
