import assert from "node:assert/strict";
import test from "node:test";

import { ongletDepuisFragment } from "../components/admin/contrat.ts";

test("fragment d'onglet : un identifiant connu ouvre l'onglet", () => {
  assert.equal(ongletDepuisFragment("#sites"), "sites");
  assert.equal(ongletDepuisFragment("#billing"), "billing");
  assert.equal(ongletDepuisFragment("#client_activity"), "client_activity");
  assert.equal(ongletDepuisFragment("#guide"), "guide");
});

test("fragment d'onglet : la forme avec barre oblique initiale est acceptee", () => {
  assert.equal(ongletDepuisFragment("#/journal"), "journal");
  assert.equal(ongletDepuisFragment("#/security"), "security");
});

test("fragment d'onglet : un fragment absent ou inconnu ne choisit rien", () => {
  assert.equal(ongletDepuisFragment(""), null);
  assert.equal(ongletDepuisFragment("#"), null);
  assert.equal(ongletDepuisFragment("#n-importe-quoi"), null);
  assert.equal(ongletDepuisFragment("#plateforme"), null);
  assert.equal(ongletDepuisFragment("#sites?page=2"), null);
});

test("fragment d'onglet : la casse et les espaces ne sont pas devines", () => {
  assert.equal(ongletDepuisFragment("#Sites"), null);
  assert.equal(ongletDepuisFragment("# sites "), "sites");
});
