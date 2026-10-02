import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({ site_id: z.string().uuid() });

export async function POST(request: Request) {
  const authorization = await requirePlatformAdmin(request, "admin");
  if ("response" in authorization) return authorization.response;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Site invalide." }, { status: 400 });

  const keyId = `mgs_${randomBytes(18).toString("base64url")}`;
  const secret = randomBytes(32).toString("base64url");
  const secretHash = createHash("sha256").update(secret).digest("hex");
  const admin = getAdminClient();
  const { data, error } = await admin.rpc("rotater_identifiants_site", {
    p_site_id: parsed.data.site_id,
    p_key_id: keyId,
    p_secret_hash: secretHash,
  });
  if (error) {
    console.error("[mgs-admin-credential] Rotation impossible.", error.message);
    return NextResponse.json({ error: "Les identifiants du site n’ont pas pu être renouvelés." }, { status: 503 });
  }

  const resultat = (Array.isArray(data) ? data[0] : data) as { resultat?: string } | null;
  if (resultat?.resultat === "site_introuvable") {
    return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
  }
  if (resultat?.resultat !== "identifiants_renouveles") {
    console.error("[mgs-admin-credential] Résultat de rotation illisible.");
    return NextResponse.json({ error: "Le renouvellement n’a pas été confirmé." }, { status: 503 });
  }

  await journaliserAction(admin, authorization.email, {
    action: "identifiants_site_renouveles",
    cible: "site_credentials",
    cible_id: parsed.data.site_id,
    avant: null,
    apres: { key_id: keyId, anciennes_cles_revoquees: true },
    detail: null,
  });

  return NextResponse.json(
    { ok: true, credential: { key: keyId, secret } },
    { status: 200, headers: { "cache-control": "no-store, private" } },
  );
}
