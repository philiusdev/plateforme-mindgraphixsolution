import { NextResponse } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { appelMgs, entetesRelayes, recopierCookies } from "@/lib/mgs-api/server";

/**
 * Deconnexion de la console.
 *
 * La session Better Auth est revoquee par `mgs-vps`, qui efface ses cookies.
 * `Clear-Site-Data` reste pose ici : il nettoie aussi les cookies de l'ancien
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
  return NextResponse.json({ ok: true }, { headers: entetes });
}
