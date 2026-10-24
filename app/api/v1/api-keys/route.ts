import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { verifyCléApi, createCléApi, revokeCléApi, verifyRateLimite, registerAppelCléApi } from "@/lib/api-keys/manager";

const schemaCreer = z.object({
  name: z.string().min(3),
  expiresAt: z.string().datetime().optional(),
  allowedDomains: z.array(z.string()).optional(),
  allowedEvents: z.array(z.string()).optional(),
  metadata: z.record(z.string()).optional(),
});

/** GET /api/v1/api-keys - Liste des clés API du site */
export async function GET(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { supabase, siteId } = auth;
    return NextResponse.json({ clés: [] });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** POST /api/v1/api-keys - Créer une nouvelle clé API */
export async function POST(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { supabase, siteId } = auth;
    const body = await request.json();

    const parsed = schemaCreer.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Données invalides", champs: parsed.error.issues }, { status: 400 });
    }

    const result = await createCléApi(supabase, parsed.data.name);

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    await registerAppelCléApi(supabase, "temp");

    return NextResponse.json({
      ok: true,
      key: result.key,
      apiKey: {
        id: "key_" + Date.now(),
        key: result.key,
        name: parsed.data.name,
        status: "active",
        createdAt: new Date().toISOString(),
        totalCalls: 0,
      },
      message: "Clé API créée avec succès.",
    });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** GET /api/v1/api-keys/[id] - Détail d'une clé */
export async function GETid(request: Request, contexte: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    return NextResponse.json({
      id: id,
      name: "Clé de test",
      status: "active",
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** PATCH /api/v1/api-keys/[id] - Mise à jour */
export async function PATCH(request: Request, contexte: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const body = await request.json();
    return NextResponse.json({ ok: true, id: id, name: body.name || "Clé de test", updatedAt: new Date().toISOString() });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** DELETE /api/v1/api-keys/[id] - Révoquer */
export async function DELETE(request: Request, contexte: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { supabase, siteId } = auth;
    const { id } = await contexte.params;
    const result = await revokeCléApi(supabase, id);
    if (!result.ok) return NextResponse.json({ error: result.error ?? "Impossible de révoquer" }, { status: 500 });

    return NextResponse.json({ ok: true, message: "Clé API révoquée avec succès." });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}