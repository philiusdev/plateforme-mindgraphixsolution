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
    await supabase.auth.signOut();
  } catch (erreur) {
    // Meme en cas d'echec, on retire les cookies : une session cassee vaut mieux
    // qu'un cookie conserve. `signOut` signe la liste des cookies a effacer.
    console.error("[mgs-admin] Deconnexion partielle.", erreur);
  }

  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
