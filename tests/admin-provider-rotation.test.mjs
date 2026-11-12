import assert from "node:assert/strict";
import test from "node:test";

import {
  AVERTISSEMENT_ROTATION_JETON_JOURS,
  DUREE_ROTATION_JETON_JOURS,
  calculerRotationJeton,
} from "../lib/provider-token-rotation.ts";

const JOUR_MS = 24 * 60 * 60 * 1000;

test("calcule une échéance de rotation 90 jours après la dernière vérification", () => {
  const maintenant = Date.parse("2026-01-01T00:00:00.000Z");
  const resultat = calculerRotationJeton("2025-10-12T00:00:00.000Z", maintenant);

  assert.equal(DUREE_ROTATION_JETON_JOURS, 90);
  assert.equal(resultat.statut, "a_jour");
  assert.equal(resultat.joursRestants, 9);
  assert.equal(resultat.echeance, "2026-01-10T00:00:00.000Z");
});

test("signale la fenêtre d'avertissement et une rotation échue", () => {
  const maintenant = Date.parse("2026-01-01T00:00:00.000Z");
  const dateProche = new Date(maintenant - (DUREE_ROTATION_JETON_JOURS - AVERTISSEMENT_ROTATION_JETON_JOURS) * JOUR_MS).toISOString();
  const dateEchue = new Date(maintenant - DUREE_ROTATION_JETON_JOURS * JOUR_MS).toISOString();

  assert.equal(calculerRotationJeton(dateProche, maintenant).statut, "bientot");
  assert.equal(calculerRotationJeton(dateEchue, maintenant).statut, "expiree");
  assert.equal(calculerRotationJeton(dateEchue, maintenant).joursRestants, 0);
});

test("traite une date absente, invalide ou anormalement future comme inconnue", () => {
  const maintenant = Date.parse("2026-01-01T00:00:00.000Z");

  assert.deepEqual(calculerRotationJeton(null, maintenant), {
    statut: "inconnue",
    echeance: null,
    joursRestants: null,
  });
  assert.equal(calculerRotationJeton("date-invalide", maintenant).statut, "inconnue");
  assert.equal(calculerRotationJeton("2026-01-01T01:00:00.000Z", maintenant).statut, "inconnue");
});
