import { NextResponse } from "next/server";

import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Verification immediate du code personnel, sans action a cote.
 *
 * L'editeur de code demande le code a l'ouverture et le conserve en memoire
 * pour les ecritures de la session : il a donc besoin d'un verdict des
 * l'ouverture, pas d'une disparition silencieuse suivie d'un refus a la
 * premiere ecriture. Ce relais ne fait qu'appeler la garde partagee, qui
 * poste vers la verification existante de `mgs-vps` : aucun nouvel endpoint
 * cote API, aucun compteur reimplemente ici, et le refus du serveur (code
 * incorrect ou verrouillage) reste souverain tel quel.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const refus = await exigerCodePersonnel(request, authorization.email);
  if (refus) return refus;

  return NextResponse.json(
    { ok: true },
    { headers: { "cache-control": "no-store, private" } },
  );
}
