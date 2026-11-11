import { after, NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { annulerJob, jobDepuisLigne, rejouerJobEchec } from "@/lib/jobs/queue";
import { entretenirFile } from "@/lib/jobs/runtime";

export const maxDuration = 60;

const schemaRejouer = z.object({
  confirmer: z.literal(true),
});

/**
 * Detail et actions sur un job du site authentifie.
 *
 * GET    : detail d'un job (filtre par site)
 * POST   : rejoue un job en echec (body: { confirmer: true })
 * DELETE : annule un job en attente ou planifie
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase, siteId } = auth;

  const colonnesJob =
    "id,site_id,type,status,priority,priority_rang,payload,resultat,erreur,tentatives,max_tentatives,disponible_a,execute_le,termine_le,created_at,updated_at,meta";
  const { data, error } = await supabase
    .from("jobs")
    .select(colonnesJob)
    .eq("id", id)
    .eq("site_id", siteId)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Job introuvable." }, { status: 404 });
  }

  return NextResponse.json(
    { job: jobDepuisLigne(data as Record<string, unknown>) },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function POST(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase, siteId } = auth;

  const parsed = schemaRejouer.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !parsed.data.confirmer) {
    return NextResponse.json(
      { error: "Confirmation requise. Envoyez { confirmer: true }." },
      { status: 400 },
    );
  }

  const { ok, error, statutActuel } = await rejouerJobEchec(supabase, id, siteId);
  if (!ok) {
    return NextResponse.json(
      { error: error ?? "Impossible de rejouer le job." },
      { status: statutActuel ? 409 : 404 },
    );
  }

  after(async () => {
    try {
      await entretenirFile(supabase, { siteId });
    } catch (erreur) {
      console.error("[mgs-jobs] Entretien de la file impossible.", erreur);
    }
  });

  return NextResponse.json(
    { ok: true, message: "Job replacé en attente." },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase, siteId } = auth;

  const { ok, error, statutActuel } = await annulerJob(supabase, id, siteId);
  if (!ok) {
    return NextResponse.json(
      { error: error ?? "Impossible d'annuler le job." },
      { status: statutActuel ? 409 : 404 },
    );
  }

  return NextResponse.json(
    { ok: true, message: "Job annulé." },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
