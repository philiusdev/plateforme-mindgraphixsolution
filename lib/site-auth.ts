import crypto from "node:crypto";
import { getAdminClient } from "./supabase-admin";
import { noterPresenceSite } from "./site-presence";

export async function authenticateSite(request: Request) {
  const requestUrl = new URL(request.url);
  if (requestUrl.protocol !== "https:" && requestUrl.hostname !== "localhost") {
    return { error: "Connexion sécurisée requise", status: 400 } as const;
  }
  const keyId = request.headers.get("x-site-key");
  const secret = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!keyId || !secret) return { error: "Non autorisé", status: 401 } as const;

  const supabase = getAdminClient();
  const { data: credential, error: credentialError } = await supabase
    .from("site_credentials")
    .select("site_id,secret_hash,revoked_at")
    .eq("key_id", keyId)
    .maybeSingle();
  if (credentialError || !credential || credential.revoked_at) {
    return { error: "Non autorisé", status: 401 } as const;
  }

  const suppliedHash = crypto.createHash("sha256").update(secret).digest("hex");
  const storedHash = Buffer.from(credential.secret_hash, "hex");
  const candidateHash = Buffer.from(suppliedHash, "hex");
  if (storedHash.length !== candidateHash.length || !crypto.timingSafeEqual(candidateHash, storedHash)) {
    return { error: "Non autorisé", status: 401 } as const;
  }

  const { data: site, error: siteError } = await supabase
    .from("sites")
    .select("tenant_id")
    .eq("id", credential.site_id)
    .maybeSingle();
  if (siteError) {
    console.error("[mgs-api] Impossible de résoudre le tenant du site.", siteError);
    return { error: "Service momentanément indisponible", status: 503 } as const;
  }
  if (!site?.tenant_id) {
    return { error: "Boutique non rattachée au backend commun", status: 409 } as const;
  }

  const endpoint = requestUrl.pathname;
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count, error: rateError } = await supabase
    .from("api_request_log")
    .select("id", { count: "exact", head: true })
    .eq("site_id", credential.site_id)
    .gte("created_at", since);
  if (rateError) {
    console.error("[mgs-api] Impossible de vérifier la limite de requêtes.", rateError);
    return { error: "Service momentanément indisponible", status: 503 } as const;
  }
  if ((count ?? 0) >= 60) {
    return { error: "Limite de requêtes atteinte", status: 429 } as const;
  }

  const { error: logError } = await supabase.from("api_request_log").insert({
    site_id: credential.site_id,
    endpoint,
    status: 202,
  });
  if (logError) {
    console.error("[mgs-api] Impossible d’enregistrer la requête.", logError);
    return { error: "Service momentanément indisponible", status: 503 } as const;
  }

  // La requete est acceptee : la boutique repond, elle est donc en ligne.
  // Cette note n'existait qu'a cote du heartbeat, que les boutiques
  // n'appellent pas : le tableau de bord declarait hors ligne des sites actifs.
  // L'echec de l'ecriture est journalise et ignore, jamais renvoye au client.
  await noterPresenceSite(supabase, credential.site_id);

  return { siteId: credential.site_id, tenantId: site.tenant_id, supabase } as const;
}
