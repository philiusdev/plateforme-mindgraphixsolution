import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { emailInscritAuRegistre } from "@/lib/platform-admin-auth";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Demande d'un lien et d'un OTP à usage unique pour l'administrateur.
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

  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string; delivery?: string }>(
    "auth-email-start",
    {
      body: {
        brand: "mgs",
        email: parsed.data.email,
        emailRedirectTo: "https://plateforme-mindgraphixsolution.vercel.app/connexion/termine",
        clientSendsEmail: true,
      },
    },
  );

  if (error) {
    const contexte = error.context;
    let erreurFonction: { error?: string } | null = null;
    if (contexte instanceof Response) {
      erreurFonction = await contexte.clone().json().catch(() => null) as { error?: string } | null;
    }
    if (contexte instanceof Response && contexte.status === 429) {
      return NextResponse.json(
        { error: erreurFonction?.error ?? "Trop de demandes. Réessayez dans 15 minutes." },
        { status: 429 },
      );
    }
    if (contexte instanceof Response && contexte.status === 401) {
      return NextResponse.json(
        { error: "Cet e-mail n'est pas enregistré ou ne dispose pas des droits administrateur." },
        { status: 401 },
      );
    }
    console.error("[mgs-admin] Envoi du lien impossible.", error.message);
    return NextResponse.json(
      { error: "Le code et le lien de connexion n’ont pas pu être envoyés." },
      { status: 503 },
    );
  }
  if (!data?.ok) {
    console.error("[mgs-admin] Le service d'envoi n'a pas confirmé le message.");
    return NextResponse.json({ error: "Le code et le lien de connexion n’ont pas pu être envoyés." }, { status: 503 });
  }

  return NextResponse.json({ ok: true, delivery: data.delivery });
}
