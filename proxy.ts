import { NextResponse, type NextRequest } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { ENTETE_CSP, ENTETE_NONCE, creerNonce, politiqueDeSecurite } from "@/lib/csp";

/**
 * Deux defenses avant la route, chacune sur son perimetre.
 *
 * ---------------------------------------------------------------------------
 * 1. L'ORIGINE DES MUTATIONS DE LA CONSOLE
 * ---------------------------------------------------------------------------
 * Lire la session demande un client Supabase et des cookies signes par la
 * bibliotheque : c'est le travail des routes, et une reimplementation ici
 * divergerait de la garde — c'est exactement le defaut que la garde unique doit
 * empecher. Ce controle ne s'authentifie donc pas.
 *
 * Ce qu'il apporte, et que la seule garde n'apporterait pas : les trois routes
 * de la console qui ne passent pas par `requirePlatformAdmin` — `/session`,
 * `/connexion` et `/deconnexion` — sont des `POST`, donc des mutations, et
 * aucune d'elles ne peut etre protegee de l'interieur. Ici, elles sont
 * filtrees comme les autres, sans qu'un editeur de route ait a s'en souvenir.
 *
 * La regle elle-meme est celle de `lib/admin-origines.ts`, importee et non
 * reecrite : une seule definition, deux points d'application.
 *
 * ---------------------------------------------------------------------------
 * 2. LA CSP A NONCE DES DOCUMENTS
 * ---------------------------------------------------------------------------
 * Une injection de script agit avec la session de l'administrateur ; la seule
 * confirmation recente ne la couvre pas pendant ses cinq minutes de validite.
 * La politique vit dans `lib/csp.ts` parce qu'elle est pure et testable. Ici on
 * ne fait que la poser, deux fois :
 *
 *   - sur la REQUETE, pour que Next.js extraie le nonce et l'attache a ses
 *     propres scripts pendant le rendu ;
 *   - sur la REPONSE, pour que le navigateur l'applique.
 *
 * `app/layout.tsx` lit le meme `x-nonce` pour le script inline du theme, que
 * Next.js ne peut pas noncer a notre place. Le rendu des pages devient donc
 * dynamique : c'est la contrepartie documentee du nonce, et elle est acceptee
 * ici parce que la console est deja personnalisee par session.
 *
 * Les reponses JSON n'ont pas de script : la CSP ne leur est pas posee.
 *
 * ---------------------------------------------------------------------------
 * `proxy.ts`, ET NON `middleware.ts`
 * ---------------------------------------------------------------------------
 * Next.js 16 a deprecie la convention `middleware` pour `proxy`. Le
 * comportement est identique et le renommage se resume a renommer le fichier et
 * l'export — ce qui est fait ici. Le garder aurait produit un avertissement a
 * chaque build, puis une erreur a la prochaine version majeure, pour un
 * controle de securite qui, lui, n'evolue pas.
 *
 * Ce fichier se nomme `proxy.ts` et exporte `proxy` : c'est la convention du
 * framework, a ne pas confondre avec la garde d'acces `requirePlatformAdmin()`
 * de `lib/platform-admin-auth.ts`, qui est seule habilitee a dire ce que
 * quelqu'un a le droit de faire.
 */
export function proxy(request: NextRequest) {
  const chemin = request.nextUrl.pathname;

  if (chemin.startsWith("/api/admin")) {
    const origine = verifierOrigineMutation(request);
    if (!origine.autorise) return reponseOrigineRefusee(origine.motif);
    return NextResponse.next();
  }

  if (chemin.startsWith("/api/")) return NextResponse.next();

  const nonce = creerNonce();
  const politique = politiqueDeSecurite(nonce);

  const entetesRequete = new Headers(request.headers);
  entetesRequete.set(ENTETE_NONCE, nonce);
  entetesRequete.set(ENTETE_CSP, politique);

  const reponse = NextResponse.next({ request: { headers: entetesRequete } });
  reponse.headers.set(ENTETE_CSP, politique);
  return reponse;
}

export const config = {
  matcher: [
    // Les mutations de la console : le controle d'origine ne s'applique qu'a
    // elles, et une reponse JSON n'a pas besoin de CSP.
    "/api/admin/:path*",
    // Les documents HTML. Les assets, les images et les fichiers publics n'ont
    // pas de script a noncer : les faire passer par le proxy ajouterait un cout
    // sans gain. Les prefetchs sont exclus, comme le recommande Next.js.
    {
      source: "/((?!api/|_next/static|_next/image|images/|favicon.ico|icon.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
