import assert from "node:assert/strict";
import test from "node:test";

import { roleAutorisePermission } from "../lib/permissions-administration.ts";

test("les integrations de la fiche site sont reservees aux roles autorises", () => {
  for (const role of ["owner", "administrator", "developer", "read_only"]) {
    assert.equal(roleAutorisePermission(role, "development.view"), true, `${role} doit pouvoir lire les integrations`);
  }
  for (const role of ["support", "accounting"]) {
    assert.equal(roleAutorisePermission(role, "development.view"), false, `${role} ne doit pas voir les integrations`);
  }
});
