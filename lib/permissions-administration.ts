export type NiveauAdministration = "lecture" | "admin" | "superadmin";

export const NIVEAUX_ADMINISTRATION: readonly NiveauAdministration[] = [
  "lecture",
  "admin",
  "superadmin",
];

export const RANG_DES_NIVEAUX: Record<NiveauAdministration, number> = {
  lecture: 1,
  admin: 2,
  superadmin: 3,
};

export function estNiveauAdministration(valeur: unknown): valeur is NiveauAdministration {
  return typeof valeur === "string" && (NIVEAUX_ADMINISTRATION as readonly string[]).includes(valeur);
}

export function niveauAtteint(
  role: NiveauAdministration,
  exige: NiveauAdministration,
): boolean {
  return RANG_DES_NIVEAUX[role] >= RANG_DES_NIVEAUX[exige];
}

/**
 * Matrice de permissions MGS.
 *
 * Ces permissions nomment les ressources/actions des routes, mais les droits
 * attribues restent ceux du registre existant. Cette etape rend les controles
 * explicites sans inventer de nouveaux roles ni changer les acces en production.
 */
export const PERMISSIONS_ADMINISTRATION = [
  "dashboard.view",
  "operations.manage",
  "sites.view",
  "sites.manage",
  "sites.credentials.manage",
  "sites.provision",
  "development.view",
  "development.edit",
  "development.terminal",
  "github.view",
  "github.manage",
  "vercel.view",
  "vercel.deploy",
  "secrets.view",
  "secrets.manage",
  "ai.use",
  "ai.execute",
  "production.deploy",
  "clients.view",
  "clients.manage",
  "support.view",
  "support.manage",
  "agency.view",
  "agency.manage",
  "billing.view",
  "billing.manage",
  "announcements.view",
  "announcements.manage",
  "analytics.view",
  "audit.view",
  "security.view",
  "global_search.view",
  "dossier_tracking.view",
  "dossier_tracking.manage",
  "platform_admins.manage",
  "auth_email_branding.manage",
  "auth_email_branding.view",
] as const;

export type PermissionAdministration = (typeof PERMISSIONS_ADMINISTRATION)[number];

const NIVEAU_PAR_PERMISSION: Record<PermissionAdministration, NiveauAdministration> = {
  "dashboard.view": "lecture",
  "operations.manage": "admin",
  "sites.view": "lecture",
  "sites.manage": "admin",
  "sites.credentials.manage": "admin",
  "sites.provision": "admin",
  "development.view": "lecture",
  "development.edit": "admin",
  "development.terminal": "superadmin",
  "github.view": "lecture",
  "github.manage": "admin",
  "vercel.view": "lecture",
  "vercel.deploy": "admin",
  "secrets.view": "superadmin",
  "secrets.manage": "superadmin",
  "ai.use": "admin",
  "ai.execute": "superadmin",
  "production.deploy": "superadmin",
  "clients.view": "lecture",
  "clients.manage": "admin",
  "support.view": "lecture",
  "support.manage": "admin",
  "agency.view": "lecture",
  "agency.manage": "admin",
  "billing.view": "lecture",
  "billing.manage": "admin",
  "announcements.view": "lecture",
  "announcements.manage": "admin",
  "analytics.view": "lecture",
  "audit.view": "lecture",
  "security.view": "lecture",
  "global_search.view": "lecture",
  "dossier_tracking.view": "lecture",
  "dossier_tracking.manage": "admin",
  "platform_admins.manage": "superadmin",
  "auth_email_branding.manage": "admin",
  "auth_email_branding.view": "lecture",
};

export function estPermissionAdministration(
  permission: string,
): permission is PermissionAdministration {
  return (PERMISSIONS_ADMINISTRATION as readonly string[]).includes(permission);
}

export function roleAutorisePermission(
  role: NiveauAdministration,
  permission: PermissionAdministration,
): boolean {
  return niveauAtteint(role, NIVEAU_PAR_PERMISSION[permission]);
}

export function niveauPermission(
  permission: PermissionAdministration,
): NiveauAdministration {
  return NIVEAU_PAR_PERMISSION[permission];
}
