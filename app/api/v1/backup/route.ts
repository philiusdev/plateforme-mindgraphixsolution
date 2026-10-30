import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";

const MESSAGE_PLATEFORME =
  "Les sauvegardes globales sont réservées à la plateforme.";

/**
 * API de sauvegarde globale.
 *
 * La table `backups` ne porte aucune colonne de site et le job exporte toutes
 * les tables de la plateforme. Une cle de site ne peut donc ni declencher cette
 * operation ni lire son historique.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json({ error: MESSAGE_PLATEFORME }, { status: 403 });
}

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json({ error: MESSAGE_PLATEFORME }, { status: 403 });
}
