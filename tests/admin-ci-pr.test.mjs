import assert from "node:assert/strict";
import test from "node:test";

import { agregerCi, LIBELLES_CI, tonCi } from "../lib/github-ci.ts";

test("aucune CI : ni échec, ni en cours, ni succès — mais « aucune », pas une fausse attente", () => {
  assert.equal(agregerCi([], []), "aucune");
});

test("un check-run en mouvement bloque le feu vert", () => {
  assert.equal(agregerCi([{ status: "in_progress", conclusion: null }]), "en_cours");
  assert.equal(agregerCi([{ status: "queued", conclusion: null }]), "en_cours");
  assert.equal(agregerCi([{ status: "waiting", conclusion: null }]), "en_cours");
});

test("une CI échouée l'emporte sur tout le reste, même accompagné d'un succès", () => {
  assert.equal(agregerCi([
    { status: "completed", conclusion: "success" },
    { status: "completed", conclusion: "failure" },
  ]), "echec");
  assert.equal(agregerCi([{ status: "completed", conclusion: "cancelled" }]), "echec");
  assert.equal(agregerCi([{ status: "completed", conclusion: "timed_out" }]), "echec");
  assert.equal(agregerCi([{ status: "completed", conclusion: "action_required" }]), "echec");
  assert.equal(agregerCi([{ status: "completed", conclusion: "stale" }]), "echec");
});

test("une CI skipped ou neutral n'est pas un échec", () => {
  assert.equal(agregerCi([{ status: "completed", conclusion: "skipped" }]), "reussie");
  assert.equal(agregerCi([{ status: "completed", conclusion: "neutral" }]), "reussie");
  assert.equal(agregerCi([{ status: "completed", conclusion: "success" }]), "reussie");
});

test("en cours l'emporte sur succès quand un job tourne encore", () => {
  assert.equal(agregerCi([
    { status: "completed", conclusion: "success" },
    { status: "in_progress", conclusion: null },
  ]), "en_cours");
});

test("les commit statuses sont honorés quand ils sont la seule source", () => {
  assert.equal(agregerCi([], [{ state: "pending" }]), "en_cours");
  assert.equal(agregerCi([], [{ state: "success" }]), "reussie");
  assert.equal(agregerCi([], [{ state: "failure" }]), "echec");
  assert.equal(agregerCi([], [{ state: "error" }]), "echec");
});

test("les entrées malformées sont ignorées sans jeter", () => {
  assert.equal(agregerCi([{ status: 42, conclusion: {} }, null]), "reussie");
  assert.equal(agregerCi([], [{ state: 42 }]), "aucune");
});

test("les libelles et tons correspondent aux trois verdicts de l'UI", () => {
  assert.equal(LIBELLES_CI.reussie, "CI verte");
  assert.equal(LIBELLES_CI.en_cours, "CI en cours");
  assert.equal(LIBELLES_CI.echec, "CI échouée");
  assert.equal(LIBELLES_CI.aucune, "Pas de CI");
  assert.equal(tonCi("reussie"), "vert");
  assert.equal(tonCi("en_cours"), "orange");
  assert.equal(tonCi("echec"), "rouge");
  assert.equal(tonCi("aucune"), "neutre");
});
