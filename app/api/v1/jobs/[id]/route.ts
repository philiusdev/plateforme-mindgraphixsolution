import { fileDeJobsRetiree } from "@/lib/jobs/file-retiree";

/**
 * Detail et actions d'un job historique : retires.
 *
 * Toutes les methodes rendent `410 Gone` avec le remplacement reel. Aucun
 * acces Supabase, aucune mutation.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return fileDeJobsRetiree();
}

export async function POST() {
  return fileDeJobsRetiree();
}

export async function DELETE() {
  return fileDeJobsRetiree();
}
