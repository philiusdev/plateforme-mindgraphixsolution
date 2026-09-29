import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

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

/**
 * Garde d'acces administrateur de la plateforme.
 *
 * La source de verite est `public.platform_admins`, et non une variable
 * d'environnement : c'est le meme registre que celui que consultent les
 * politiques RLS de FasoMode et Royal Shop. Une seule adresse pilote donc
 * tous les espaces, et un administrateur ajoute une fois l'est partout.
 */
export async function requirePlatformAdmin(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!url || !anonKey) {
    return {
      response: NextResponse.json({ error: "L’accès administrateur n’est pas configuré." }, { status: 503 }),
    } as const;
  }
  if (!token) {
    return {
      response: NextResponse.json({ error: "Connexion requise." }, { status: 401 }),
    } as const;
  }

  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    // La cle anonyme ne suffit pas : sans cet en-tete, la lecture du registre
    // partirait en role `anon` et la politique RLS, reservee a
    // `authenticated`, renverrait zero ligne. On fait donc circuler le jeton
    // de l'utilisateur pour que PostgREST le reconnaisse comme lui.
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Session invalide. Reconnectez-vous." }, { status: 401 }),
    } as const;
  }

  const email = user.email?.trim().toLowerCase();
  if (!email) {
    return {
      response: NextResponse.json({ error: "Session invalide. Reconnectez-vous." }, { status: 401 }),
    } as const;
  }

  let autorise: boolean;
  try {
    autorise = await estAdministrateurPlateforme(supabase, email);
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

  return { email } as const;
}
