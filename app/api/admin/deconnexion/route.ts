import { NextResponse } from "next/server";

import { NOM_COOKIE_ACTIVITE } from "@/lib/admin-session-idle";
import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { appelMgs, entetesRelayes, recopierCookies } from "@/lib/mgs-api/server";

/**
 * Deconnexion de la console.
 *
 * La session Better Auth est revoquee par `mgs-vps`, qui efface ses cookies.
 * Le cookie d'activite de la console est en outre supprime explicitement ici :
 * `Clear-Site-Data` ne garantit pas son retrait sur tous les navigateurs.
 * `Clear-Site-Data` reste pose : il nettoie aussi les cookies de l'ancien
 * parcours Supabase qui pourraient trainer sur un poste deja connecte.
 */
export async function POST(request: Request) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const entetes = new Headers();
  try {
    const entetesRequete = entetesRelayes(request.headers);
    // Aucun corps n'est envoye : un content-type JSON sans corps ferait
    // echouer le parseur de Fastify.
    entetesRequete.delete("content-type");
    const resultat = await appelMgs("/v1/admin/deconnexion", {
      method: "POST",
      headers: entetesRequete,
    });
    recopierCookies(resultat.headers, entetes);
  } catch {
    // Une session deja expiree ne doit pas bloquer la sortie.
    console.info("[mgs-admin] Deconnexion sans API joignable.");
  }

  entetes.set("Clear-Site-Data", '"cache", "cookies", "storage"');
  entetes.set("Cache-Control", "no-store");
  const reponse = NextResponse.json({ ok: true }, { headers: entetes });
  reponse.cookies.delete(NOM_COOKIE_ACTIVITE);
  return reponse;
}
