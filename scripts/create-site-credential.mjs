import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const [name, siteType = "custom", siteUrl = ""] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!name?.trim() || !url || !serviceRoleKey) {
  console.error("Usage : SUPABASE_SERVICE_ROLE_KEY=… NEXT_PUBLIC_SUPABASE_URL=… node scripts/create-site-credential.mjs \"Nom du client\" [boutique|vitrine|application|custom] [https://site.example]");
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
if (!["boutique", "vitrine", "application", "custom"].includes(siteType)) {
  console.error("Type de site invalide : boutique, vitrine, application ou custom.");
  process.exit(1);
}
if (siteUrl && !/^https?:\/\/[^/\s]+/i.test(siteUrl)) {
  console.error("L’adresse doit commencer par http:// ou https://.");
  process.exit(1);
}

const { data: tenantExistant, error: tenantError } = await supabase
  .from("tenants")
  .select("id")
  .eq("slug", tenantSlug)
  .maybeSingle();
if (tenantError) {
  console.error("Impossible de rechercher la boutique dans le backend commun.");
  process.exit(1);
}
if (tenantExistant) {
  console.error("Cet espace client existe déjà. Utilisez le tableau de bord pour gérer ses sites; aucun site existant ne sera réutilisé.");
  process.exit(1);
}

const keyId = `mgs_${randomBytes(12).toString("base64url")}`;
const secret = randomBytes(32).toString("base64url");
const secretHash = createHash("sha256").update(secret).digest("hex");
const { data: tenant, error: creationTenant } = await supabase
  .from("tenants")
  .insert({ slug: tenantSlug, name: name.trim() })
  .select("id")
  .single();
if (creationTenant || !tenant) {
  console.error("Impossible de créer l’espace client dans le backend commun.");
  process.exit(1);
}

const { data: site, error: creationSite } = await supabase.from("sites")
  .insert({ name: name.trim(), tenant_id: tenant.id, site_type: siteType, url: siteUrl || null, key_id: keyId })
  .select("id")
  .single();
if (creationSite || !site) {
  await supabase.from("tenants").delete().eq("id", tenant.id);
  console.error("Impossible de créer le site dans la plateforme.");
  process.exit(1);
}

const { error: credentialError } = await supabase.from("site_credentials").insert({
  site_id: site.id, key_id: keyId, secret_hash: secretHash,
});
if (credentialError) {
  await supabase.from("tenants").delete().eq("id", tenant.id);
  console.error("Impossible d'enregistrer l'identifiant technique.");
  process.exit(1);
}
console.log("Identifiants affichés une seule fois. Copiez-les dans les secrets serveur du projet client :");
console.log(`MGS_SITE_KEY=${keyId}`);
console.log(`MGS_SITE_SECRET=${secret}`);
