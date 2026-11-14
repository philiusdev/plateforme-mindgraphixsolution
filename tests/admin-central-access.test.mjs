import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../supabase/migrations/202611090002_centraliser_acces_administrateurs_boutiques.sql", import.meta.url),
  "utf8",
);

test("les anciens admins de boutique sont conservés dans le registre central", () => {
  assert.match(migration, /join royal_shop\.profiles profile on profile\.role = 'admin'/);
  assert.match(migration, /join faso_mode\.profiles profile on profile\.role = 'FASOMODE'/);
  assert.match(migration, /where public\.tenant_memberships\.role = 'customer'/);
});

test("l'autorisation boutique ne contourne plus la révocation centrale", () => {
  const royalShopFunction = migration.match(
    /create or replace function royal_shop\.is_admin\(\)[\s\S]*?\$\$;/,
  )?.[0];
  const fasoModeFunction = migration.match(
    /create or replace function faso_mode\.is_fasomode\(\)[\s\S]*?\$\$;/,
  )?.[0];

  assert.ok(royalShopFunction);
  assert.ok(fasoModeFunction);
  assert.match(royalShopFunction, /public\.is_tenant_admin\('royal-shop'\)/);
  assert.match(fasoModeFunction, /public\.is_tenant_admin\('faso-mode'\)/);
  assert.doesNotMatch(royalShopFunction, /royal_shop\.profiles/);
  assert.doesNotMatch(fasoModeFunction, /faso_mode\.profiles/);
});
