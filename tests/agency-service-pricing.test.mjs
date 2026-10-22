import assert from "node:assert/strict";
import test from "node:test";

import { decrirePrixService } from "../lib/agency-shared-contract.ts";

test("a paid service without a catalog price is explicitly shown as quote-based", () => {
  const price = decrirePrixService({
    is_free: false,
    price_cents: null,
    currency: "XOF",
  });

  assert.equal(price.etat, "devis_en_attente");
  assert.equal(price.gratuit, false);
  assert.equal(price.a_payer, false);
  assert.equal(price.libelle, "Sur devis");
});

test("free and fixed-price services keep their existing labels and amounts", () => {
  const free = decrirePrixService({
    is_free: true,
    price_cents: null,
    currency: "XOF",
  });
  const fixed = decrirePrixService({
    is_free: false,
    price_cents: 250000,
    currency: "XOF",
  });

  assert.equal(free.libelle, "Inclus");
  assert.equal(fixed.etat, "chiffre");
  assert.equal(fixed.a_payer, true);
  assert.equal(fixed.montant_cents, 250000);
});
