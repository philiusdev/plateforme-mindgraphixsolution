import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { renouvelerIdentifiantsSite } from "@/lib/site-credentials";

const schema = z.object({ site_id: z.string().uuid() });

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.credentials.manage");
  if ("response" in authorization) return authorization.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site invalide." }, { status: 400 });

  const admin = getAdminClient();
  const rotation = await renouvelerIdentifiantsSite(admin, parsed.data.site_id);
  if (!rotation.ok) {
    if (rotation.raison === "site_introuvable") {
      return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
    }
    return NextResponse.json({ error: "Les identifiants du site n’ont pas pu être renouvelés." }, { status: 503 });
  }

  await journaliserAction(admin, authorization.email, {
    action: "identifiants_site_renouveles",
    cible: "site_credentials",
    cible_id: parsed.data.site_id,
    avant: null,
    apres: { key_id: rotation.key, anciennes_cles_revoquees: true },
    detail: null,
  });

  return NextResponse.json(
    { ok: true, credential: { key: rotation.key, secret: rotation.secret } },
    { status: 200, headers: { "cache-control": "no-store, private" } },
  );
}