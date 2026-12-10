import { fileDeJobsRetiree } from "@/lib/jobs/file-retiree";

/**
 * API historique de la file de jobs : retiree.
 *
 * Les clients recovent un refus explicite `410`, pas un faux succes. Les
 * taches planifiees vivent desormais dans mgs-vps ; aucune ligne Supabase
 * n'est lue ni ecrite ici.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return fileDeJobsRetiree();
}

export async function POST() {
  return fileDeJobsRetiree();
}
