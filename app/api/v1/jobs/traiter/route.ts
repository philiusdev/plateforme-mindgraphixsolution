import { NextResponse } from "next/server";

import { autoriserCron } from "@/lib/cron-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { entretenirFile, verifierReglesMetier } from "@/lib/jobs/runtime";

/**
 * Traitement de la file par un cron.
 *
 * GET/POST /api/v1/jobs/traiter
 *
 * Protection `CRON_SECRET`, comme les autres taches planifiees. La route cree
 * les jobs recurrents, declenche les regles metier (factures, abonnements)
 * puis execute les jobs disponibles. Elle est idempotente : deux appels dans
 * le meme creneau ne creent pas deux fois le meme job recurrent.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    return NextResponse.json(
      {
        error: "Non autorisé.",
        ...(process.env.CRON_SECRET
          ? {}
          : { detail: "CRON_SECRET n'est pas configuré sur le déploiement." }),
      },
      { status: 401 },
    );
  }

  const supabase = getAdminClient();
  const regles = await verifierReglesMetier(supabase);
  // Le cron dispose de 60 s : on traite jusqu'a 50 jobs, mais on s'arrete a
  // 45 s pour garder de la place a la reponse et a la transaction en cours.
  const entretien = await entretenirFile(supabase, { limite: 50, budgetMs: 45_000 });

  return NextResponse.json({
    ok: entretien.erreurs.length === 0 && regles.erreurs.length === 0,
    regles,
    entretien,
  });
}

export async function POST(request: Request) {
  return GET(request);
}
