import assert from "node:assert/strict";
import test from "node:test";

import {
  instantaneAuditTicket,
  roleAutoriseAttributionTicket,
} from "../lib/admin-ticket-policy.ts";

test("seuls les roles actifs de support peuvent etre affectes a un ticket", () => {
  for (const role of ["owner", "administrator", "support"]) {
    assert.equal(roleAutoriseAttributionTicket(role), true);
  }
  for (const role of ["developer", "accounting", "read_only", "admin", "superadmin", null]) {
    assert.equal(roleAutoriseAttributionTicket(role), false);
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
    },
  );
});
