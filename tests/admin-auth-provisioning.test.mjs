import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const registre = readFileSync(
  new URL("../app/api/admin/registre/route.ts", import.meta.url),
  "utf8",
);
const edge = readFileSync(
  new URL("../supabase/functions/auth-email-start/index.ts", import.meta.url),
  "utf8",
);
const migration = readFileSync(
  new URL("../supabase/migrations/202611200001_handle_new_user_comptes_admin.sql", import.meta.url),
  "utf8",
);
const health = readFileSync(
  new URL("../app/api/health/route.ts", import.meta.url),
  "utf8",
);

test("les comptes admin sont provisionnes avec le tenant mgs", () => {
  assert.match(
    registre,
    /createUser\(\{[\s\S]{0,180}user_metadata: \{ tenant: "mgs" \}/,
  );
  assert.match(
    edge,
    /selectedBrand === "mgs"[\s\S]{0,900}user_metadata: \{ tenant: "mgs" \}/,
  );
});

test("le declencheur ne rabat pas un tenant explicite inconnu sur Faso Mode", () => {
  assert.match(migration, /v_tenant_demande text := nullif\(new\.raw_user_meta_data->>'tenant', ''\)/);
  assert.match(
    migration,
    /if v_tenant_id is null then[\s\S]{0,300}if v_tenant_demande is not null then[\s\S]{0,80}return new;/,
  );
  assert.match(migration, /if v_tenant in \('faso_mode', 'royal_shop'\) then/);
});

test("la sonde de sante attend la nouvelle migration", () => {
  assert.match(health, /DERNIERE_MIGRATION_ATTENDUE = "202611200001"/);
});
