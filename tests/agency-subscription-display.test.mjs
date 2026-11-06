import assert from "node:assert/strict";
import test from "node:test";

import { construireReponseAbonnement } from "../lib/agency-shared-contract.ts";

const MAINTENANT = "2026-11-06T10:00:00.000Z";
const FIN_PERIODE = "2026-12-06T10:00:00.000Z";

function presenter(abonnement) {
  return construireReponseAbonnement(abonnement, null, MAINTENANT).abonnement;
}

test("a missing subscription is not shown as renewing", () => {
  const affiche = presenter(null);

  assert.equal(affiche.statut, "aucun");
  assert.equal(affiche.actif, false);
  assert.equal(affiche.se_renouvelle, false);
});

test("a canceled subscription is not shown as renewing", () => {
  const affiche = presenter({
    status: "canceled",
    current_period_end: FIN_PERIODE,
    cancel_at_period_end: false,
  });

  assert.equal(affiche.actif, false);
  assert.equal(affiche.resilie, true);
  assert.equal(affiche.se_renouvelle, false);
});

test("an active subscription renews only when cancellation is not scheduled", () => {
  const base = {
    status: "active",
    current_period_end: FIN_PERIODE,
    cancel_at_period_end: false,
  };

  assert.equal(presenter(base).se_renouvelle, true);
  assert.equal(presenter({ ...base, cancel_at_period_end: true }).se_renouvelle, false);
});
