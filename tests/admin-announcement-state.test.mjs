import assert from "node:assert/strict";
import test from "node:test";

import { statutAnnonce } from "../components/admin/annonces-etat.ts";

const maintenant = Date.parse("2026-11-09T12:00:00.000Z");

test("les annonces futures sont programmées, pas en cours", () => {
  assert.deepEqual(
    statutAnnonce({ starts_at: "2026-11-10T12:00:00.000Z", ends_at: null }, maintenant),
    { libelle: "Programmée", ton: "orange", enCours: false },
  );
});

test("la période de diffusion distingue une annonce en cours d’une annonce terminée", () => {
  assert.deepEqual(
    statutAnnonce({ starts_at: "2026-11-08T12:00:00.000Z", ends_at: "2026-11-10T12:00:00.000Z" }, maintenant),
    { libelle: "En cours", ton: "vert", enCours: true },
  );
  assert.deepEqual(
    statutAnnonce({ starts_at: "2026-11-01T12:00:00.000Z", ends_at: "2026-11-08T12:00:00.000Z" }, maintenant),
    { libelle: "Terminée", ton: "neutre", enCours: false },
  );
});

test("une date invalide n’est pas devinée comme une annonce active", () => {
  assert.deepEqual(
    statutAnnonce({ starts_at: "invalid", ends_at: null }, maintenant),
    { libelle: "À vérifier", ton: "neutre", enCours: false },
  );
});
