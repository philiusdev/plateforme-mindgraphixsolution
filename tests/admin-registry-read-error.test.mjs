import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const composant = readFileSync(
  new URL("../components/admin-registre.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin-registre.module.css", import.meta.url),
  "utf8",
);

test("une erreur de lecture du registre propose une nouvelle tentative au lieu de la masquer", () => {
  assert.match(composant, /registre \? "Action requise\." : "Registre indisponible\."/);
  const brancheErreur = composant.indexOf("!registre && !chargement");
  const actionReessayer = composant.indexOf("void recharger()", brancheErreur);
  const boutonReessayer = composant.indexOf("Réessayer", brancheErreur);
  assert.ok(brancheErreur >= 0);
  assert.ok(actionReessayer > brancheErreur);
  assert.ok(boutonReessayer > actionReessayer);
  assert.match(composant, /setChargement\(true\);\s*setAlerte\(null\);/);
  assert.match(styles, /\.actionAlerte\s*\{/);
});
