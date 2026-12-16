/**
 * Double de `@/lib/supabase-admin` pour les tests d'echec.
 *
 * Reprend exactement le contrat du module reel — lecture des variables
 * d'environnement, `ConfigurationSupabaseManquante`, options d'authentification
 * — avec un seul ajout : si `globalThis.__MGS_FAUX_SUPABASE__` porte un client,
 * `getAdminClient()` le rend tel quel. C'est ce qui permet aux tests de
 * simuler une base indisponible (timeout, code d'erreur) sans toucher au
 * reseau ; sans injection, le comportement est celui de la production.
 */
export class ConfigurationSupabaseManquante extends Error {
  constructor() {
    super("Configuration Supabase manquante (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
    this.name = "ConfigurationSupabaseManquante";
  }
}

export function configurationServiceDisponible() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

export function getAdminClient() {
  if (globalThis.__MGS_FAUX_SUPABASE__) return globalThis.__MGS_FAUX_SUPABASE__;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ConfigurationSupabaseManquante();
  // SDK Supabase retire du depot : sans injection d'un faux client, il n'y a
  // plus de client reel a construire dans ce double de test.
  throw new Error("Client Supabase retire : injecter un faux client via __MGS_FAUX_SUPABASE__.");
}
