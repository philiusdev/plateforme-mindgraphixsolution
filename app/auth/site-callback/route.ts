import { NextResponse } from "next/server";

import { getAdminClient } from "@/lib/supabase-admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Relais des liens Auth vers un site client deja enregistre.
 *
 * Supabase n'accepte qu'une liste finie d'URL de retour pour le projet partage.
 * Le gabarit demande donc toujours le lien a cette URL MGS fixe. Le site de
 * destination est retrouve dans la base par son UUID, jamais pris dans une URL
 * libre; le code PKCE revient ensuite dans le navigateur du site qui detient le
 * cookie de verification.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const siteId = url.searchParams.get("site_id");
  if (!siteId || !UUID.test(siteId)) {
    return NextResponse.json({ error: "Site de connexion invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const { data: site, error } = await admin
    .from("sites")
    .select("url,tenant:tenants(status)")
    .eq("id", siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-site-auth-callback] Cannot resolve registered site.", error.message);
    return NextResponse.json({ error: "Connexion momentanément indisponible." }, { status: 503 });
  }
  const tenant = Array.isArray(site?.tenant) ? site.tenant[0] : site?.tenant;
  if (!site?.url || !tenant || tenant.status !== "active") {
    return NextResponse.json({ error: "Site introuvable ou sans adresse publique." }, { status: 404 });
  }

  let origin: URL;
  try {
    origin = new URL(site.url);
  } catch {
    return NextResponse.json({ error: "Adresse du site invalide." }, { status: 409 });
  }
  if (origin.protocol !== "https:" || origin.username || origin.password) {
    return NextResponse.json({ error: "Le site doit utiliser une adresse HTTPS valide." }, { status: 409 });
  }

  const destination = new URL("/auth/callback", origin.origin);
  const code = url.searchParams.get("code");
  if (code && code.length <= 4096) {
    destination.searchParams.set("code", code);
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
