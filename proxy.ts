import { NextResponse, type NextRequest } from "next/server";

import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";

/**
 * Controle d'origine des mutations de la console, avant la route.
 *
 * Son role est volontairement le seul qu'il annonce, et il tient en trois
 * lignes parce qu'il n'a pas d'autre travail : il ne s'authentifie pas. Lire la
 * session demande un client Supabase et des cookies signes par la bibliotheque,
 * c'est le travail des routes, et une reimplementation ici divergerait de la
 * garde — c'est exactement le defaut que la garde unique doit empecher.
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
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  return NextResponse.next();
}

export const config = {
  // `/api/admin` et tout ce qui descend, et rien d'autre : une console d'admin
  // ne protege que ses propres mutations, et un `matcher` large finirait par
  // bloquer les fichiers statiques ou le site vitrine.
  matcher: ["/api/admin/:path*"],
};