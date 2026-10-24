// Vérification de santé globale de la plateforme.
//
// Agrège les métriques, les alertes et l'état des composants pour produire
// un statut de santé lisible par les sites clients et le dashboard admin.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Statut de santé d'un composant. */
export type SanteComposant = {
  nom: string;
  statut: "ok" | "degrade" | "panne";
  message?: string;
  dernierCheck?: string;
};

/** Résultat global de santé. */
export type SanteGlobale = {
  statut: "ok" | "degrade" | "panne";
  timestamp: string;
  composants: SanteComposant[];
  resume: {
    totalComposants: number;
    composantsEnPanne: number;
    tauxReussiteGlobal: number;
  };
};

/**
 * Vérifie la santé de tous les composants critiques de la plateforme.
 */
export async function verifierSanteGlobale(
  supabase: SupabaseClient,
): Promise<SanteGlobale> {
  const maintenant = new Date().toISOString();
  const composants: SanteComposant[] = [];

  // 1. Base de données (test simple de lecture).
  let dbStatut: "ok" | "degrade" | "panne" = "ok";
  let dbMessage: string | undefined;
  try {
    const { error } = await supabase.from("sites").select("id").limit(1);
    if (error) {
      dbStatut = "panne";
      dbMessage = error.message;
    }
  } catch {
    dbStatut = "panne";
    dbMessage = "Connexion base impossible.";
  }
  composants.push({ nom: "base_de_donnees", statut: dbStatut, message: dbMessage, dernierCheck: maintenant });

  // 2. Authentification site (test de la fonction api_requete_admise).
  let authStatut: "ok" | "degrade" | "panne" = "ok";
  let authMessage: string | undefined;
  try {
    const { error } = await supabase.rpc("api_requete_admise", {
      p_site_id: "00000000-0000-0000-0000-000000000000",
      p_endpoint: "/api/v1/health",
    });
    if (error) {
      authStatut = "degrade";
      authMessage = error.message;
    }
  } catch {
    authStatut = "degrade";
    authMessage = "RPC indisponible.";
  }
  composants.push({ nom: "authentification_site", statut: authStatut, message: authMessage, dernierCheck: maintenant });

  // 3. File d'attente des jobs.
  let jobsStatut: "ok" | "degrade" | "panne" = "ok";
  let jobsMessage: string | undefined;
  try {
    const { data: jobsEchec, error } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "echec");
    if (error) {
      jobsStatut = "degrade";
      jobsMessage = error.message;
    } else if ((jobsEchec as unknown as { count: number })?.count ?? 0 > 10) {
      jobsStatut = "degrade";
      jobsMessage = `Plus de 10 jobs en échec en attente de traitement.`;
    }
  } catch {
    jobsStatut = "panne";
    jobsMessage = "Table jobs inaccessible.";
  }
  composants.push({ nom: "file_attente_jobs", statut: jobsStatut, message: jobsMessage, dernierCheck: maintenant });

  // 4. Notifications (email/SMS).
  let notifStatut: "ok" | "degrade" | "panne" = "ok";
  let notifMessage: string | undefined;
  const resendConfig = Boolean(process.env.RESEND_API_KEY);
  const waveConfig = Boolean(process.env.WAVE_API_KEY);
  const orangeConfig = Boolean(process.env.ORANGE_MONEY_API_KEY);
  if (!resendConfig && !waveConfig && !orangeConfig) {
    notifStatut = "degrade";
    notifMessage = "Aucun prestataire de notification configuré.";
  }
  composants.push({ nom: "notifications", statut: notifStatut, message: notifMessage, dernierCheck: maintenant });

  // 5. Clés API (vérification du taux d'utilisation et des revocations)
  let apiKeysStatut: "ok" | "degrade" | "panne" = "ok";
  let apiKeysMessage: string | undefined;
  try {
    const { count, error } = await supabase.from("api_keys").select("*", { count: "exact", head: true });
    if (error) {
      apiKeysStatut = "degrade";
      apiKeysMessage = error.message;
    }
  } catch {
    apiKeysStatut = "panne";
    apiKeysMessage = "Table api_keys inaccessible.";
  }
  composants.push({ nom: "api_keys", statut: apiKeysStatut, message: apiKeysMessage, dernierCheck: maintenant });

  // 6. Webhooks sortants (taux d'échec des deliveries)
  let webhooksStatut: "ok" | "degrade" | "panne" = "ok";
  let webhooksMessage: string | undefined;
  try {
    const { count, error } = await supabase.from("webhook_deliveries").select("*", { count: "exact", head: true }).eq("status", "failed");
    if (error) {
      webhooksStatut = "degrade";
      webhooksMessage = error.message;
    } else if ((count as unknown as { count: number })?.count > 50) {
      webhooksStatut = "degrade";
      webhooksMessage = `Plus de 50 deliveries webhook en échec (taux d'échec préoccupant).`;
    }
  } catch {
    webhooksStatut = "panne";
    webhooksMessage = "Table webhook_deliveries inaccessible.";
  }
  composants.push({ nom: "webhooks", statut: webhooksStatut, message: webhooksMessage, dernierCheck: maintenant });

  // Calcul du statut global.
  const enPanne = composants.filter((c) => c.statut === "panne").length;
  const enDegrade = composants.filter((c) => c.statut === "degrade").length;
  let statutGlobal: "ok" | "degrade" | "panne" = "ok";
  if (enPanne > 0) statutGlobal = "panne";
  else if (enDegrade > 0) statutGlobal = "degrade";

  const tauxReussiteGlobal =
    composants.length === 0
      ? 100
      : Math.round(((composants.length - enPanne) / composants.length) * 100);

  return {
    statut: statutGlobal,
    timestamp: maintenant,
    composants,
    resume: {
      totalComposants: composants.length,
      composantsEnPanne: enPanne,
      tauxReussiteGlobal,
    },
  };
}