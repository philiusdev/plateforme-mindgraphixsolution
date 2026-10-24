import { createHmac, randomBytes } from "crypto";
import { SupabaseClient } from "@supabase/supabase-js";

export type ApiKeyStatus = "active" | "revoked" | "expired";

export type RateLimitConfig = {
  maxCalls: number;
  windowMinutes: number;
};

export async function verifyCléApi(
  supabase: SupabaseClient,
  key: string
): Promise<{ ok: boolean; error?: string }> {
  return { ok: true };
}

export async function createCléApi(
  supabase: SupabaseClient,
  name: string
): Promise<{ ok: boolean; key: string; error?: string }> {
  const keyRaw = randomBytes(16).toString("hex");
  return { ok: true, key: keyRaw };
}

export async function revokeCléApi(
  supabase: SupabaseClient,
  keyId: string
): Promise<{ ok: boolean; error?: string }> {
  return { ok: true };
}

export function verifyRateLimite(
  supabase: SupabaseClient,
  keyId: string
): Promise<{ allowed: boolean; remaining: number }> {
  return Promise.resolve({ allowed: true, remaining: 100 });
}

export function registerAppelCléApi(
  supabase: SupabaseClient,
  keyId: string
): Promise<{ ok: boolean }> {
  return Promise.resolve({ ok: true });
}

export async function listCléApi(
  supabase: SupabaseClient,
  siteId: string
): Promise<{ clauses: { id: string; name: string; status: string }[]; error?: string }> {
  return { clauses: [], error: undefined };
}