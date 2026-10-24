// Diffuseur de notifications vers les sites connectés via WebSocket.
// Permet d'envoyer des événements push aux clients connectés.

import { websocketManager } from "@/lib/websocket-manager";

export type EvenementNotification = {
  type: string;
  donnees: unknown;
  metadata?: Record<string, unknown>;
};

/** Diffuse un événement à tous les sites connectés. */
export function diffuserAAllSites(type: string, donnees: unknown): number {
  const sites = websocketManager.getSitesConnectes();
  let envoyes = 0;
  for (const siteId of sites) {
    if (websocketManager.diffuserEvenementSite(siteId, type, donnees)) {
      envoyes += 1;
    }
  }
  return envoyes;
}

/** Diffuse un événement à un site spécifique. */
export function diffuserASite(siteId: string, type: string, donnees: unknown): boolean {
  return websocketManager.diffuserEvenementSite(siteId, type, donnees);
}

/** Diffuse un événement à tous les sites d'un tenant. */
export function diffuserATenant(tenantId: string, type: string, donnees: unknown): number {
  return websocketManager.diffuserEvenementTenant(tenantId, type, donnees);
}

/** Vérifie si un site est connecté. */
export function estSiteConnecte(siteId: string): boolean {
  return websocketManager.estConnecte(siteId);
}

/** Retourne le nombre de connexions actives. */
export function getNombreConnexions(): number {
  return websocketManager.getNombreConnexions();
}

/** Instance singleton. */
export const notificationBroadcaster = {
  diffuserAAllSites,
  diffuserASite,
  diffuserATenant,
  estSiteConnecte,
  getNombreConnexions,
};
