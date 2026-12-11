import { NextResponse } from "next/server";

import { appelMgs } from "@/lib/mgs-api/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JETON_MAGIQUE = /^[A-Za-z0-9_-]{32,256}$/;

/**
 * Relais des liens de connexion MGS vers un site client deja enregistre.
 *
 * Le site de destination est resolu par son UUID aupres de mgs
 * (`GET /v1/public/sites/:siteId/resolution`, adresse HTTPS et espace
 * actif uniquement), jamais pris dans une URL libre. Les liens emis par
 * MGS transportent un jeton magique Better Auth, que le callback du site
 * echange dans le navigateur d'origine.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const siteId = url.searchParams.get("site_id");
  if (!siteId || !UUID.test(siteId)) {
    return NextResponse.json({ error: "Site de connexion invalide." }, { status: 400 });
  }

  let reponse;
  try {
    reponse = await appelMgs(`/v1/public/sites/${encodeURIComponent(siteId)}/resolution`);
  } catch {
    return NextResponse.json({ error: "Connexion momentanément indisponible." }, { status: 503 });
  }
  if (reponse.status === 404) {
    return NextResponse.json({ error: "Site introuvable ou sans adresse publique." }, { status: 404 });
  }
  if (!reponse.ok) {
    return NextResponse.json({ error: "Connexion momentanément indisponible." }, { status: 503 });
  }
  const corps = (await reponse.json().catch(() => null)) as { url?: unknown } | null;

  let origin: URL;
  try {
    origin = new URL(typeof corps?.url === "string" ? corps.url : "");
  } catch {
    return NextResponse.json({ error: "Adresse du site invalide." }, { status: 409 });
  }
  if (origin.protocol !== "https:" || origin.username || origin.password) {
    return NextResponse.json({ error: "Le site doit utiliser une adresse HTTPS valide." }, { status: 409 });
  }

  const destination = new URL("/auth/callback", origin.origin);
  const token = url.searchParams.get("token");
  if (token && JETON_MAGIQUE.test(token)) {
    destination.searchParams.set("token", token);
    destination.searchParams.set("next", "/admin");
  } else {
    destination.pathname = "/connexion";
    destination.searchParams.set("error", "auth_callback");
  }

  return NextResponse.redirect(destination, {
    headers: {
      "cache-control": "no-store, private",
      "referrer-policy": "no-referrer",
    },
  });
}
