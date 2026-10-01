import { NextResponse } from "next/server";

/**
 * Verification d'origine des requetes mutantes de la console.
 *
 * Pourquoi c'est une brique a part entiere : la session de l'administrateur
 * vit dans un cookie `SameSite=Lax`, donc le navigateur n'envoie pas ce cookie
 * a un site tiers sur un `POST` — c'est vrai aujourd'hui, et c'est une
 * propriete du navigateur, pas une regle de la plateforme. Une seule navigation
 * de premier niveau, un formulaire tiers, ou une relecture du cookie
 * suffiraient a faire tomber ce verrou sans que rien dans ce depot ne le
 * signale. La regle d'origine, elle, est ecrite ici, cote serveur, et ne
 * depend d'aucun reglage ailleurs.
 *
 * C'est la meme regle que celle que Next.js applique aux Server Actions :
 * l'en-tete `Origin` doit designer le meme hote que la requete. Elle est
 * appliquee a deux endroits — la garde des routes et le `middleware.ts` — donc
 * elle est ecrite une seule fois, ici.
 *
 * Ce qui n'est pas couvert, et doit le rester : les requetes de lecture. Un
 * `GET` ne doit jamais modifier d'etat, sinon une navigation ordinaire
 * deployerait la mutation et rien ici ne pourrait la voir. Une mutation sur
 * `GET` est donc un bug de conception, pas un cas a traiter ici.
 *
 * Le module ne lit ni cookie ni base : il ne repond qu'a une question
 * protocolaire, ce qui le rend verifiable sans session ni Supabase.
 */

/** Les methodes qui changent d'etat : les seules qu'un site tiers peut usurper. */
export const METHODES_MUTANTES = ["POST", "PUT", "PATCH", "DELETE"] as const;

/** Ce qui a fait refusee la requete, pour le journal serveur. */
export type MotifRefusOrigine = "origine-absente" | "origine-etrangere" | "hote-absent";

export type VerdictOrigine =
  | { readonly autorise: true }
  | { readonly autorise: false; readonly motif: MotifRefusOrigine };

/**
 * Verdict d'origine d'une requete.
 *
 * `Origin` absent est refuse : les navigateurs envoient cet en-tete sur toutes
 * les requetes mutantes depuis des annees, y compris sur une requete de meme
 * origine. Son absence designe donc un client qui n'est pas un navigateur —
 * `curl`, un script, une integration. Refuser par defaut est le choix le moins
 * permissif et le seul qui ne laisse pas passer une mutation muette ; une
 * exception par client se negociera quand un appel hors navigateur existera
 * reellement, avec un secret et non avec une simple absence d'en-tete.
 */
export function verifierOrigineMutation(request: Request): VerdictOrigine {
  if (!estMutante(request.method)) return { autorise: true };

  const origine = request.headers.get("origin")?.trim();
  // Une origine « null » — iframe sandboxee, `data:` — n'a pas d'hote : elle
  // passe par le meme refus qu'une origine etrangere.
  if (!origine) return { autorise: false, motif: "origine-absente" };

  const hotes = hotesDeLaRequete(request);
  if (!hotes.length) return { autorise: false, motif: "hote-absent" };

  let hoteOrigine: string;
  try {
    hoteOrigine = new URL(origine).host.toLowerCase();
  } catch {
    return { autorise: false, motif: "origine-etrangere" };
  }

  return hotes.includes(hoteOrigine) ? { autorise: true } : { autorise: false, motif: "origine-etrangere" };
}

/**
 * Refus 403 commun a tous les cas, avec la trace du motif cote serveur.
 *
 * Un seul message pour l'origine absente et pour l'origine etrangere : le
 * navigateur d'un attaquant n'a rien a apprendre de la difference.
 */
export function reponseOrigineRefusee(motif: MotifRefusOrigine): NextResponse {
  console.warn("[mgs-admin] Mutation refusee, origine non fiable :", motif);
  return NextResponse.json({ error: "Origine non fiable : requête refusée." }, { status: 403 });
}

function estMutante(methode: string): boolean {
  return (METHODES_MUTANTES as readonly string[]).includes(methode.toUpperCase());
}

/**
 * Hotes acceptes pour la requete, dans l'ordre de confiance.
 *
 * `x-forwarded-host` passe en premier parce que c'est lui que Vercel renseigne :
 * c'est l'hote que le navigateur a adresse, donc le seul qui fasse autorite.
 * `host` reste dans la liste parce qu'un deploiement local, un conteneur ou un
 * test ne passent pas par ce reverse proxy. Aucun des deux n'est forgeable par
 * un site tiers : les deux sont poses par le proxy, et un navigateur ne peut
 * pas ajouter un en-tete personalise a une requete intersite sans passer par
 * une preflight CORS que la plateforme n'accorde jamais.
 *
 * Une liste a valeurs possibles separees par des virgules (`X-Forwarded-Host:
 * a.example, b.example`) est ramenee a sa premiere valeur, la seule qui soit
 * le client reel.
 */
function hotesDeLaRequete(request: Request): string[] {
  return [request.headers.get("x-forwarded-host"), request.headers.get("host")]
    .flatMap((valeur) => (valeur ?? "").split(","))
    .map((valeur) => normaliserHote(valeur))
    .filter(Boolean);
}

/**
 * Minuscules et port par defaut retire.
 *
 * Un navigateur n'ecrit jamais `:443` dans `Host` sur une origine HTTPS, mais un
 * proxy peut l'ajouter, et refuser un client parce qu'il ecrit l'equivalent de
 * l'hote qu'il a bien adresse est un 403 que personne ne saurait expliquer.
 */
function normaliserHote(valeur: string): string {
  const texte = valeur.trim().toLowerCase();
  if (!texte) return "";
  try {
    return new URL(`https://${texte}`).host.toLowerCase();
  } catch {
    return texte;
  }
}
