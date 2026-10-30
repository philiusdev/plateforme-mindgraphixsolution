import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import {
  executerWorkflow,
  type Workflow,
} from "@/lib/workflow/engine";

const schemaExecute = z.object({
  donnees: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Exécute manuellement un workflow.
 *
 * POST /api/v1/workflows/[id]/execute
 * Body: { donnees: {...} }
 */
export async function POST(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase } = auth;

  const parsed = schemaExecute.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides." }, { status: 400 });
  }

  // Récupère le workflow depuis le registre en mémoire
  const workflows = (globalThis as any).__mgsWorkflows ?? new Map();
  const workflow = workflows.get(id) as Workflow | undefined;

  if (!workflow || workflow.siteId !== auth.siteId) {
    return NextResponse.json({ error: "Workflow introuvable." }, { status: 404 });
  }

  if (!workflow.actif) {
    return NextResponse.json({ error: "Ce workflow est désactivé." }, { status: 400 });
  }

  const { creees, erreurs } = await executerWorkflow(supabase, workflow, parsed.data.donnees ?? {});

  return NextResponse.json({
    workflowId: id,
    declencheur: workflow.declencheur,
    jobsCrees: creees,
    erreurs,
  });
}