import assert from "node:assert/strict";
import test from "node:test";

import { diagnostiquerSondeSite } from "../lib/site-health-contract.ts";

test("une route HTML ou une ancienne sonde saine ne devient pas une panne de site", () => {
  const html = diagnostiquerSondeSite("boutique", {
    status: 200,
    body: "<!doctype html><html><body>Faso Mode</body></html>",
  });
  const ancienneSonde = diagnostiquerSondeSite("vitrine", {
    status: 200,
    body: JSON.stringify({ status: "ok", version: "0.0.0" }),
  });

  assert.equal(html.statut, "inconnu");
  assert.equal(html.controles[0]?.ok, null);
  assert.match(html.controles[0]?.detail ?? "", /ne fournit pas de sonde JSON/);
  assert.equal(ancienneSonde.statut, "inconnu");
  assert.equal(ancienneSonde.controles[0]?.ok, null);
  assert.match(ancienneSonde.controles[0]?.detail ?? "", /ancien format/);
});

test("l’ancien diagnostic Royal Shop est converti en contrôles métier exploitables", () => {
  const royal = diagnostiquerSondeSite("boutique", {
    status: 200,
    body: JSON.stringify({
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
    }),
  });

  assert.equal(royal.statut, "degrade");
  assert.equal(royal.controles[0]?.type, "information");
  assert.equal(royal.controles.find(({ nom }) => nom === "Catalogue")?.ok, false);
  assert.match(
    royal.controles.find(({ nom }) => nom === "Catalogue")?.detail ?? "",
    /Aucun produit actif en stock/,
  );
  assert.equal(royal.controles.find(({ nom }) => nom === "Transport interurbain")?.ok, false);
});

test("le contrat générique MGS valide reste contrôlé strictement", () => {
  const actuel = diagnostiquerSondeSite("boutique", {
    status: 200,
    body: JSON.stringify({
      status: "ok",
      service: "mgs-client-site",
      site_type: "boutique",
      checks: { configuration: "ok", business: "not_configured" },
    }),
  });
  const typeIncorrect = diagnostiquerSondeSite("vitrine", {
    status: 200,
    body: JSON.stringify({
      status: "ok",
      service: "mgs-client-site",
      site_type: "boutique",
      checks: { configuration: "ok", business: "not_configured" },
    }),
  });

  assert.equal(actuel.statut, "ok");
  assert.equal(actuel.controles[0]?.ok, true);
  assert.equal(typeIncorrect.statut, "inconnu");
});
