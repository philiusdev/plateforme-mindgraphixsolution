import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";

/** L'historique des sauvegardes globales n'est pas lisible depuis une cle de site. */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json(
    { error: "Les sauvegardes globales sont réservées à la plateforme." },
    { status: 403 },
  );
}
