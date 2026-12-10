/**
 * Contenu de la reponse `410 Gone` de la file de jobs historiques.
 *
 * Separe de `file-retiree.ts` pour rester testable sans le runtime Next : le
 * test verifie le code, le statut et l'absence de donnee sensible, pas la
 * construction de `NextResponse`.
 */
export const STATUT_FILE_RETIREE = 410;

export const corpsFileRetiree = {
  error: "La file de jobs de la console est arrêtée.",
  code: "FILE_DE_JOBS_RETIREE",
  detail:
    "Les tâches planifiées sont exécutées par mgs-vps. Aucun job n'a été créé, modifié ou supprimé.",
  remplacement: {
    sauvegardes: "infra/scripts/backup.sh sur le VPS",
    entretien: "/api/v1/maintenance",
    renouvellement: "/api/v1/billing/renouvellement",
    emails: "file email de mgs-vps",
  },
} as const;
