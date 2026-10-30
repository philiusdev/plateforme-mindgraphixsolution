import assert from "node:assert/strict";
import test from "node:test";

import {
  instantaneAuditTicket,
  roleAutoriseAttributionTicket,
  roleAutoriseSuppressionDevis,
  roleAutoriseSuppressionTicket,
  ticketSupprimableParSupport,
} from "../lib/admin-ticket-policy.ts";

test("seuls les roles actifs de support peuvent etre affectes a un ticket", () => {
  for (const role of ["owner", "administrator", "support"]) {
    assert.equal(roleAutoriseAttributionTicket(role), true);
  }
  for (const role of ["developer", "accounting", "read_only", "admin", "superadmin", null]) {
    assert.equal(roleAutoriseAttributionTicket(role), false);
  }
});

test("le support ne peut supprimer que les tickets actifs", () => {
  for (const status of ["ouvert", "en_cours"]) {
    assert.equal(ticketSupprimableParSupport(status), true);
  }
  for (const status of ["resolu", "termine", "inconnu", null]) {
    assert.equal(ticketSupprimableParSupport(status), false);
  }
});

test("la suppression d'une demande exige support.manage et preserve les dossiers agence", () => {
  for (const role of ["owner", "administrator", "support"]) {
    assert.equal(roleAutoriseSuppressionDevis(role, { status: "nouveau" }), true);
    assert.equal(roleAutoriseSuppressionDevis(role, { status: "termine" }), true);
    assert.equal(roleAutoriseSuppressionDevis(role, { status: "converti" }), false);
    assert.equal(roleAutoriseSuppressionDevis(role, { status: "transfere_agence" }), false);
  }
  for (const role of ["developer", "accounting", "read_only", null]) {
    assert.equal(roleAutoriseSuppressionDevis(role, { status: "nouveau" }), false);
  }
});

test("la suppression d'un ticket suit le role et le statut appliques par l'API", () => {
  for (const status of ["ouvert", "en_cours", "resolu"]) {
    assert.equal(roleAutoriseSuppressionTicket("owner", { status }), true);
    assert.equal(roleAutoriseSuppressionTicket("administrator", { status }), true);
  }
  for (const status of ["ouvert", "en_cours"]) {
    assert.equal(roleAutoriseSuppressionTicket("support", { status }), true);
  }
  assert.equal(roleAutoriseSuppressionTicket("support", { status: "resolu" }), false);
  for (const role of ["developer", "accounting", "read_only", null]) {
    assert.equal(roleAutoriseSuppressionTicket(role, { status: "ouvert" }), false);
  }
});

test("l'instantane d'audit d'un ticket exclut les donnees personnelles du demandeur", () => {
  assert.deepEqual(
    instantaneAuditTicket({
      status: "ouvert",
      priority: "urgent",
      assigned_to: "support@mgs.local",
      requester_name: "Identite confidentielle",
      requester_email: "client@example.test",
      message: "Contenu prive",
    }),
    {
      status: "ouvert",
      priority: "urgent",
      assigned_to: "support@mgs.local",
      archived_at: undefined,
    },
  );
});
