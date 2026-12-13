import assert from "node:assert/strict";
import test from "node:test";

import {
  FAMILLES_CIBLE_ALERTE,
  lireCibleAlerte,
} from "../components/admin/cible-alerte.ts";

test("cible : une cible bien formee est acceptee telle quelle", () => {
  assert.deepEqual(lireCibleAlerte({ famille: "site", id: "b7c9d3a4-5e2f-4a1b-9c8d-1e2f3a4b5c6d", libelle: "Boutique Awa" }), {
    famille: "site",
    id: "b7c9d3a4-5e2f-4a1b-9c8d-1e2f3a4b5c6d",
    libelle: "Boutique Awa",
  });
  assert.deepEqual(lireCibleAlerte({ famille: "ticket", id: "9f1e2d3c-4b5a-6978-8790-aabbccddeeff" }), {
    famille: "ticket",
    id: "9f1e2d3c-4b5a-6978-8790-aabbccddeeff",
  });
  assert.deepEqual(lireCibleAlerte({ famille: "demande", id: "123e4567-e89b-12d3-a456-426655440000" }), {
    famille: "demande",
    id: "123e4567-e89b-12d3-a456-426655440000",
  });
  assert.deepEqual(lireCibleAlerte({ famille: "agency-request", id: "123e4567-e89b-12d3-a456-426655440000" }), {
    famille: "agency-request",
    id: "123e4567-e89b-12d3-a456-426655440000",
  });
  assert.deepEqual(lireCibleAlerte({ famille: "client", id: "123e4567-e89b-12d3-a456-426655440000" }), {
    famille: "client",
    id: "123e4567-e89b-12d3-a456-426655440000",
  });
  assert.deepEqual(lireCibleAlerte({ famille: "facture", id: "123e4567-e89b-12d3-a456-426655440000" }), {
    famille: "facture",
    id: "123e4567-e89b-12d3-a456-426655440000",
  });
});

test("cible : une famille inconnue ou un id hors domaine sont refuses net", () => {
  assert.equal(lireCibleAlerte({ famille: "inconnue", id: "abc123" }), undefined);
  assert.equal(lireCibleAlerte({ famille: "facture", id: "../admin" }), undefined);
  assert.equal(lireCibleAlerte({ famille: "site", id: "../admin" }), undefined);
  assert.equal(lireCibleAlerte({ famille: "site", id: "site avec espace" }), undefined);
  assert.equal(lireCibleAlerte({ famille: "site", id: "" }), undefined);
  assert.equal(lireCibleAlerte({ famille: "site", id: 42 }), undefined);
  assert.equal(lireCibleAlerte({ famille: 12, id: "abc" }), undefined);
});

test("cible : les cles en trop sont retirees, jamais propagees", () => {
  const cible = lireCibleAlerte({
    famille: "site",
    id: "abc123",
    libelle: "Boutique",
    token: "ne-doit-pas-voyager",
    autre: { objet: true },
  });
  assert.deepEqual(cible, { famille: "site", id: "abc123", libelle: "Boutique" });
  assert.equal("token" in cible, false);
});

test("cible : le libelle est borne a 120 caracteres", () => {
  const cible = lireCibleAlerte({ famille: "site", id: "abc123", libelle: "é".repeat(300) });
  assert.equal(cible.libelle.length, 120);
});

test("cible : une valeur absente ou malformee rend undefined, sans lever", () => {
  assert.equal(lireCibleAlerte(undefined), undefined);
  assert.equal(lireCibleAlerte(null), undefined);
  assert.equal(lireCibleAlerte("site"), undefined);
  assert.equal(lireCibleAlerte(["site"]), undefined);
  assert.equal(lireCibleAlerte({ famille: "site" }), undefined);
  assert.equal(lireCibleAlerte({ id: "abc123" }), undefined);
});

test("cible : la liste des familles est fermee et connue", () => {
  assert.deepEqual([...FAMILLES_CIBLE_ALERTE], ["site", "ticket", "demande", "agency-request", "client", "facture"]);
});
