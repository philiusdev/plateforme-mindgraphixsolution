/** Handler pour notification WebSocket push asynchrone via la file d'attente de jobs.
 * 
 * Ce module est appelé par le worker (`worker.ts`) pour traiter les jobs
 * de type "notification.push". Il diffuse les notifications aux sites clients
 * connectés via les connexions WebSocket actives.
 */

import { SupabaseClient } from "@supabase/supabase-js";
import { websocketManager } from "@/lib/websocket-manager";

/** Payload attendu pour un job notification.push */
export type NotificationJobPayload = {
  type: "nouvelle_offre" | "prestation_modifiee" | "facture_impayee" | "message_recu" | "abonnement_expirant" | string;
  cible?: "tous" | "site" | "agence"; // Cible de la notification
  donnees: Record<string, unknown>;
  metadata?: {
    siteId?: string;
    agenceId?: string;
    userId?: string;
  };
};

/** Diffuse une notification aux sites clients connectés via WebSocket.
 * 
 * @param supabase Client Supabase pour accéder aux données
 * @param payload Données de la notification à diffuser
 * @returns Résultat de la diffusion
 */
export async function diffuserNotification(
  supabase: SupabaseClient,
  payload: NotificationJobPayload,
  siteIdImpose?: string | null
): Promise<{ success: boolean; count: number; error?: string }> {
  try {
    const { type, cible, donnees, metadata } = payload;

    // Un job rattache a une boutique ne peut pas diffuser chez les autres :
    // la cible "tous" et le siteId du payload sont ignores.
    const cibleEffective = siteIdImpose ? "site" : cible;
    const metadataEffective = siteIdImpose
      ? { ...metadata, siteId: siteIdImpose }
      : metadata;

    // Déterminer qui recevoir la notification
    const wsManager = websocketManager;

    let count = 0;

    switch (cibleEffective) {
      case "tous":
        // Diffuser à tous les sites connectés
        count = (wsManager as any).diffuserAAllSites ? (wsManager as any).diffuserAAllSites() : wsManager.getNombreConnexions();
        const sites = wsManager.getSitesConnectes();
        for (const sid of sites) {
          wsManager.diffuserEvenementSite(sid, type, donnees);
        }
        break;

      case "site":
        // Diffuser à un site spécifique si siteId est fourni
        if (metadataEffective?.siteId) {
          wsManager.diffuserEvenementSite(metadataEffective.siteId, type, donnees);
          count = 1;
        }
        break;

      case "agence":
        // Diffuser à une agence spécifique si agenceId est fourni
        if (metadataEffective?.agenceId) {
          count = wsManager.diffuserEvenementTenant(metadataEffective.agenceId as string, type, donnees);
        }
        break;

      default:
        // Diffusion par défaut
        const sites2 = wsManager.getSitesConnectes();
        for (const sid of sites2) {
          wsManager.diffuserEvenementSite(sid, type, donnees);
        }
        count = wsManager.getNombreConnexions();
    }

    console.log(`🔔 Notification diffusée: ${type}`);
    console.log(`   Cible: ${cibleEffective}`);
    console.log(`   Destinataires: ${count}`);

    return {
      success: true,
      count,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Erreur inconnue lors de la diffusion notification";
    console.error(`❌ Erreur diffusion notification: ${msg}`);

    return {
      success: false,
      count: 0,
      error: msg,
    };
  }
}

/** Alias pour compatibilité avec le worker existant */
export async function notifierPushLegacy(
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  // Note: Cette fonction est appelée depuis le worker qui a déjà
  // le supabase client en contexte. On transforme simplement.
  const result = await diffuserNotification(
    {} as SupabaseClient,
    payload as NotificationJobPayload
  );
  return {
    statut: result.success ? "envoyé" : "échec",
    count: result.count,
    diffuséLe: new Date().toISOString(),
  };
}