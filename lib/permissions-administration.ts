export type NiveauAdministration =
  | "owner"
  | "administrator"
  | "support"
  | "developer"
  | "accounting"
  | "read_only";

export const NIVEAUX_ADMINISTRATION: readonly NiveauAdministration[] = [
  "owner",
  "administrator",
  "support",
  "developer",
  "accounting",
  "read_only",
];

/** Rang de compatibilite pour les anciens controles a niveau minimal. */
export const RANG_DES_NIVEAUX: Record<NiveauAdministration, number> = {
  read_only: 1,
  support: 2,
  developer: 2,
  accounting: 2,
  administrator: 3,
  owner: 4,
};

export function estNiveauAdministration(valeur: unknown): valeur is NiveauAdministration {
  return typeof valeur === "string" && (NIVEAUX_ADMINISTRATION as readonly string[]).includes(valeur);
}

export function niveauAtteint(
  role: NiveauAdministration,
  exige: NiveauAdministration,
): boolean {
  if (role === "owner") return true;
  if (role === "administrator") return exige === "administrator" || exige === "read_only";
  return role === exige;
}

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
] as const;

export type PermissionAdministration = (typeof PERMISSIONS_ADMINISTRATION)[number];

export type MesuresPlateforme = {
  active_tenants: number | null;
  total_sites: number | null;
  live_sites: number | null;
  unreachable_sites: number | null;
  idle_sites: number | null;
  open_leads: number | null;
  open_tickets: number | null;
  failed_operations: number | null;
};

const PERMISSIONS_PAR_ROLE: Record<NiveauAdministration, ReadonlySet<PermissionAdministration>> = {
  owner: new Set(PERMISSIONS_ADMINISTRATION),
  administrator: new Set(PERMISSIONS_ADMINISTRATION.filter((permission) =>
    permission !== "platform_admins.manage" &&
    permission !== "secrets.view" &&
    permission !== "secrets.manage" &&
    permission !== "ai.execute" &&
    permission !== "production.deploy",
  )),
  support: new Set([
    "dashboard.view",
    "sites.view",
    "clients.view",
    "support.view",
    "support.manage",
    "announcements.view",
    "audit.view",
    "global_search.view",
    "dossier_tracking.view",
    "dossier_tracking.manage",
  ]),
  developer: new Set([
    "dashboard.view",
    "sites.view",
    "clients.view",
    "development.view",
    "development.edit",
    "development.terminal",
    "github.view",
    "github.manage",
    "vercel.view",
    "dossier_tracking.view",
  ]),
  accounting: new Set([
    "dashboard.view",
    "clients.view",
    "agency.view",
    "billing.view",
    "billing.manage",
    "audit.view",
  ]),
  read_only: new Set([
    "dashboard.view",
    "sites.view",
    "development.view",
    "github.view",
    "vercel.view",
    "clients.view",
    "support.view",
    "agency.view",
    "billing.view",
    "announcements.view",
    "analytics.view",
    "audit.view",
    "security.view",
    "global_search.view",
    "dossier_tracking.view",
  ]),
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
  return PERMISSIONS_PAR_ROLE[role].has(permission);
}

/** Retire du bandeau toute mesure dont le role ne peut pas consulter la section. */
export function filtrerMesuresParRole(
  role: NiveauAdministration,
  mesures: MesuresPlateforme,
): MesuresPlateforme {
  return {
    active_tenants: roleAutorisePermission(role, "clients.view") ? mesures.active_tenants : null,
    total_sites: roleAutorisePermission(role, "sites.view") ? mesures.total_sites : null,
    live_sites: roleAutorisePermission(role, "sites.view") ? mesures.live_sites : null,
    unreachable_sites: roleAutorisePermission(role, "sites.view") ? mesures.unreachable_sites : null,
    idle_sites: roleAutorisePermission(role, "sites.view") ? mesures.idle_sites : null,
    open_leads: roleAutorisePermission(role, "support.view") ? mesures.open_leads : null,
    open_tickets: roleAutorisePermission(role, "support.view") ? mesures.open_tickets : null,
    failed_operations: roleAutorisePermission(role, "sites.view") ? mesures.failed_operations : null,
  };
}

/** Niveau historique accepte uniquement par les routes qui utilisent encore cette garde. */
export function roleAutoriseNiveau(
  role: NiveauAdministration,
  exige: NiveauAdministration,
): boolean {
  if (role === "owner") return true;
  if (exige === "owner") return false;
  if (exige === "read_only") return true;
  if (role === "administrator") return true;
  return role === exige;
}
