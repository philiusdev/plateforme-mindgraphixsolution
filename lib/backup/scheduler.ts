// Planificateur de sauvegardes automatiques : retire de la console.
//
// La ligne `backups`, le job `backup.create` et la file de jobs sont
// retires (voir `FILE_DE_JOBS_RETIREE`). Les sauvegardes reelles sont
// produites sur le VPS (`infra/scripts/backup.sh`). Seul le registre
// local en memoire, sans aucun effet externe, est conserve pour les
// appelants synchrones historiques.

/** Statut d'une sauvegarde. */
export type StatutSauvegarde = "en_cours" | "terminee" | "echec";

/** Representation d'une sauvegarde. */
export type Sauvegarde = {
  id: string;
  type: "complete" | "partielle";
  statut: StatutSauvegarde;
  tailleOctets: number | null;
  chemin: string | null;
  erreur: string | null;
  createdAt: string;
  updatedAt?: string;
  termineeLe: string | null;
};

const SAUVEGARDE_RETIRE =
  "SAUVEGARDES_V1_RETIREE: aucune sauvegarde n'est listée ni déclenchée depuis la console ; les sauvegardes réelles sont produites par infra/scripts/backup.sh sur le VPS.";

/** Registre local, conserve pour les appelants synchrones historiques. */
const sauvegardes = new Map<string, Sauvegarde>();

/** Enregistre une sauvegarde locale (compatibilite). */
export function enregistrerSauvegarde(
  id: string,
  type: "complete" | "partielle",
): void {
  sauvegardes.set(id, {
    id,
    type,
    statut: "en_cours",
    tailleOctets: null,
    chemin: null,
    erreur: null,
    createdAt: new Date().toISOString(),
    termineeLe: null,
  });
}

/** Met a jour une sauvegarde locale (compatibilite). */
export function mettreAJourSauvegarde(
  id: string,
  misesAJour: Partial<Pick<Sauvegarde, "statut" | "tailleOctets" | "chemin" | "erreur" | "termineeLe">>,
): void {
  const sauvegarde = sauvegardes.get(id);
  if (!sauvegarde) return;
  sauvegardes.set(id, { ...sauvegarde, ...misesAJour, updatedAt: new Date().toISOString() });
}

/** Liste les sauvegardes : refuse, l'historique en base est retire. */
export async function listerSauvegardes(
  _client: unknown,
  _limit = 50,
): Promise<{ sauvegardes: Sauvegarde[]; error: string | null }> {
  void _client;
  void _limit;
  return { sauvegardes: [], error: SAUVEGARDE_RETIRE };
}

/**
 * Declenche une sauvegarde : refuse. Aucune ligne ni aucun job de la file
 * retiree n'est cree ici.
 */
export async function declencherSauvegarde(
  _client: unknown,
  _type: "complete" | "partielle" = "complete",
): Promise<{ sauvegardeId: string | null; jobId: string | null; error: string | null }> {
  void _client;
  void _type;
  return { sauvegardeId: null, jobId: null, error: SAUVEGARDE_RETIRE };
}

/** Prepare les sauvegardes automatiques par defaut. */
export function preparerSauvegardesParDefaut(): void {
  // Les sauvegardes automatiques sont produites sur le VPS par
  // `infra/scripts/backup.sh` (cron du serveur). Rien n'est fait ici.
}
