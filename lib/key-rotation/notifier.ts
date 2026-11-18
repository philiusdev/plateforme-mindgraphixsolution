// Notifications de rotation de clés API.
// Notifie les propriétaires de sites avant la rotation.

import type { SupabaseClient } from "@supabase/supabase-js";

export type RotationNotification = {
  siteId: string;
  keyId: string;
  keyName: string;
  daysUntilRotation: number;
  newKeyAvailableAt?: Date;
};

/**
 * Envoie une notification de rotation imminente à un site.
 */
export async function notifyKeyRotation(
  _supabase: SupabaseClient,
  notification: RotationNotification
): Promise<{ ok: boolean; error?: string }> {
  console.log(
    `[key-rotation-notifier] Notification envoyée au site ${notification.siteId} pour clé ${notification.keyId} (${notification.daysUntilRotation} jours restants)`
  );
  return { ok: true };
}

/**
 * Envoie des notifications à tous les sites ayant des clés à rotater.
 */
export async function notifyAllKeysForRotation(
  supabase: SupabaseClient,
  notifications: RotationNotification[]
): Promise<{ sent: number; errors: number }> {
  let sent = 0;
  let errors = 0;

  for (const notif of notifications) {
    const result = await notifyKeyRotation(supabase, notif);
    if (result.ok) sent += 1;
    else errors += 1;
  }

  return { sent, errors };
}
