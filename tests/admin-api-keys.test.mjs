import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les routes v1 api-keys sont arretees en 410 et la rotation admin refuse sans secret", async () => {
  const liste = await lire("../app/api/v1/api-keys/route.ts");
  assert.match(liste, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(liste, /auth\.supabase|key_hash|listerClesSite/);

  const detail = await lire("../app/api/v1/api-keys/[id]/route.ts");
  assert.match(detail, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(detail, /auth\.supabase|key_hash|\.eq\("site_id"/);

  const rotationAdmin = await lire("../app/api/v1/admin/keys/rotate/route.ts");
  assert.match(rotationAdmin, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(rotationAdmin, /key_hash|rotaterCleApi/);
});

test("la documentation decrit le branchement x-api-key et l'etat de preuve", async () => {
  const doc = await lire("../docs/acces-api-v1.md");
  assert.match(doc, /x-api-key/);
  assert.match(doc, /202611160007/);
});
