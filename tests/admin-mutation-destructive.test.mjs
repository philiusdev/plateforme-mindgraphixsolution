import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTIONS_DESTRUCTRICES,
  STATUTS_ABONNEMENT_FIN,
  diagnostiquerActionDestructrice,
} from "../lib/admin-mutation-destructive.ts";

test("la table destructrice est explicite et non vide", () => {
  // La table fait autorite : si elle retrecit, un test doit le voir.
  assert.equal(ACTIONS_DESTRUCTRICES.length, 10);
  assert.deepEqual([...STATUTS_ABONNEMENT_FIN], ["canceled", "past_due", "unpaid"]);
});

test("un abonné basculé en impayé ou annulé est une action destructrice", () => {
  for (const status of ["canceled", "past_due", "unpaid"]) {
    const diagnostic = diagnostiquerActionDestructrice({ kind: "billing_subscription", status });
    assert.equal(diagnostic.destructrice, true, status);
    assert.equal(diagnostic.raison, "abonnement_resilie");
  }
  // Une reactivation ou une periode allongee est un geste courant.
  assert.equal(diagnostiquerActionDestructrice({ kind: "billing_subscription", status: "active" }).destructrice, false);
  assert.equal(diagnostiquerActionDestructrice({ kind: "billing_subscription", status: "trialing" }).destructrice, false);
  // Une resilience programmee a l'echeance est la meme famille.
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "billing_subscription", status: "active", cancel_at_period_end: true }),
    { destructrice: true, raison: "resiliation_programmee" },
  );
});

test("« Couper l'accès » bascule require_active_subscription dans les deux sens", () => {
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "billing_settings", require_active_subscription: true }),
    { destructrice: true, raison: "coupure_acces" },
  );
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "billing_settings", require_active_subscription: false }),
    { destructrice: true, raison: "coupure_acces" },
  );
});

test("une facture encaissée ou effacée est destructrice ; une facture ouverte ne l’est pas", () => {
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "billing_invoice", status: "paid" }),
    { destructrice: true, raison: "encaissement_facture" },
  );
  for (const status of ["void", "uncollectible"]) {
    assert.deepEqual(
      diagnostiquerActionDestructrice({ kind: "billing_invoice", status }),
      { destructrice: true, raison: "creance_effacee" },
    );
  }
  assert.equal(diagnostiquerActionDestructrice({ kind: "billing_invoice", status: "open" }).destructrice, false);
});

test("retirer un administrateur d'espace reste destructeur", () => {
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "site_admin" }),
    { destructrice: true, raison: "retrait_administrateur" },
  );
});

test("suspendre un client est destructeur ; le réactiver ne l’est pas", () => {
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "tenant", status: "suspended" }),
    { destructrice: true, raison: "suspension_client" },
  );
  assert.equal(diagnostiquerActionDestructrice({ kind: "tenant", status: "active" }).destructrice, false);
});

test("archiver un site est destructeur ; ses autres modifications sont courantes", () => {
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "site", archived_at: "2026-11-18T00:00:00.000Z" }),
    { destructrice: true, raison: "archivage_site" },
  );
  assert.equal(diagnostiquerActionDestructrice({ kind: "site", name: "Renommé" }).destructrice, false);
  // `archived_at !== undefined` dans les deux sens : poser la date archive,
  // poser NULL rouvre le site au public — la règle littérale du propriétaire
  // traite les deux comme l'archivage, donc comme destructeurs.
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "site", archived_at: null }),
    { destructrice: true, raison: "archivage_site" },
  );
});

test("l'importance critique est destructrice (vitrine et annonce)", () => {
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "agency_vitrine", severity: "critical" }),
    { destructrice: true, raison: "vitrine_critique" },
  );
  assert.deepEqual(
    diagnostiquerActionDestructrice({ kind: "announcement", severity: "critical" }),
    { destructrice: true, raison: "annonce_critique" },
  );
  assert.equal(diagnostiquerActionDestructrice({ kind: "announcement", severity: "warning" }).destructrice, false);
  assert.equal(diagnostiquerActionDestructrice({ kind: "agency_vitrine", severity: "info" }).destructrice, false);
});

test("les gestes courants de la console ne sont pas destructeurs", () => {
  for (const kind of ["site", "ticket", "lead", "offer", "announcement"]) {
    assert.equal(diagnostiquerActionDestructrice({ kind }).destructrice, false, kind);
  }
});
