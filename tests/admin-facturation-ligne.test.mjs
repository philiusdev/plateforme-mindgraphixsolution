import assert from "node:assert/strict";
import test from "node:test";

import { decrireFacturation } from "../lib/facturation-ligne.ts";
import { estEspaceAgence } from "../lib/espaces-libelles.ts";

const base = {
  subscription_status: "active",
  plan_name: "Formule Ligne",
  current_period_end: "2027-02-01T00:00:00.000Z",
  unpaid_invoices_count: 0,
  unpaid_invoices_amount_cents: 0,
};

test("resume absent ou illisible : aucun statut invente", () => {
  assert.equal(decrireFacturation(null), null);
  assert.equal(decrireFacturation(undefined), null);
});

test("abonnement actif sans impaye : vert, formule et echeance", () => {
  const ligne = decrireFacturation(base);
  assert.equal(ligne.libelle, "Actif");
  assert.equal(ligne.ton, "vert");
  assert.equal(ligne.plan, "Formule Ligne");
  assert.equal(ligne.echeance, "1 février 2027");
  assert.equal(ligne.impayes, null);
});

test("abonnement actif avec factures impayees : alerte orange et montant", () => {
  const ligne = decrireFacturation({
    ...base,
    unpaid_invoices_count: 2,
    unpaid_invoices_amount_cents: 5000000,
  });
  assert.equal(ligne.libelle, "Actif");
  assert.equal(ligne.ton, "orange");
  assert.equal(ligne.impayes.nombre, 2);
  assert.match(ligne.impayes.libelle, /^2 factures impayées · /);
  assert.match(ligne.impayes.libelle, /50\D?000/);
});

test("aucun abonnement et statuts connus ou inconnus", () => {
  const aucun = decrireFacturation({ ...base, subscription_status: "none", plan_name: null, current_period_end: null });
  assert.equal(aucun.libelle, "Aucun abonnement");
  assert.equal(aucun.ton, "neutre");
  assert.equal(decrireFacturation({ ...base, subscription_status: "past_due" }).ton, "orange");
  assert.equal(decrireFacturation({ ...base, subscription_status: "unpaid" }).ton, "rouge");
  assert.equal(decrireFacturation({ ...base, subscription_status: "canceled" }).libelle, "Résilié");
  assert.equal(decrireFacturation({ ...base, subscription_status: "inconnu" }).ton, "neutre");
});

test("compteurs negatifs ou non numeriques ignores", () => {
  const ligne = decrireFacturation({ ...base, unpaid_invoices_count: -3, unpaid_invoices_amount_cents: NaN });
  assert.equal(ligne.impayes, null);
});

test("seul l'espace agence est marque agence", () => {
  assert.equal(estEspaceAgence("mindgraphixsolution"), true);
  assert.equal(estEspaceAgence(" MindGraphixSolution "), true);
  assert.equal(estEspaceAgence("client-test"), false);
  assert.equal(estEspaceAgence(null), false);
});
