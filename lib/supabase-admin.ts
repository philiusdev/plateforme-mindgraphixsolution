import { createClient } from "@supabase/supabase-js";

export class ConfigurationSupabaseManquante extends Error {
  constructor() {
    super("Configuration Supabase manquante (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
    this.name = "ConfigurationSupabaseManquante";
  }
}

export function configurationServiceDisponible(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

export function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ConfigurationSupabaseManquante();
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

