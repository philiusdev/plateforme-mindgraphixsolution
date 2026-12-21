import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (relative) =>
  readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

test("le panneau formule configure des entitlements CMS valides", () => {
  const source = lire("components/admin-billing-formules.tsx");
  assert.match(source, /MODULES_CMS/);
  assert.match(source, /cms_entitlements/);
  assert.match(source, /medias_mo/);
  assert.match(source, /Limites CMS/);
  assert.doesNotMatch(source, /cms_entitlements:\s*\{[^}]*plan_name/);
});

test("le contrat partage expose les modules CMS sans utiliser features comme acces", () => {
  const source = lire("lib/agency-shared-contract.ts");
  assert.match(source, /MODULES_CMS/);
  assert.match(source, /cms_entitlements/);
  assert.match(source, /reglages_application/);
});

test("la route plateforme valide strictement les entitlements CMS", () => {
  const source = lire("app/api/admin/agency/formules/route.ts");
  assert.match(source, /schemaEntitlementsCms/);
  assert.match(source, /medias_mo/);
  assert.match(source, /Les droits CMS ou leurs limites sont invalides/);
});
