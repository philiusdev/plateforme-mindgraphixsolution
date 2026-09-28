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
const keyId = `mgs_${randomBytes(12).toString("base64url")}`;
const secret = randomBytes(32).toString("base64url");
const secretHash = createHash("sha256").update(secret).digest("hex");

const { data: site, error: siteError } = await supabase
  .from("sites")
  .insert({ name, key_id: keyId })
  .select("id")
  .single();
if (siteError) {
  console.error("Impossible de créer le site dans la plateforme.");
  process.exit(1);
}

const { error: credentialError } = await supabase.from("site_credentials").insert({
  site_id: site.id,
  key_id: keyId,
  secret_hash: secretHash,
});
if (credentialError) {
  const { error: cleanupError } = await supabase.from("sites").delete().eq("id", site.id);
  if (cleanupError) console.error("Le site est créé sans identifiant. Supprimez-le depuis le dashboard Supabase.");
  console.error("Impossible d'enregistrer l'identifiant technique.");
  process.exit(1);
}

console.log("Identifiants affichés une seule fois. Copiez-les dans les secrets serveur du projet client :");
console.log(`MGS_SITE_KEY=${keyId}`);
console.log(`MGS_SITE_SECRET=${secret}`);
