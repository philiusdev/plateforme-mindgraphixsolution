/**
 * Contenu des reponses d'arret explicite des routes console retirees.
 *
 * Separe de `arrets-console.ts` pour rester testable sans le runtime Next :
 * le test verifie le code, le statut et l'absence de donnee sensible, pas la
 * construction de `NextResponse`.
 *
 * Deux regimes, jamais de faux succes :
 *   - `410 Gone` : la fonction n'a plus de consommateur (grep de la console
 *     et des sites friperie-app, FasoMode, site-vitrine) et aucun equivalent
 *     mgs n'expose le meme contrat ;
 *   - `503` : un consommateur existe (cron, runner, Vercel) mais mgs
 *     n'expose pas encore l'equivalent fonctionnel.
 */

export type ArretConsole = {
  statut: 410 | 503;
  code: string;
  error: string;
  detail: string;
  remplacement?: Record<string, string>;
};

export function construireCorpsArretConsole(arret: ArretConsole) {
  return {
    error: arret.error,
    code: arret.code,
    detail: arret.detail,
    ...(arret.remplacement ? { remplacement: arret.remplacement } : {}),
  };
}

/** API v1 des webhooks sortants : table `webhooks_config`, aucun consommateur. */
export const ARRET_WEBHOOKS_V1: ArretConsole = {
  statut: 410,
  code: "WEBHOOKS_V1_RETIRES",
  error: "L'API des webhooks sortants est arrêtée.",
  detail:
    "Aucun endpoint mgs équivalent n'existe pour cette route : aucune configuration n'a été lue, créée, modifiée, supprimée ni testée ici, et aucun envoi n'a été effectué.",
  remplacement: {
    verification_signatures: "lib/webhooks/signing.ts, conservée pour vérifier les signatures",
  },
};

/** Cles API v1 : aucune cle active connue en base, aucun contrat mgs. */
export const ARRET_CLES_API_V1: ArretConsole = {
  statut: 410,
  code: "CLES_API_V1_RETIRES",
  error: "La gestion des clés API v1 de la console est arrêtée.",
  detail:
    "Aucune clé API active n'est connue en base et mgs n'expose pas ce contrat : aucune clé n'a été créée, tournée, renommée ni révoquée ici.",
  remplacement: {
    identifiants_site: "POST /api/admin/sites/credential (console, relais mgs)",
    authentification_site: "paire clé de site et secret technique, inchangée",
  },
};

/** Recherche v1 authentifiee par cle de site : aucun consommateur trouve. */
export const ARRET_RECHERCHE_V1: ArretConsole = {
  statut: 410,
  code: "RECHERCHE_V1_RETIREE",
  error: "La recherche v1 des sites est arrêtée.",
  detail:
    "mgs n'expose pas d'endpoint de recherche authentifié par clé de site : aucune recherche n'a été exécutée ici. La recherche globale de la console reste disponible sous un contrat différent.",
  remplacement: {
    recherche_console: "GET /api/admin/recherche (session administrateur, contrat par groupes)",
  },
};

/** Envoi d'email v1 : quota et journal vivaient en base, aucun endpoint mgs. */
export const ARRET_NOTIFICATION_EMAIL_V1: ArretConsole = {
  statut: 410,
  code: "NOTIFICATIONS_EMAIL_RETIREE",
  error: "L'envoi d'e-mail v1 est arrêté.",
  detail:
    "mgs n'expose pas d'endpoint d'envoi authentifié par clé de site : aucun e-mail n'a été envoyé ni journalisé ici. Les courriels internes de mgs passent par sa file de courriels, sans endpoint HTTP pour les sites.",
  remplacement: {
    courriels_internes: "file email interne de mgs-vps (aucun endpoint site exposé)",
  },
};

/** Envoi de SMS v1 : aucun prestataire SMS configure sur mgs. */
export const ARRET_NOTIFICATION_SMS_V1: ArretConsole = {
  statut: 410,
  code: "NOTIFICATIONS_SMS_RETIREE",
  error: "L'envoi de SMS v1 est arrêté.",
  detail:
    "Aucun endpoint SMS n'existe sur mgs et aucun prestataire SMS n'y est configuré : aucun SMS n'a été envoyé ni journalisé ici.",
  remplacement: {
    aucun_equivalent: "aucun endpoint mgs équivalent — endpoint SMS de site à créer sur mgs-vps",
  },
};

/** Sauvegardes v1 : les sauvegardes reelles sont produites sur le VPS. */
export const ARRET_SAUVEGARDES_V1: ArretConsole = {
  statut: 410,
  code: "SAUVEGARDES_V1_RETIREE",
  error: "Les sauvegardes v1 de la console sont arrêtées.",
  detail:
    "La restauration depuis la console est refusée : les sauvegardes réelles sont produites sur le VPS. Aucune donnée n'a été exportée, importée ni restaurée ici.",
  remplacement: {
    sauvegardes: "infra/scripts/backup.sh sur le VPS",
    restauration: "infra/scripts/restore.sh sur le VPS",
  },
};

/** Snapshot du runner de site : consommateur reel, tickets absents de mgs. */
export const ARRET_SNAPSHOT_RUNNER: ArretConsole = {
  statut: 503,
  code: "SNAPSHOT_RUNNER_INDISPONIBLE",
  error: "Le snapshot du runner est momentanément indisponible.",
  detail:
    "mgs n'expose pas les tickets de snapshot du runner : aucun ticket n'a été consommé et aucun fichier n'a été lu ici.",
};

/** Surveillance des sites suspendus : cron reel, liste absente de mgs. */
export const ARRET_SITE_SUSPENDUS: ArretConsole = {
  statut: 503,
  code: "SURVEILLANCE_SITES_SUSPENDUS_INDISPONIBLE",
  error: "La surveillance des sites suspendus est momentanément indisponible.",
  detail:
    "mgs n'expose pas la liste des sites archivés pour cette surveillance : aucune sonde n'a été lancée et aucune lecture n'a été faite ici.",
};

/** Webhook Vercel signe mais sans endpoint d'enregistrement sur mgs. */
export const ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT: ArretConsole = {
  statut: 503,
  code: "WEBHOOK_VERCEL_SANS_EQUIVALENT_MGS",
  error: "Le webhook Vercel ne peut pas être enregistré.",
  detail:
    "Signature vérifiée, mais la réception des événements Vercel n'est pas encore active côté MGS (secret absent) : l'événement n'a été ni lu en base ni enregistré ici.",
};

/** Webhook Vercel sans secret : refus avant tout acces a une base. */
export const ARRET_WEBHOOK_VERCEL_NON_CONFIGURE: ArretConsole = {
  statut: 503,
  code: "WEBHOOK_VERCEL_NON_CONFIGURE",
  error: "Webhook Vercel non configuré.",
  detail:
    "Le secret du webhook Vercel est absent ou trop court sur ce déploiement : refus avant tout accès à une base de données.",
};

/** Workflows d'automatisation v1 : aucun consommateur trouve, aucun equivalent mgs. */
export const ARRET_WORKFLOWS_V1: ArretConsole = {
  statut: 410,
  code: "WORKFLOWS_V1_RETIRES",
  error: "Les workflows d'automatisation v1 sont arrêtés.",
  detail:
    "Aucun consommateur de cette API n'a été trouvé dans la console, friperie-app, FasoMode ni la vitrine, et mgs n'expose pas ce contrat : aucun workflow n'a été créé, lu, modifié, exécuté ni supprimé ici.",
  remplacement: {
    aucun_equivalent: "aucun endpoint mgs équivalent — les tâches réelles vivent dans le worker de mgs-vps",
  },
};

/** Synchronisation incrementale v1 : aucun consommateur trouve, mgs sert l'enveloppe. */
export const ARRET_SYNC_V1: ArretConsole = {
  statut: 410,
  code: "SYNCHRONISATION_V1_RETIREE",
  error: "La synchronisation v1 est arrêtée.",
  detail:
    "Aucun consommateur de cette route n'a été trouvé dans la console, friperie-app, FasoMode ni la vitrine : aucune donnée n'a été lue ni synchronisée ici.",
  remplacement: {
    enveloppe: "GET /api/v1/agency (console, relais mgs) : le contenu complet du site",
  },
};
