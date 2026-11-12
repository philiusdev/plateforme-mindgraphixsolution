// Registre des webhooks configurés par site.
// Gère l'enregistrement, la récupération et la suppression des configurations
// de webhooks pour chaque site client. Persiste en Supabase pour survivre
// aux redémarrages, avec un cache en mémoire pour les lectures fréquentes.

import type { SupabaseClient } from "@supabase/supabase-js";
import { genererWebhookId } from "./signing";

export { genererWebhookId };

/** Configuration d'un webhook enregistrée en base. */
export type WebhookConfig = {
  id: string;
  site_id: string;
  url: string;
  secret: string;
  evenements: string[];
  actif: boolean;
  dernier_envoi: string | null;
  nombre_envois: number;
  nombre_echecs: number;
  created_at: string;
  updated_at: string;
};

// Cache en mémoire (invalide via purgerCache).
const cacheParSite = new Map<string, WebhookConfig[]>();

/** Invalide le cache des webhooks d'un site. */
function purgerCache(siteId: string): void {
  cacheParSite.delete(siteId);
}

/** Enregistre une configuration de webhook en base Supabase. */
export async function enregistrerWebhook(
  supabase: SupabaseClient,
  config: Omit<WebhookConfig, "id" | "created_at" | "updated_at" | "dernier_envoi" | "nombre_envois" | "nombre_echecs">,
): Promise<{ webhook: WebhookConfig | null; error: string | null }> {
  const id = genererWebhookId();
  const maintenant = new Date().toISOString();

  const { data, error } = await supabase
    .from("webhooks_config")
    .insert({
      id,
      site_id: config.site_id,
      url: config.url,
      secret: config.secret,
      evenements: config.evenements,
      actif: config.actif ?? true,
      dernier_envoi: null,
      nombre_envois: 0,
      nombre_echecs: 0,
      created_at: maintenant,
      updated_at: maintenant,
    })
    .select()
    .single();

  if (error || !data) {
    return { webhook: null, error: error?.message ?? "Impossible d'enregistrer le webhook." };
  }

  purgerCache(config.site_id);
  return { webhook: data as unknown as WebhookConfig, error: null };
}

/** Récupère toutes les configurations de webhooks pour un site. */
export async function obtenirWebhooksParSite(
  supabase: SupabaseClient,
  siteId: string,
): Promise<{ webhooks: WebhookConfig[]; error: string | null }> {
  const COLONNES_WEBHOOK = "id,site_id,url,secret,evenements,actif,dernier_envoi,nombre_envois,nombre_echecs,created_at,updated_at";
  const cache = cacheParSite.get(siteId);
  if (cache) return { webhooks: cache, error: null };

  const { data, error } = await supabase
    .from("webhooks_config")
    .select(COLONNES_WEBHOOK)
    .eq("site_id", siteId)
    .order("created_at", { ascending: false });

  if (error) return { webhooks: [], error: error.message };

  const webhooks = (data ?? []) as unknown as WebhookConfig[];
  cacheParSite.set(siteId, webhooks);
  return { webhooks, error: null };
}

/** Récupère une configuration de webhook par son ID. */
export async function obtenirWebhookParId(
  supabase: SupabaseClient,
  id: string,
): Promise<{ webhook: WebhookConfig | null; error: string | null }> {
  const COLONNES_WEBHOOK = "id,site_id,url,secret,evenements,actif,dernier_envoi,nombre_envois,nombre_echecs,created_at,updated_at";
  const { data, error } = await supabase
    .from("webhooks_config")
    .select(COLONNES_WEBHOOK)
    .eq("id", id)
    .maybeSingle();

  if (error) return { webhook: null, error: error.message };
  if (!data) return { webhook: null, error: "Webhook introuvable." };

  const webhook = data as unknown as WebhookConfig;
  purgerCache(webhook.site_id);
  return { webhook, error: null };
}

/** Met à jour la configuration d'un webhook. */
export async function mettreAJourWebhook(
  supabase: SupabaseClient,
  id: string,
  misesAJour: Partial<Omit<WebhookConfig, "id" | "site_id" | "created_at">>,
): Promise<{ webhook: WebhookConfig | null; error: string | null }> {
  const { data: existant, error: errLecture } = await supabase
    .from("webhooks_config")
    .select("site_id")
    .eq("id", id)
    .maybeSingle();

  if (errLecture || !existant) {
    return { webhook: null, error: errLecture?.message ?? "Webhook introuvable." };
  }

  const { data, error } = await supabase
    .from("webhooks_config")
    .update({
      ...misesAJour,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select()
    .single();

  if (error || !data) {
    return { webhook: null, error: error?.message ?? "Impossible de mettre à jour le webhook." };
  }

  purgerCache((existant as { site_id: string }).site_id);
  return { webhook: data as unknown as WebhookConfig, error: null };
}

/** Supprime une configuration de webhook. */
export async function supprimerWebhook(
  supabase: SupabaseClient,
  id: string,
): Promise<{ ok: boolean; error: string | null }> {
  const { data: existant, error: errLecture } = await supabase
    .from("webhooks_config")
    .select("site_id")
    .eq("id", id)
    .maybeSingle();

  if (errLecture || !existant) {
    return { ok: false, error: errLecture?.message ?? "Webhook introuvable." };
  }

  const { error } = await supabase.from("webhooks_config").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };

  purgerCache((existant as { site_id: string }).site_id);
  return { ok: true, error: null };
}

/** Compte le nombre de webhooks actifs pour un site. */
export async function compterWebhooksActifs(
  supabase: SupabaseClient,
  siteId: string,
): Promise<{ count: number; error: string | null }> {
  const { count, error } = await supabase
    .from("webhooks_config")
    .select("id", { count: "exact", head: true })
    .eq("site_id", siteId)
    .eq("actif", true);

  if (error) return { count: 0, error: error.message };
  return { count: count ?? 0, error: null };
}

/** Met à jour l'état après une livraison de webhook. */
export async function enregistrerResultatLivraison(
  supabase: SupabaseClient,
  webhookId: string,
  succes: boolean,
  erreur?: string | null,
): Promise<void> {
  const maintenant = new Date().toISOString();

  if (succes) {
    await supabase
      .from("webhooks_config")
      .update({ dernier_envoi: maintenant, updated_at: maintenant })
      .eq("id", webhookId);
  } else {
    await supabase.rpc("incrementer_echecs_webhook", {
      webhook_id: webhookId,
      dernier_envoi: maintenant,
      last_error: erreur ?? null,
    });
  }
}

/** Nettoie les anciens enregistrements de webhooks inactifs. */
export async function nettoyerAnciens(
  supabase: SupabaseClient,
  ageMaxMs = 365 * 24 * 60 * 60_000,
): Promise<{ supprimes: number; error: string | null }> {
  const dateLimite = new Date(Date.now() - ageMaxMs).toISOString();

  const { count, error } = await supabase
    .from("webhooks_config")
    .delete()
    .lt("created_at", dateLimite)
    .select();

  if (error) return { supprimes: 0, error: error.message };
  cacheParSite.clear();
  return { supprimes: count ?? 0, error: null };
}

