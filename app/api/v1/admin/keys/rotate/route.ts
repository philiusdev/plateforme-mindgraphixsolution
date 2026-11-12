import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { rotateApiKey } from "@/lib/key-rotation/scheduler";

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  const keyId = body.keyId;

  if (!keyId) {
    return NextResponse.json({ error: "keyId requis." }, { status: 400 });
  }

  const result = await rotateApiKey(auth.supabase, keyId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? "Échec de la rotation." }, { status: 503 });
  }

  return NextResponse.json(
    {
      ok: true,
      message: "Rotation de clé initiée.",
      newKey: result.newKey,
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
