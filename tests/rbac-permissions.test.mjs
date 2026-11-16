import assert from "node:assert/strict";
import test from "node:test";

import {
  NIVEAUX_ADMINISTRATION,
  RANG_DES_NIVEAUX,
  estNiveauAdministration,
  niveauAtteint,
  roleAutoriseNiveau,
} from "../lib/niveaux-administration.ts";
import {
  filtrerMesuresParRole,
  PERMISSIONS_ADMINISTRATION,
  estPermissionAdministration,
  roleAutorisePermission,
} from "../lib/permissions-administration.ts";
import {
  ROLES_REGISTRE_DISPONIBLES,
  roleDepuisRegistre,
  roleVersRegistre,
} from "../lib/roles-administration.ts";

test("les six rôles sont reconnus et les rôles historiques ne le sont plus", () => {
  assert.deepEqual(NIVEAUX_ADMINISTRATION, [
    "owner",
    "administrator",
    "support",
    "developer",
    "accounting",
    "read_only",
  ]);
  assert.equal(RANG_DES_NIVEAUX.read_only, 1);
  assert.equal(RANG_DES_NIVEAUX.administrator, 3);
  assert.equal(RANG_DES_NIVEAUX.owner, 4);
  assert.equal(estNiveauAdministration("owner"), true);
  assert.equal(estNiveauAdministration("manager"), false);
  assert.equal(estNiveauAdministration("superadmin"), false);
  assert.equal(niveauAtteint("administrator", "read_only"), true);
  assert.equal(niveauAtteint("read_only", "administrator"), false);
  assert.equal(niveauAtteint("owner", "administrator"), true);
  assert.equal(niveauAtteint("support", "developer"), false);
  assert.equal(niveauAtteint("developer", "support"), false);
  assert.equal(roleAutoriseNiveau("administrator", "support"), true);
  assert.equal(roleAutoriseNiveau("support", "developer"), false);
});

test("chaque rôle métier reste confiné à ses permissions", () => {
  assert.equal(roleAutorisePermission("owner", "platform_admins.manage"), true);
  assert.equal(roleAutorisePermission("administrator", "platform_admins.manage"), false);
  assert.equal(roleAutorisePermission("administrator", "billing.manage"), true);
  assert.equal(roleAutorisePermission("support", "support.manage"), true);
  assert.equal(roleAutorisePermission("support", "billing.view"), false);
  assert.equal(roleAutorisePermission("developer", "development.edit"), true);
  assert.equal(roleAutorisePermission("developer", "development.terminal"), true);
  assert.equal(roleAutorisePermission("developer", "support.view"), false);
  assert.equal(roleAutorisePermission("accounting", "billing.manage"), true);
  assert.equal(roleAutorisePermission("accounting", "sites.manage"), false);
  assert.equal(roleAutorisePermission("support", "support.view"), true);
  assert.equal(roleAutorisePermission("support", "billing.view"), false);
  assert.equal(roleAutorisePermission("accounting", "billing.view"), true);
  assert.equal(roleAutorisePermission("accounting", "support.view"), false);
  assert.equal(roleAutorisePermission("developer", "vercel.view"), true);
  assert.equal(roleAutorisePermission("developer", "billing.view"), false);
  assert.equal(roleAutorisePermission("read_only", "support.view"), true);
  assert.equal(roleAutorisePermission("read_only", "billing.view"), true);
  assert.equal(roleAutorisePermission("read_only", "billing.view"), true);
  assert.equal(roleAutorisePermission("read_only", "billing.manage"), false);
  assert.equal(roleAutorisePermission("read_only", "sites.manage"), false);
});

test("les permissions inconnues sont refoulees sans ambiguite", () => {
  assert.equal(estPermissionAdministration("sites.view"), true);
  assert.equal(estPermissionAdministration("unknown.permission"), false);
  assert.ok(PERMISSIONS_ADMINISTRATION.includes("dashboard.view"));
  assert.equal(estPermissionAdministration("auth_email_branding.manage"), false);
});

test("les mesures du tableau de bord suivent les permissions de chaque rôle", () => {
  const mesures = {
    active_tenants: 12,
    total_sites: 8,
    live_sites: 6,
    unreachable_sites: 1,
    idle_sites: 1,
    open_leads: 3,
    open_tickets: 5,
    failed_operations: 2,
  };

  assert.deepEqual(filtrerMesuresParRole("support", mesures), {
    active_tenants: 12,
    total_sites: 8,
    live_sites: 6,
    unreachable_sites: 1,
    idle_sites: 1,
    open_leads: 3,
    open_tickets: 5,
    failed_operations: 2,
  });
  assert.deepEqual(filtrerMesuresParRole("accounting", mesures), {
    active_tenants: 12,
    total_sites: null,
    live_sites: null,
    unreachable_sites: null,
    idle_sites: null,
    open_leads: null,
    open_tickets: null,
    failed_operations: null,
  });
  assert.deepEqual(filtrerMesuresParRole("developer", mesures), {
    active_tenants: 12,
    total_sites: 8,
    live_sites: 6,
    unreachable_sites: 1,
    idle_sites: 1,
    open_leads: null,
    open_tickets: null,
    failed_operations: 2,
  });
});

test("les rôles historiques sont normalisés et les six rôles sont stockables", () => {
  assert.deepEqual(ROLES_REGISTRE_DISPONIBLES, [
    "owner",
    "administrator",
    "support",
    "developer",
    "accounting",
    "read_only",
  ]);
  assert.equal(roleDepuisRegistre("superadmin"), "owner");
  assert.equal(roleDepuisRegistre("admin"), "administrator");
  assert.equal(roleDepuisRegistre("lecture"), "read_only");
  assert.equal(roleDepuisRegistre("support"), "support");
  assert.equal(roleDepuisRegistre("role_inconnu"), null);
  assert.equal(roleVersRegistre("owner"), "owner");
  assert.equal(roleVersRegistre("administrator"), "administrator");
  assert.equal(roleVersRegistre("support"), "support");
  assert.equal(roleVersRegistre("developer"), "developer");
  assert.equal(roleVersRegistre("accounting"), "accounting");
  assert.equal(roleVersRegistre("read_only"), "read_only");
  assert.equal(roleAutorisePermission(roleDepuisRegistre("superadmin"), "platform_admins.manage"), true);
  assert.equal(roleAutorisePermission(roleDepuisRegistre("admin"), "agency.manage"), true);
  assert.equal(roleAutorisePermission(roleDepuisRegistre("lecture"), "agency.view"), true);
  assert.equal(roleAutorisePermission(roleDepuisRegistre("lecture"), "agency.manage"), false);
});
