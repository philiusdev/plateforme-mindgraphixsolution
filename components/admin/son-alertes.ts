/**
 * Gestionnaire de son et de notifications du centre de contrôle.
 *
 * Utilise la Web Audio API pour synthétiser des signaux sonores sans aucun
 * fichier externe ni requête réseau. Ne s'exécute que côté navigateur et
 * seulement si l'opérateur a activé l'option sonore.
 */

export const CLE_SON_ACTIF = "mgs.centre-controle.son-actif";

let audioCtx: AudioContext | null = null;

function obtenirContexteAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx || audioCtx.state === "closed") {
    try {
      audioCtx = new AudioContextClass();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function lireSonActif(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(CLE_SON_ACTIF) === "1";
  } catch {
    return false;
  }
}

export function ecrireSonActif(actif: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLE_SON_ACTIF, actif ? "1" : "0");
  } catch {
    // ignore
    /* volontaire : best-effort */
    console.debug("[son-alertes] Préférence sonore non enregistrée ; stockage indisponible.");
  }
}

export type TypeSon = "info" | "succes" | "alerte" | "erreur";

/**
 * Joue une tonalité synthétisée si le son est activé.
 */
export function emettreSon(type: TypeSon = "info"): void {
  if (!lireSonActif()) return;
  const ctx = obtenirContexteAudio();
  if (!ctx) return;

  try {
    const maintenant = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    gain.gain.setValueAtTime(0.001, maintenant);

    if (type === "alerte" || type === "erreur") {
      // Deux bips d'alerte incisifs
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, maintenant);
      osc.frequency.setValueAtTime(1174.66, maintenant + 0.08); // Réaigu
      gain.gain.exponentialRampToValueAtTime(0.12, maintenant + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, maintenant + 0.25);
      osc.start(maintenant);
      osc.stop(maintenant + 0.26);
    } else if (type === "succes") {
      // Bip ascendant agréable
      osc.type = "sine";
      osc.frequency.setValueAtTime(587.33, maintenant); // Ré
      osc.frequency.setValueAtTime(880, maintenant + 0.07); // La
      gain.gain.exponentialRampToValueAtTime(0.09, maintenant + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, maintenant + 0.22);
      osc.start(maintenant);
      osc.stop(maintenant + 0.23);
    } else {
      // Info douce
      osc.type = "sine";
      osc.frequency.setValueAtTime(659.25, maintenant); // Mi
      gain.gain.exponentialRampToValueAtTime(0.06, maintenant + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, maintenant + 0.15);
      osc.start(maintenant);
      osc.stop(maintenant + 0.16);
    }
  } catch {
    // Audio non critique, aucun échec bloquant
    /* volontaire : best-effort */
    console.debug("[son-alertes] Tonalité non jouée ; l’audio n’est pas critique.");
  }
}

/**
 * Demande la permission pour les notifications système de bureau.
 */
export async function demanderPermissionNotification(): Promise<NotificationPermission | null> {
  if (typeof window === "undefined" || !("Notification" in window)) return null;
  try {
    return await Notification.requestPermission();
  } catch {
    return null;
  }
}

/**
 * Envoie une notification de bureau si autorisée.
 */
export function notifierBureau(titre: string, options?: NotificationOptions): boolean {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  try {
    new Notification(titre, {
      icon: "/favicon.ico",
      badge: "/favicon.ico",
      ...options,
    });
    return true;
  } catch {
    return false;
  }
}
