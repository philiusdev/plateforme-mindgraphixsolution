import assert from "node:assert/strict";
import test from "node:test";

import { famillesRechercheAutorisees } from "../lib/admin-search-access.ts";
import { roleAutorisePermission } from "../lib/permissions-administration.ts";

test("la recherche globale ne lit que les familles autorisees par le role", () => {
  assert.deepEqual(famillesRechercheAutorisees("owner"), [
    "sites", "espaces", "activite", "devis", "tickets", "demandes", "factures",
  ]);
  assert.deepEqual(famillesRechercheAutorisees("administrator"), [
    "sites", "espaces", "activite", "devis", "tickets", "demandes", "factures",
  ]);
  assert.deepEqual(famillesRechercheAutorisees("support"), [
    "sites", "espaces", "devis", "tickets",
  ]);
  assert.deepEqual(famillesRechercheAutorisees("developer"), ["sites", "espaces"]);
  assert.deepEqual(famillesRechercheAutorisees("accounting"), [
    "espaces", "demandes", "factures",
  ]);
  assert.deepEqual(famillesRechercheAutorisees("read_only"), [
    "sites", "espaces", "activite", "devis", "tickets", "demandes", "factures",
  ]);
});

test("seuls les roles avec la permission globale disposent du champ de recherche", () => {
  assert.equal(roleAutorisePermission("owner", "global_search.view"), true);
  assert.equal(roleAutorisePermission("administrator", "global_search.view"), true);
  assert.equal(roleAutorisePermission("support", "global_search.view"), true);
  assert.equal(roleAutorisePermission("read_only", "global_search.view"), true);
  assert.equal(roleAutorisePermission("developer", "global_search.view"), false);
  assert.equal(roleAutorisePermission("accounting", "global_search.view"), false);
});
