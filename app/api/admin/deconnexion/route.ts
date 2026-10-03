import { NextResponse } from "next/server";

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
      console.error("[mgs-admin] Deconnexion non confirmee par Supabase.", error);
      return NextResponse.json(
        { ok: false, error: "La déconnexion n’a pas pu être confirmée. Réessayez." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  } catch (erreur) {
    console.error("[mgs-admin] Echec de la deconnexion.", erreur);
    return NextResponse.json(
      { ok: false, error: "La déconnexion n’a pas abouti. Vérifiez votre connexion puis réessayez." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
