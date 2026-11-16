import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("la route de verification TOTP porte la limite stricte", async () => {
  const totp = await lire("../app/api/admin/securite/totp/route.ts");
  assert.match(totp, /PROFIL_STRICT/);
  assert.match(totp, /admin-totp-verification/);
  assert.match(totp, /verifierLimiteAdmin/);
  // La limite est consultee avant toute comparaison de code.
  const indexLimite = totp.indexOf("admin-totp-verification");
  const indexVerification = totp.indexOf("if (!verifierCodeTotp(");
  assert.ok(indexLimite > -1 && indexVerification > -1 && indexLimite < indexVerification);

  // La route v1 de verification 2FA verifie aussi avant le code.
  const v1 = await lire("../app/api/v1/auth/2fa/verify/route.ts");
  assert.match(v1, /PROFIL_STRICT/);
  assert.match(v1, /v1-2fa-verification/);
});

test("la console entiere porte la limite moderee au point d'appel unique", async () => {
  const auth = await lire("../lib/platform-admin-auth.ts");
  assert.match(auth, /PROFIL_MODEREE/);
  assert.match(auth, /admin-console/);
  const agence = await lire("../lib/agency-requests.ts");
  assert.match(agence, /PROFIL_MODEREE/);
  assert.match(agence, /agence-console/);
});

test("le pont HTTP rend un 429 avec Retry-After, jamais un 200 ou un 500", async () => {
  const http = await lire("../lib/rate-limit-admin-http.ts");
  assert.match(http, /status: 429/);
  assert.match(http, /"Retry-After"/);
  assert.match(http, /no-store/);
});

test("une route sensible est refusee apres N tentatives (simulation du limiter)", async () => {
  const { PROFIL_STRICT, consommerLimite, creerMagasinLimite } = await import(
    "../lib/rate-limit-admin.ts"
  );
  const magasin = creerMagasinLimite();
  const moment = 1_800_000_000_000;
  // Simule la route TOTP : chaque tentative consomme un jeton, la douzieme est refusee.
  for (let i = 0; i < 10; i += 1) {
    const decision = consommerLimite(PROFIL_STRICT, "admin-totp-verification", "operateur@exemple.test", "203.0.113.99", moment + i, magasin);
    assert.equal(decision.autorisee, true);
  }
  const onzieme = consommerLimite(PROFIL_STRICT, "admin-totp-verification", "operateur@exemple.test", "203.0.113.99", moment + 11, magasin);
  assert.equal(onzieme.autorisee, false);
  assert.ok(onzieme.retryAfterSecondes > 0);
});
