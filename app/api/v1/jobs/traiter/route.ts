import { fileDeJobsRetiree } from "@/lib/jobs/file-retiree";

/**
 * La file de jobs Supabase de la console est retiree.
 *
 * Conservee comme route pour rendre un refus explicite aux anciens clients au
 * lieu d'un 404 muet. Aucun acces Supabase, aucune creation de job.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return fileDeJobsRetiree();
}

export async function POST() {
  return fileDeJobsRetiree();
}
