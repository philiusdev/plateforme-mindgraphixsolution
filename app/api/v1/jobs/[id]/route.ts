import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { rejouerJobEchec, type Job } from "@/lib/jobs/queue";

const schemaRejouer = z.object({
  confirmer: z.literal(true),
});

/**
 * Détail et actions sur un job spécifique.
 *
 * GET    : retourne le détail d'un job (par ID)
 * POST   : rejoue un job en échec (body: { confirmer: true })
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase } = auth;

  const { data, error } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Job introuvable." }, { status: 404 });
  }

  return NextResponse.json({ job: data as unknown as Job });
}

export async function POST(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase } = auth;

  const parsed = schemaRejouer.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !parsed.data.confirmer) {
    return NextResponse.json(
      { error: "Confirmation requise. Envoyez { confirmer: true }." },
      { status: 400 },
    );
  }

  const { ok, error } = await rejouerJobEchec(supabase, id);
  if (!ok) {
    return NextResponse.json({ error: error ?? "Impossible de rejouer le job." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, message: "Job replacé en attente." });
}