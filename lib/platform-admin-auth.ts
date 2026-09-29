import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import { creerClientServeur } from "@/lib/supabase/server";

/**
 * Verifie une adresse contre le registre des administrateurs.
 *
 * `supabase` doit etre un client dont les requetes partent avec le jeton de
 * l'utilisateur : la politique RLS du registre n'autorise `authenticated`, et
 * la cle anonyme seule ne verrait aucune ligne.
 *
 * `MGS_ADMIN_EMAIL` reste accepte comme secours, afin qu'un registre vide ou
 * errone ne puisse jamais bloquer l'administrateur en service.
 */
export async function estAdministrateurPlateforme(
  supabase: SupabaseClient,
  email: string | null | undefined,
): Promise<boolean> {
  const adresse = email?.trim().toLowerCase();
  if (!adresse) return false;
  if (adresse === process.env.MGS_ADMIN_EMAIL?.trim().toLowerCase()) return true;

  const { data, error } = await supabase
    .from("platform_admins")
    .select("email")
    .eq("email", adresse)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/** Configuration Supabase du deploiement, ou `null` si elle manque. */
function configuration() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && cleAnonyme ? { url, cleAnonyme } : null;
}

/**
 * Retrouve la session de la personne connectee.
 *
 * Deux sources, dans cet ordre :
 *
 *  1. Le cookie `httpOnly` pose par `/api/admin/session`. C'est la source
 *     normale, celle du tableau de bord. Le cookie n'est pas lisible en
 *     JavaScript : une faille XSS ne peut pas voler la session.
 *  2. L'en-tete `Authorization: Bearer`, pour les appels d'API faits depuis un
 *     script ou un autre poste.
 *
 * Les deux ne doivent pas pouvoir diverger : c'etait precisement le probleme
 * quand la page lisait le cookie et l'API le seul en-tete Bearer — l'ecran
 * pouvait s'afficher alors que toutes les requetes etaient refusees.
 */
async function sessionDeLaRequete(request: Request): Promise<{
  supabase: SupabaseClient;
  email: string | null;
}> {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const config = configuration();
  if (!config) throw new Error("configuration absente");

  if (token) {
    const supabase = createClient(config.url, config.cleAnonyme, {
      auth: { autoRefreshToken: false, persistSession: false },
      // La cle anonyme ne suffit pas : sans cet en-tete, la lecture du registre
      // partirait en role `anon` et la politique RLS, reservee a
      // `authenticated`, renverrait zero ligne.
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data } = await supabase.auth.getUser(token);
    return { supabase, email: data.user?.email ?? null };
  }

  // Le client serveur lit les cookies de la requete et renvoie le jeton dans
  // l'en-tete de chaque appel : la RLS voit bien `authenticated`.
  const supabase = await creerClientServeur();
  const { data } = await supabase.auth.getUser();
  return { supabase, email: data.user?.email ?? null };
}

/**
 * Garde d'acces administrateur de la plateforme.
 *
 * La source de verite est `public.platform_admins`, et non une variable
 * d'environnement : c'est le meme registre que celui que consultent les
 * politiques RLS de FasoMode et Royal Shop. Une seule adresse pilote donc
 * tous les espaces, et un administrateur ajoute une fois l'est partout.
 */
export async function requirePlatformAdmin(request: Request) {
  if (!configuration()) {
    return {
      response: NextResponse.json({ error: "L’accès administrateur n’est pas configuré." }, { status: 503 }),
    } as const;
  }

  let session: { supabase: SupabaseClient; email: string | null };
  try {
    session = await sessionDeLaRequete(request);
  } catch (erreur) {
    console.error("[mgs-admin] Session illisible.", erreur);
    return {
      response: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    } as const;
  }

  if (!session.email) {
    return {
      response: NextResponse.json({ error: "Connexion requise." }, { status: 401 }),
    } as const;
  }

  let autorise: boolean;
  try {
    autorise = await estAdministrateurPlateforme(session.supabase, session.email);
  } catch (erreur) {
    console.error("[mgs-admin] Lecture du registre impossible.", erreur);
    return {
      response: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    } as const;
  }
  if (!autorise) {
    return {
      response: NextResponse.json({ error: "Accès réservé à l’administrateur principal." }, { status: 403 }),
    } as const;
  }

  return { email: session.email.trim().toLowerCase() } as const;
}
