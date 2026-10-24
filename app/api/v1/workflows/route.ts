import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import {
  enregistrerWorkflow,
  getWorkflowsParDeclencheur,
  type Workflow,
} from "@/lib/workflow/engine";

const schemaCreer = z.object({
  nom: z.string().min(1, "Le nom est requis.").max(100, "Le nom est trop long."),
  description: z.string().optional(),
  declencheur: z.enum([
    "facture_impayee_7j",
    "facture_impayee_30j",
    "abonnement_expirant_7j",
    "nouvelle_demande",
    "demande_acceptee",
    "nouveau_client",
    "paiement_echec",
  ]),
  actions: z.array(z.enum([
    "envoyer_email",
    "envoyer_sms",
    "envoyer_webhook",
    "creer_ticket",
    "notifier_admin",
  ])).min(1, "Au moins une action requise."),
  parametres: z.record(z.string(), z.unknown()).optional(),
  actif: z.boolean().optional(),
});

/**
 * API des workflows d'automatisation.
 *
 * GET  : liste tous les workflows (ou filtrés par déclencheur)
 * POST : crée un nouveau workflow
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(request.url);
  const declencheur = searchParams.get("declencheur") as
    | "facture_impayee_7j" | "facture_impayee_30j" | "abonnement_expirant_7j"
    | "nouvelle_demande" | "demande_acceptee" | "nouveau_client" | "paiement_echec"
    | undefined;

  const workflows = declencheur
    ? getWorkflowsParDeclencheur(declencheur)
    : [];

  // Retourne tous les workflows enregistrés (tous actifs/inactifs)
  const tous = declencheur
    ? workflows
    : Array.from(((globalThis as any).__mgsWorkflows ?? new Map()).values?.() ?? []);

  return NextResponse.json({ workflows: tous, total: tous.length });
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const parsed = schemaCreer.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Données invalides.", champs: parsed.error.issues },
      { status: 400 },
    );
  }

  const id = `wf_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const maintenant = new Date().toISOString();

  const workflow: Workflow = {
    id,
    nom: parsed.data.nom,
    description: parsed.data.description ?? "",
    declencheur: parsed.data.declencheur,
    actions: parsed.data.actions,
    parametres: parsed.data.parametres ?? {},
    actif: parsed.data.actif ?? true,
    createdAt: maintenant,
    updatedAt: maintenant,
  };

  // Stocke en mémoire (et en base via une table dédiée si nécessaire)
  if (!(globalThis as any).__mgsWorkflows) {
    (globalThis as any).__mgsWorkflows = new Map();
  }
  (globalThis as any).__mgsWorkflows.set(id, workflow);
  enregistrerWorkflow(workflow);

  return NextResponse.json({ workflow }, { status: 201 });
}