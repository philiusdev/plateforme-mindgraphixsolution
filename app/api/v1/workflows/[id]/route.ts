import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import type { Workflow } from "@/lib/workflow/engine";

const schemaMaj = z.object({
  nom: z.string().min(1).max(100).optional(),
  description: z.string().optional(),
  actions: z.array(z.string()).optional(),
  parametres: z.record(z.string(), z.unknown()).optional(),
  actif: z.boolean().optional(),
});

/**
 * Détail, modification et suppression d'un workflow.
 *
 * GET   : retourne le détail d'un workflow
 * PATCH : met à jour la configuration
 * DELETE: supprime le workflow
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const workflows = (globalThis as any).__mgsWorkflows ?? new Map();
  const workflow = workflows.get(id) as Workflow | undefined;

  if (!workflow || workflow.siteId !== auth.siteId) {
    return NextResponse.json({ error: "Workflow introuvable." }, { status: 404 });
  }

  return NextResponse.json({ workflow });
}

export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const parsed = schemaMaj.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides." }, { status: 400 });
  }

  const workflows = (globalThis as any).__mgsWorkflows ?? new Map();
  const existant = workflows.get(id) as Workflow | undefined;

  if (!existant || existant.siteId !== auth.siteId) {
    return NextResponse.json({ error: "Workflow introuvable." }, { status: 404 });
  }

  const misAJour = {
    ...existant,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };

  workflows.set(id, misAJour);

  return NextResponse.json({ workflow: misAJour });
}

export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const workflows = (globalThis as any).__mgsWorkflows ?? new Map();
  const workflow = workflows.get(id) as Workflow | undefined;

  if (!workflow || workflow.siteId !== auth.siteId) {
    return NextResponse.json({ error: "Workflow introuvable." }, { status: 404 });
  }

  workflows.delete(id);

  return NextResponse.json({ ok: true, message: "Workflow supprimé." });
}