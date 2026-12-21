import assert from "node:assert/strict";
import test from "node:test";

const { validerEntitlementsCms, resumerLimitesCms } =
  await import("../lib/cms-entitlements.ts");

test("le contrat runtime exige les deux clefs modules et limits", () => {
  assert.equal(validerEntitlementsCms({}).ok, false);
  assert.equal(validerEntitlementsCms({ modules: [] }).ok, false);
  assert.equal(validerEntitlementsCms({ limits: {} }).ok, false);
  assert.equal(validerEntitlementsCms({ modules: [], limits: {} }).ok, true);
  assert.equal(validerEntitlementsCms({ modules: [], limits: {}, extra: true }).ok, false);
});

test("le contrat runtime rejette modules inconnus, limites inconnues et nombres invalides", () => {
  assert.equal(validerEntitlementsCms({
    modules: ["pages", "module_inconnu"],
    limits: {},
  }).ok, false);
  assert.equal(validerEntitlementsCms({
    modules: ["pages"],
    limits: { inconnue: 10 },
  }).ok, false);
  assert.equal(validerEntitlementsCms({
    modules: ["pages"],
    limits: { pages: -1 },
  }).ok, false);
  assert.equal(validerEntitlementsCms({
    modules: ["pages"],
    limits: { medias_mo: Number.NaN },
  }).ok, false);
});

test("le resume affiche seulement les limites numeriques configurees", () => {
  assert.deepEqual(resumerLimitesCms({
    modules: ["pages"],
    limits: {},
  }), []);
  assert.deepEqual(resumerLimitesCms({
    modules: ["pages", "catalogue"],
    limits: { pages: 100, produits: 500, medias_mo: 2048 },
  }), ["Pages : 100", "Produits : 500", "Medias (Mo) : 2048"]);
  assert.deepEqual(resumerLimitesCms({
    modules: [],
    limits: { produits: 0 },
  }), ["Produits : 0"]);
});
