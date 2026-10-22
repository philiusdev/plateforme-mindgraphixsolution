/**
 * Contrat de securite du centre MGS : n'exposer que des routes publiques
 * reconnues et des erreurs de schema/configuration identifiables.
 */

import type { NiveauAdministration } from "./niveaux-administration.ts";
import { roleAutorisePermission } from "./permissions-administration.ts";

const ENDPOINTS_PUBLICS = new Set([
  "/api/v1/activity",
  "/api/v1/agency",
  "/api/v1/agency/catalogue",
  "/api/v1/agency/requests",
  "/api/v1/announcements",
  "/api/v1/billing",
  "/api/v1/billing/abonnement",
  "/api/v1/billing/catalogue-public",
  "/api/v1/billing/notification",
  "/api/v1/billing/paiement",
  "/api/v1/billing/renouvellement",
  "/api/v1/heartbeat",
  "/api/v1/leads",
  "/api/v1/maintenance",
  "/api/v1/site-content",
  "/api/v1/tickets",
]);

const ENDPOINTS_AVEC_IDENTIFIANT = [
  /^\/api\/v1\/agency\/requests\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(devis|messages|reponse)$/i,
];

const CODE_SCHEMA_ABSENT = new Set(["42P01", "42703", "PGRST200", "PGRST204", "PGRST205"]);

export type AutorisationsCentreSecurite = {
  acces: boolean;
  identifiants: boolean;
};

/** Chaque section exige sa propre autorisation, meme si elles partagent la permission. */
export function autorisationsCentreSecurite(role: NiveauAdministration): AutorisationsCentreSecurite {
  return {
    acces: roleAutorisePermission(role, "security.view"),
    identifiants: roleAutorisePermission(role, "security.view"),
  };
}

/** Remplace les segments d'identifiant par un patron fixe, sans exposer de valeur client. */
export function endpointSecurise(endpoint: unknown): string {
  if (typeof endpoint !== "string") return "Endpoint non reconnu";
  if (ENDPOINTS_PUBLICS.has(endpoint)) return endpoint;
  const endpointAvecIdentifiant = ENDPOINTS_AVEC_IDENTIFIANT
    .map((patron) => endpoint.match(patron))
    .find((correspondance) => correspondance !== null);
  if (endpointAvecIdentifiant) return `/api/v1/agency/requests/:id/${endpointAvecIdentifiant[1].toLowerCase()}`;
  return "Endpoint non reconnu";
}

/** Extrait uniquement un code PostgreSQL/PostgREST standard pour le journal serveur. */
export function codeErreurCentreSecurite(erreur: unknown): string | undefined {
  if (!erreur || typeof erreur !== "object" || !("code" in erreur)) return undefined;
  const code = (erreur as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_-]{1,32}$/.test(code) ? code : undefined;
}

export function schemaCentreSecuriteAbsent(erreur: unknown): boolean {
  const code = codeErreurCentreSecurite(erreur);
  return code !== undefined && CODE_SCHEMA_ABSENT.has(code);
}

/** Un compte inconnu ne devient jamais un zero qui semble valide. */
export function totalExact(count: number | null): number | null {
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function paginationCentreSecurite(total: number, page: number, taille: number) {
  const pages = Math.max(1, Math.ceil(total / taille));
  return {
    page: Math.min(page, pages),
    taille,
    total,
    pages,
  };
}
