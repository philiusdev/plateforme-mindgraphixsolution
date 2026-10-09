import assert from "node:assert/strict";
import test from "node:test";

import {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  estNiveauAdministration,
  niveauAtteint,
} from "../lib/niveaux-administration.ts";
import {
  PERMISSIONS_ADMINISTRATION,
  estPermissionAdministration,
  niveauPermission,
  roleAutorisePermission,
} from "../lib/permissions-administration.ts";

test("le niveau d'administration reste ordonne et cohérent", () => {
  assert.deepEqual(NIVEAUX_ADMINISTRATION, ["lecture", "admin", "superadmin"]);
  assert.equal(RANG_DES_NIVEAUX.lecture, 1);
  assert.equal(RANG_DES_NIVEAUX.admin, 2);
  assert.equal(RANG_DES_NIVEAUX.superadmin, 3);
  assert.equal(estNiveauAdministration("lecture"), true);
  assert.equal(estNiveauAdministration("manager"), false);
  assert.equal(niveauAtteint("admin", "lecture"), true);
  assert.equal(niveauAtteint("lecture", "admin"), false);
  assert.equal(niveauAtteint("superadmin", "admin"), true);
});

test("la matrice de permissions respecte les seuils des roles existants", () => {
  assert.equal(roleAutorisePermission("lecture", "sites.view"), true);
  assert.equal(roleAutorisePermission("lecture", "sites.manage"), false);
  assert.equal(roleAutorisePermission("admin", "sites.manage"), true);
  assert.equal(roleAutorisePermission("admin", "secrets.manage"), false);
  assert.equal(roleAutorisePermission("superadmin", "secrets.manage"), true);
  assert.equal(roleAutorisePermission("superadmin", "platform_admins.manage"), true);
  assert.equal(niveauPermission("development.edit"), "admin");
  assert.equal(niveauPermission("development.terminal"), "superadmin");
  assert.equal(niveauPermission("security.view"), "lecture");
});

test("les permissions inconnues sont refoulees sans ambiguite", () => {
  assert.equal(estPermissionAdministration("sites.view"), true);
  assert.equal(estPermissionAdministration("unknown.permission"), false);
  assert.ok(PERMISSIONS_ADMINISTRATION.includes("dashboard.view"));
  assert.ok(PERMISSIONS_ADMINISTRATION.includes("auth_email_branding.manage"));
});
