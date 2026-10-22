import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Demande d'un lien et d'un OTP à usage unique pour l'administrateur.
 *
 * `shouldCreateUser: false` interdit la creation d'un compte Supabase. Une
 * reponse identique pour les adresses inscrites et non inscrites evite de
 * transformer le formulaire en annuaire des administrateurs.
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

  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>(
    "auth-email-start",
    {
      body: {
        brand: "mgs",
        email: parsed.data.email,
        emailRedirectTo: "https://plateforme-mindgraphixsolution.vercel.app/connexion/termine",
        clientSendsEmail: false,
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
        { ok: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    console.error("[mgs-admin] Envoi du lien impossible.", {
      code: codeErreurJournal(error),
    });
    return NextResponse.json(
      { error: "Le code et le lien de connexion n’ont pas pu être envoyés." },
      { status: 503 },
    );
  }
  if (!data?.ok) {
    console.error("[mgs-admin] Le service d'envoi n'a pas confirmé le message.");
    return NextResponse.json({ error: "Le code et le lien de connexion n’ont pas pu être envoyés." }, { status: 503 });
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

function codeErreurJournal(erreur: unknown): string | undefined {
  if (!erreur || typeof erreur !== "object" || !("code" in erreur)) return undefined;
  const code = (erreur as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,32}$/.test(code) ? code : undefined;
}
