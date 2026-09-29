import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Client Supabase cote serveur, adosse aux cookies de la requete.
 *
 * Pourquoi un client partage : le tableau de bord lit sa session depuis un
 * Server Component, et `/api/admin` la relit depuis une route. Les deux doivent
 * voir la meme session, sinon l'ecran affiche une chose et l'API en autorise une
 * autre.
 *
 * `httpOnly` est force sur le cookie de session Supabase (prefixe `sb-`) :
 * `@supabase/ssr` l'ecrit sans, alors que rien ici n'a besoin que le
 * navigateur y lise. Seuls le serveur et les Server Components y accedent.
 */
export async function creerClientServeur() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !cleAnonyme) {
    throw new Error("Configuration Supabase absente (NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY).");
  }

  const cookieStore = await cookies();

  return createServerClient(url, cleAnonyme, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesAPoser: { name: string; value: string; options: CookieOptions }[]) {
        try {
          for (const cookie of cookiesAPoser) {
            cookieStore.set(
              cookie.name,
              cookie.value,
              cookie.name.startsWith("sb-") ? { ...cookie.options, httpOnly: true } : cookie.options,
            );
          }
        } catch {
          // Un Server Component ne peut pas ecrire de cookie : Next leve une
          // exception. C'est sans consequence ici — `/api/admin/session` est une
          // route et reussit a poser les cookies. Le verrou interne de
          // `@supabase/ssr` empeche de toute facon un refresh d'ecrire pendant
          // un rendu, donc rien n'est perdu quand l'ecriture echoue.
        }
      },
    },
  });
}
