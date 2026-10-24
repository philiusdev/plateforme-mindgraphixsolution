import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateSite } from "@/lib/site-auth";

export type ContexteGraphQLAuth = {
  supabase: SupabaseClient;
  siteId: string;
  tenantId: string;
};

export async function authentifierGraphQL(request: Request): Promise<
  | { ok: true; contexte: ContexteGraphQLAuth }
  | { ok: false; status: number; error: string }
> {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return { ok: false, status: auth.status ?? 401, error: auth.error ?? "Non autorisé" };
  }

  return {
    ok: true,
    contexte: {
      supabase: auth.supabase,
      siteId: auth.siteId,
      tenantId: auth.tenantId,
    },
  };
}
