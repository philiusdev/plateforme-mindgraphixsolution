import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { chiffrerSecretTOTP, dechiffrerSecretTOTP } from "../lib/admin-totp.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les secrets TOTP sont chiffres et lies a la cle serveur", () => {
  const cleInitiale = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "cle-de-test";
  try {
    const secret = "JBSWY3DPEHPK3PXP";
    const chiffre = chiffrerSecretTOTP(secret);
    assert.ok(chiffre);
    assert.notEqual(chiffre.ciphertext, secret);
    assert.equal(dechiffrerSecretTOTP(chiffre), secret);
    assert.equal(dechiffrerSecretTOTP({ ...chiffre, tag: "0".repeat(32) }), null);

    process.env.SUPABASE_SERVICE_ROLE_KEY = "autre-cle";
    assert.equal(dechiffrerSecretTOTP(chiffre), null);
  } finally {
    if (cleInitiale === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = cleInitiale;
  }
});

test("la reauthentification critique exige un facteur TOTP configure et recent", async () => {
  const garde = await lire("../lib/admin-step-up-http.ts");
  assert.match(garde, /\.from\("admin_authenticators"\)/);
  assert.match(garde, /data\?\.verified !== true/);
  assert.match(garde, /AUTHENTIFICATEUR_A_CONFIGURER/);
  assert.match(garde, /reauthentificationRecente\(request, email\)/);
  const gardeCritique = garde.match(/export async function exigerReauthentification[\s\S]*$/)?.[0];
  assert.ok(gardeCritique, "la garde critique doit être une fonction asynchrone explicite");
  assert.doesNotMatch(gardeCritique, /exigerCodeSecurite|confirmationEmailRequise/);

  const route = await lire("../app/api/admin/authenticator/route.ts");
  assert.match(route, /exigerCodePersonnel\(request, email\)/);
  assert.match(route, /verifierCodeTOTP\(secret, parsed\.data\.code\)/);
  assert.match(route, /cookieReauthentificationNom\(\)/);
  assert.match(route, /consommerLimiteConnexion\("verification", request, email\)/);
  assert.match(route, /Cache-Control.*no-store, private/);
});
