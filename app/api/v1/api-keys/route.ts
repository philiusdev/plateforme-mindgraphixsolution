import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { createCléApi } from "@/lib/api-keys/manager";

const schemaCreer = z.object({
  name: z.string().min(3),
  expiresAt: z.string().datetime().optional(),
  allowedDomains: z.array(z.string()).optional(),
  allowedEvents: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
});

/** GET /api/v1/api-keys - Liste des clés API du site */
export async function GET(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    return NextResponse.json({ clés: [] }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** POST /api/v1/api-keys - Créer une nouvelle clé API */
export async function POST(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { supabase } = auth;
    const body = await request.json();

    const parsed = schemaCreer.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Données invalides", champs: parsed.error.issues }, { status: 400 });
    }

    const result = await createCléApi(supabase, parsed.data.name);

    if (!result.ok || !result.key) {
      return NextResponse.json({ error: result.error ?? "La création de clé API est indisponible." }, { status: 503 });
    }

    // La clé en clair n'est affichée qu'une seule fois à la création.
    return NextResponse.json(
      { ok: true, key: result.key, message: "Clé API créée avec succès." },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}