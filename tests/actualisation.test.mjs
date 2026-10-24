import assert from "node:assert/strict";
import test from "node:test";

import {
  INTERVALLE_AUTO_S,
  INTERVALLES_AUTO_DISPONIBLES,
  lireIntervalleAuto,
  ecrireIntervalleAuto,
  pasCompteARebours,
} from "../components/admin/actualisation.ts";

test("compte a rebours : descend sans declencher tant qu'il reste des secondes", () => {
  assert.deepEqual(pasCompteARebours(60, false), { reste: 59, declencher: false });
  assert.deepEqual(pasCompteARebours(2, false), { reste: 1, declencher: false });
});

test("compte a rebours : declenche a zero, puis rearme l'intervalle entier", () => {
  assert.deepEqual(pasCompteARebours(1, false), { reste: INTERVALLE_AUTO_S, declencher: true });
});

test("compte a rebours : ajourne le declenchement pendant une ecriture", () => {
  assert.deepEqual(pasCompteARebours(1, true), { reste: INTERVALLE_AUTO_S, declencher: false });
});

test("compte a rebours : intervalle personnalise (tests rapides, base courte)", () => {
  assert.deepEqual(pasCompteARebours(1, false, 3), { reste: 3, declencher: true });
  assert.deepEqual(pasCompteARebours(3, true, 3), { reste: 2, declencher: false });
});

test("intervalles disponibles : inclut les cadences attendues", () => {
  assert.deepEqual(INTERVALLES_AUTO_DISPONIBLES, [15, 30, 60, 120]);
  // En environnement sans localStorage (ex: Node/SSR), rend l'intervalle par défaut
  assert.equal(lireIntervalleAuto(), 60);
});
