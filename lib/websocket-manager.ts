// Gestionnaire de connexions WebSocket temps réel.
//
// Permet à la plateforme de maintenir des connexions WebSocket actives avec
// chaque site client connecté, et de diffuser des événements en push.

import type { Server as HTTPServer } from "node:http";
import type { WebSocket } from "ws";

/** Informations sur une connexion WebSocket active. */
type ConnexionWS = {
  ws: WebSocket;
  siteId: string;
  tenantId: string;
  connecteLe: number;
  dernierHeartbeat: number;
};

/** Gestionnaire de connexions WebSocket. */
export class WebSocketManager {
  private wss: any = null;
  private connexions = new Map<string, ConnexionWS>();
  private heartbeatInterval: NodeJS.Timeout | null = null;

  /** Attache le serveur WebSocket à un serveur HTTP existant. */
  attacher(server: HTTPServer): void {
    const { WebSocketServer } = require("ws");
    this.wss = new WebSocketServer({ server, path: "/api/v1/ws" });

    this.wss.on("connection", (ws: WebSocket) => {
      ws.on("message", (donnees: unknown) => this.gererMessage(ws, donnees));
      ws.on("close", () => this.deconnecter(ws));
      ws.on("error", (erreur: unknown) => {
        console.error("[mgs-ws] Erreur WebSocket:", erreur);
        this.deconnecter(ws);
      });
    });

    this.heartbeatInterval = setInterval(() => this.envoyerHeartbeat(), 30_000);
    console.log("[mgs-ws] Serveur WebSocket attaché sur /api/v1/ws");
  }

  /** Gère un message reçu d'un client WebSocket. */
  private gererMessage(ws: WebSocket, donnees: unknown): void {
    try {
      const message = JSON.parse(String(donnees));
      if (message.type === "initialisation") {
        const { siteId, tenantId, cle, secret } = message;
        if (!siteId || !tenantId || !cle || !secret) {
          ws.close(4001, "Données d'initialisation manquantes.");
          return;
        }
        this.connexions.set(siteId, {
          ws,
          siteId,
          tenantId,
          connecteLe: Date.now(),
          dernierHeartbeat: Date.now(),
        });
        ws.send(JSON.stringify({ type: "connecte", siteId }));
        console.log(`[mgs-ws] Site connecté : ${siteId}`);
      } else if (message.type === "heartbeat") {
        const connexion = this.trouverConnexionParWS(ws);
        if (connexion) {
          connexion.dernierHeartbeat = Date.now();
          ws.send(JSON.stringify({ type: "heartbeat_ack" }));
        }
      }
    } catch (erreur) {
      console.error("[mgs-ws] Message invalide:", erreur);
    }
  }

  /** Trouve une connexion par son objet WebSocket. */
  private trouverConnexionParWS(ws: WebSocket): ConnexionWS | undefined {
    for (const connexion of this.connexions.values()) {
      if (connexion.ws === ws) return connexion;
    }
    return undefined;
  }

  /** Déconnecte un client WebSocket. */
  private deconnecter(ws: WebSocket): void {
    const connexion = this.trouverConnexionParWS(ws);
    if (connexion) {
      this.connexions.delete(connexion.siteId);
      console.log(`[mgs-ws] Site déconnecté : ${connexion.siteId}`);
    }
  }

  /** Envoie un heartbeat à toutes les connexions actives. */
  private envoyerHeartbeat(): void {
    const maintenant = Date.now();
    for (const [siteId, connexion] of this.connexions) {
      if (maintenant - connexion.dernierHeartbeat > 90_000) {
        connexion.ws.close(1000, "Inactivité");
        this.connexions.delete(siteId);
        continue;
      }
      try {
        if (connexion.ws.readyState === 1) {
          connexion.ws.send(JSON.stringify({ type: "heartbeat" }));
        }
      } catch {
        // Ignore les erreurs d'envoi.
      }
    }
  }

  /** Vérifie si un site est connecté via WebSocket. */
  estConnecte(siteId: string): boolean {
    return this.connexions.has(siteId);
  }

  /**
   * Diffuse un événement à un site spécifique.
   *
   * Retourne `true` si le message a été envoyé (le site est connecté).
   */
  diffuserEvenementSite(
    siteId: string,
    type: string,
    donnees: unknown,
  ): boolean {
    const connexion = this.connexions.get(siteId);
    if (!connexion || connexion.ws.readyState !== 1) {
      return false;
    }
    try {
      connexion.ws.send(
        JSON.stringify({
          type,
          donnees,
          timestamp: new Date().toISOString(),
        }),
      );
      return true;
    } catch (erreur) {
      console.error(`[mgs-ws] Échec envoi vers ${siteId}:`, erreur);
      return false;
    }
  }

  /**
   * Diffuse un événement à tous les sites connectés d'un tenant.
   */
  diffuserEvenementTenant(
    tenantId: string,
    type: string,
    donnees: unknown,
  ): number {
    let envoyes = 0;
    for (const connexion of this.connexions.values()) {
      if (connexion.tenantId === tenantId) {
        const ok = this.diffuserEvenementSite(connexion.siteId, type, donnees);
        if (ok) envoyes += 1;
      }
    }
    return envoyes;
  }

  /** Retourne le nombre de connexions actives. */
  getNombreConnexions(): number {
    return this.connexions.size;
  }

  /** Retourne la liste des siteIds connectés. */
  getSitesConnectes(): string[] {
    return Array.from(this.connexions.keys());
  }

  /** Arrête le gestionnaire (ferme toutes les connexions). */
  arreter(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    for (const connexion of this.connexions.values()) {
      try { connexion.ws.close(1001, "Arrêt du serveur"); } catch {}
    }
    this.connexions.clear();
    this.wss = null;
  }
}

/** Instance singleton du gestionnaire WebSocket. */
export const websocketManager = new WebSocketManager();