import assert from "node:assert/strict";
import test from "node:test";

import {
  lireDiagnosticRoyalShop,
  lireReponseDiagnosticRoyalShop,
  verifierPageConnexionRoyalShop,
} from "../lib/royal-shop-readiness.ts";

const sondeBoutique = {
  status: "degraded",
  service: "royal-shop",
  database: "ok",
  checks: {
    catalog: "empty",
    payments: "ok",
    pickup: "ok",
    intercityShipping: "missing",
  },
  counts: {
    inStockProducts: 0,
    activePaymentMethods: 1,
    sellerCities: 1,
    activeTransporters: 0,
  },
  issues: ["catalog", "intercityShipping"],
};

test("le diagnostic signale un catalogue vide et l’absence de transporteur actif", () => {
  const diagnostic = lireDiagnosticRoyalShop(sondeBoutique, 120);

  assert.equal(diagnostic?.status, "degrade");
  assert.match(diagnostic?.resume ?? "", /Aucun produit actif en stock/);
  assert.match(diagnostic?.resume ?? "", /Aucun transporteur actif/);
  assert.equal(diagnostic?.controles.find(({ nom }) => nom === "Catalogue")?.ok, false);
  assert.equal(diagnostic?.controles.find(({ nom }) => nom === "Transport interurbain")?.ok, false);
});

test("une erreur de rendu RSC est signalée même si la page répond HTTP 200", () => {
  const resultat = verifierPageConnexionRoyalShop(200, '12:E{"digest":"4072898617"}');
  const resultatFluxHTML = verifierPageConnexionRoyalShop(
    200,
    '...\\n12:E{\\"digest\\":\\"4072898617\\"}\\n1d:I[...]',
  );

  assert.equal(resultat.ok, false);
  assert.match(resultat.detail, /erreur de rendu serveur/);
  assert.equal(resultatFluxHTML.ok, false);
});

test("une page de connexion rendue normalement est considérée opérationnelle", () => {
  const resultat = verifierPageConnexionRoyalShop(200, "<h1>Ravie de vous retrouver</h1>");

  assert.equal(resultat.ok, true);
});

test("une réponse invalide ne devient jamais un diagnostic opérationnel", () => {
  assert.equal(lireDiagnosticRoyalShop({ ...sondeBoutique, service: "autre" }, 10), null);
  assert.equal(lireReponseDiagnosticRoyalShop({ status: "ok" }), null);
});
