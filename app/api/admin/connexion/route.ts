import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  consommerLimiteConnexion,
  reponseLimiteConnexionIndisponible,
  reponseLimiteConnexion,
} from "@/lib/admin-rate-limit";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Demande d'un lien magique a usage unique pour l'administrateur.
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

  // Avant l'appel au prestataire : cinq demandes pour une meme adresse, ou
  // vingt pour une meme IP, suffisent a fermer la porte quinze minutes. Le
  // compteur est remis a zero apres une connexion reussie, plus bas.
  const limite = await consommerLimiteConnexion("connexion", request, parsed.data.email);
  if (limite === "indisponible") return reponseLimiteConnexionIndisponible();
  if (limite === "limitee") {
    return reponseLimiteConnexion();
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
      // Anti-enumeration : l'ecran recoit la meme reponse qu'un envoi reussi.
      // Le journal serveur, lui, garde la trace du refus pour diagnostiquer
      // une adresse ajoutee au registre sans compte de connexion.
      console.info("[mgs-admin] Demande de lien non delivree (adresse non autorisee ou compte absent).", {
        motif: erreurFonction?.error ?? "refus",
      });
      return NextResponse.json(
        { ok: true },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    console.error("[mgs-admin] Envoi du lien impossible.", {
      code: codeErreurJournal(error),
    });
    return NextResponse.json(
      { error: "Le lien de connexion n’a pas pu être envoyé." },
      { status: 503 },
    );
  }
  if (!data?.ok) {
    console.error("[mgs-admin] Le service d'envoi n'a pas confirmé le message.");
    return NextResponse.json({ error: "Le lien de connexion n’a pas pu être envoyé." }, { status: 503 });
  }

  // L'envoi a abouti. On ne remet volontairement pas le compteur de cette
  // adresse a zero : « le message est parti » n'est pas une authentification.
  // Un attaquant qui demanderait des liens en boucle pour l'adresse d'un
  // administrateur remettrait lui-meme le compteur a zero a chaque envoi
  // reussi, et la limite par adresse ne servirait plus a rien. La remise a zero
  // n'a lieu qu'apres une verification du lien reussie
  // (`/api/admin/session`).

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

function codeErreurJournal(erreur: unknown): string | undefined {
  if (!erreur || typeof erreur !== "object" || !("code" in erreur)) return undefined;
  const code = (erreur as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,32}$/.test(code) ? code : undefined;
}
