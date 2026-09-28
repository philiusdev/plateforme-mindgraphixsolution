import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const name = process.argv.slice(2).join(" ").trim();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!name || !url || !serviceRoleKey) {
  console.error("Usage : SUPABASE_SERVICE_ROLE_KEY=… NEXT_PUBLIC_SUPABASE_URL=… node scripts/create-site-credential.mjs \"Nom du site\"");
  process.exit(1);
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const tenantSlug = name
  .normalize("NFKD")
  .replace(/\p{M}/gu, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");
if (!tenantSlug) {
  console.error("Impossible de créer un identifiant de boutique à partir de ce nom.");
  process.exit(1);
}

let { data: tenant, error: tenantError } = await supabase
  .from("tenants")
  .select("id")
  .eq("slug", tenantSlug)
  .maybeSingle();
if (tenantError) {
  console.error("Impossible de rechercher la boutique dans le backend commun.");
  process.exit(1);
}
if (!tenant) {
  const result = await supabase
    .from("tenants")
    .insert({ slug: tenantSlug, name })
    .select("id")
    .single();
  tenant = result.data;
  tenantError = result.error;
  if (tenantError || !tenant) {
    console.error("Impossible de créer la boutique dans le backend commun.");
    process.exit(1);
  }
}

const { data: existingSite, error: existingSiteError } = await supabase
  .from("sites")
  .select("id")
  .eq("tenant_id", tenant.id)
  .order("created_at", { ascending: true })
  .limit(1)
  .maybeSingle();
if (existingSiteError) {
  console.error("Impossible de rechercher le site de la boutique.");
  process.exit(1);
}

const keyId = `mgs_${randomBytes(12).toString("base64url")}`;
const secret = randomBytes(32).toString("base64url");
const secretHash = createHash("sha256").update(secret).digest("hex");

let site = existingSite;
let createdSite = false;
if (!site) {
  const result = await supabase
    .from("sites")
    .insert({ name, tenant_id: tenant.id })
    .select("id")
    .single();
  site = result.data;
  createdSite = true;
  if (result.error || !site) {
    console.error("Impossible de créer le site dans la plateforme.");
    process.exit(1);
  }
}

const { error: credentialError } = await supabase.from("site_credentials").insert({
  site_id: site.id,
  key_id: keyId,
  secret_hash: secretHash,
});
if (credentialError) {
  if (createdSite) {
    const { error: cleanupError } = await supabase.from("sites").delete().eq("id", site.id);
    if (cleanupError) console.error("Le site est créé sans identifiant. Supprimez-le depuis le dashboard Supabase.");
  }
  console.error("Impossible d'enregistrer l'identifiant technique.");
  process.exit(1);
}

const { error: siteUpdateError } = await supabase
  .from("sites")
  .update({ name, key_id: keyId })
  .eq("id", site.id);
if (siteUpdateError) {
  const { error: credentialCleanupError } = await supabase
    .from("site_credentials")
    .delete()
    .eq("key_id", keyId);
  if (credentialCleanupError) console.error("Le nouvel identifiant n’a pas pu être supprimé automatiquement.");
  if (createdSite) {
    const { error: siteCleanupError } = await supabase.from("sites").delete().eq("id", site.id);
    if (siteCleanupError) console.error("Le site créé n’a pas pu être supprimé automatiquement.");
  }
  console.error("Impossible de lier l'identifiant technique au site.");
  process.exit(1);
}

const { error: revokeError } = await supabase
  .from("site_credentials")
  .update({ revoked_at: new Date().toISOString() })
  .eq("site_id", site.id)
  .neq("key_id", keyId)
  .is("revoked_at", null);

if (revokeError) {
  console.error("Attention : les anciens identifiants n’ont pas tous été révoqués.");
}
console.log("Identifiants affichés une seule fois. Copiez-les dans les secrets serveur du projet client :");
console.log(`MGS_SITE_KEY=${keyId}`);
console.log(`MGS_SITE_SECRET=${secret}`);
if (revokeError) process.exit(1);
