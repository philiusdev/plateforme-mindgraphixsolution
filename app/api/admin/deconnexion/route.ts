import { NextResponse } from "next/server";

import { cookieReauthentificationNom } from "@/lib/admin-step-up";
import { NOM_COOKIE_ACTIVITE, optionsCookieActivite } from "@/lib/admin-session-idle";
import { creerClientServeur } from "@/lib/supabase/server";

/**
 * Deconnexion de l'espace administrateur.
 *
 * Elle passe par le serveur parce que la session vit dans un cookie
 * `httpOnly` : le client navigateur ne peut pas l'atteindre. `signOut` invalide
 * la session aupres de Supabase et fait disparaitre les cookies ; sans cela, un
 * cookie vole sur le poste resterait valable.
 *
 * On invalide la session aupres de Supabase, pas seulement le cookie : un cookie
 * copie avant la deconnexion doit cesser de fonctionner.
 */
export async function POST() {
  try {
    const supabase = await creerClientServeur();
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error("[mgs-admin] Déconnexion non confirmée par Supabase.");
      return NextResponse.json(
        { ok: false, error: "La déconnexion n’a pas pu être confirmée. Réessayez." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  } catch (erreur) {
    console.error("[mgs-admin] Échec de la déconnexion.", {
      code: erreur && typeof erreur === "object" && "code" in erreur &&
        typeof erreur.code === "string" && /^[A-Z0-9_-]{1,32}$/.test(erreur.code)
        ? erreur.code
        : undefined,
    });
    return NextResponse.json(
      { ok: false, error: "La déconnexion n’a pas abouti. Vérifiez votre connexion puis réessayez." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const reponse = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  // La deconnexion efface aussi les donnees que le navigateur a pu conserver :
  // caches de la console, cookies de session, stockage local (theme, derniere
  // adresse). Sur un poste partage, le depart d'un administrateur ne doit pas
  // laisser le precedent retrouver un ecran ou une reponse en cache.
  reponse.headers.set("Clear-Site-Data", '"cache", "cookies", "storage"');
  reponse.cookies.set(cookieReauthentificationNom(), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  // `Clear-Site-Data` est ignore par certains navigateurs ; l'echeance
  // d'inactivite est donc aussi effacee explicitement.
  reponse.cookies.set(NOM_COOKIE_ACTIVITE, "", { ...optionsCookieActivite(), maxAge: 0 });
  return reponse;
}
