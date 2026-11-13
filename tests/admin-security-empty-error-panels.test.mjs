import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const composant = readFileSync(
  new URL("../components/admin-securite.tsx", import.meta.url),
  "utf8",
);

test("les panneaux de sécurité ne restent pas vides lorsque la lecture échoue", () => {
  const debutContenu = composant.indexOf("{donnees ? (");
  const premierPanneau = composant.indexOf('titre="Identifiants récents"');
  const dernierPanneau = composant.indexOf('titre="Accès API authentifiés"');
  const finContenu = composant.indexOf(") : null}", dernierPanneau);

  assert.ok(debutContenu >= 0);
  assert.ok(premierPanneau > debutContenu);
  assert.ok(dernierPanneau > premierPanneau);
  assert.ok(finContenu > dernierPanneau);
  assert.match(composant, /Réessayer/);
});
