import { NextResponse } from "next/server";

import {
  consommerLimite,
  PROFIL_MODEREE,
  PROFIL_STRICT,
  type DecisionLimite,
  type ProfilLimite,
} from "./rate-limit-admin.ts";

/**
 * Pont HTTP vers `lib/rate-limit-admin.ts` : les routes d'administration
 * passent leur email de session et leur requete, le module pur fait le
 * comptage, et ce fichier rend le refus pret a renvoyer.
 *
 * Deux profils : `stricte` pour les verifications de secret (code personnel,
 * TOTP), `moderee` pour tout le reste de la console. Aucun des deux ne sait
 * si le compte existe : les cles sont hachees dans le module pur.
 */

export { PROFIL_MODEREE, PROFIL_STRICT };

/**
 * Adresse IP de l'appelant, telle que le proxy la presente.
 *
 * Vercel renseigne `x-vercel-forwarded-for` ; les autres proxies utilisent
 * `x-forwarded-for`, puis `x-real-ip`. Une valeur absente donne une cle
 * commune a tous les appels sans IP : le compteur par IP devient alors plus
 * severe, jamais plus permissif. La premiere valeur d'une liste est la seule
 * qui designe le client reel.
 */
export function adresseIpRequete(request: Request): string {
  const entete = request.headers.get("x-vercel-forwarded-for")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip")
    ?? "inconnue";
  return entete.split(",")[0]?.trim() || "inconnue";
}

export function reponseLimiteAdmin(decision: DecisionLimite): NextResponse | null {
  if (decision.autorisee) return null;
  const retry = decision.retryAfterSecondes ?? 60;
  return NextResponse.json(
    { error: "Trop de requêtes. Réessayez dans quelques instants." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store, private",
        "Retry-After": String(retry),
      },
    },
  );
}

/**
 * Consomme un jeton sur le double compteur compte + IP et rend `null` quand
 * la requete est admise, ou la reponse 429 toute faite.
 */
export function verifierLimiteAdmin(
  profil: ProfilLimite,
  bucket: string,
  request: Request,
  email: string,
): NextResponse | null {
  const decision = consommerLimite(profil, bucket, email, adresseIpRequete(request));
  return reponseLimiteAdmin(decision);
}
