import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("la route v1 de verification 2FA est retiree au profit de Better Auth", async () => {
  // La route historique de la console a ete retiree avec les tables TOTP
  // legacy ; la verification des codes de la console est desormais celle de
  // Better Auth via /api/auth/two-factor/*. La limite stricte vit cote
  // Better Auth / mgs-vps, pas dans cette route supprimee : elle repond 410
  // explicite et ne controle aucun code.
  const v1 = await lire("../app/api/v1/auth/2fa/verify/route.ts");
  assert.match(v1, /DEUX_FACTEURS_BETTER_AUTH/);
  assert.match(v1, /status:\s*410/);
  assert.doesNotMatch(v1, /verifierEtActiver2FA\(|PROFIL_STRICT|verifierLimiteAdmin|@supabase\//);
});

test("la console entiere porte la limite moderee au point d'appel unique", async () => {
  const auth = await lire("../lib/platform-admin-auth.ts");
  assert.match(auth, /PROFIL_MODEREE/);
  assert.match(auth, /admin-console/);
  // L'ancienne garde agence (agency-requests) est retiree : les routes
  // agence relaiees passent par requirePlatformPermission, donc par ce
  // meme point d'appel unique, et ne portent plus leur propre limite.
  const agence = await lire("../lib/agency-requests.ts");
  assert.match(agence, /AGENCE_METIER_NON_PORTE/);
  assert.doesNotMatch(agence, /PROFIL_MODEREE|agence-console|@supabase\//);
  const routeDemandes = await lire("../app/api/admin/agency/requests/route.ts");
  assert.match(routeDemandes, /requirePlatformPermission/);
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
  // Simule la route v1 de verification 2FA : chaque tentative consomme un
  // jeton, la douzieme est refusee.
  for (let i = 0; i < 10; i += 1) {
    const decision = consommerLimite(PROFIL_STRICT, "v1-2fa-verification", "operateur@exemple.test", "203.0.113.99", moment + i, magasin);
    assert.equal(decision.autorisee, true);
  }
  const onzieme = consommerLimite(PROFIL_STRICT, "v1-2fa-verification", "operateur@exemple.test", "203.0.113.99", moment + 11, magasin);
  assert.equal(onzieme.autorisee, false);
  assert.ok(onzieme.retryAfterSecondes > 0);
});
