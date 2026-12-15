import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// `compter` vit dans `affichage.tsx`, que Node ne peut pas importer tel quel
// (JSX, alias `@/`). Meme patron que `admin-button.test.mjs` : transpile TSX
// en CommonJS, puis appelle la vraie fonction. `react` est le vrai module ;
// les imports de la console (`@/…`, `./console-pro`) sont des supports vides,
// jamais touches par `compter` ni `nombre`.
const source = readFileSync(new URL("../components/admin/affichage.tsx", import.meta.url), "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const requireReel = createRequire(import.meta.url);
function requireCompose(id) {
  try {
    return requireReel(id);
  } catch {
    return {};
  }
}
const compiled = { exports: {} };
new Function("require", "exports", "module", output)(requireCompose, compiled.exports, compiled);
const { compter } = compiled.exports;

test("zero prend le pluriel (les trois libelles de l'accueil)", () => {
  // Les trois libelles vus au singulier a zero sur l'accueil.
  assert.equal(compter(0, "site suivi", "sites suivis"), "0 sites suivis");
  assert.equal(
    compter(0, "message client en attente", "messages clients en attente"),
    "0 messages clients en attente",
  );
  assert.equal(
    compter(0, "facture d’abonnement impayée", "factures d’abonnement impayées"),
    "0 factures d’abonnement impayées",
  );
});

test("un seul prend le singulier", () => {
  assert.equal(compter(1, "site suivi", "sites suivis"), "1 site suivi");
  assert.equal(
    compter(1, "message client en attente", "messages clients en attente"),
    "1 message client en attente",
  );
  assert.equal(
    compter(1, "facture d’abonnement impayée", "factures d’abonnement impayées"),
    "1 facture d’abonnement impayée",
  );
});

test("deux et plus prennent le pluriel", () => {
  assert.equal(compter(2, "site suivi", "sites suivis"), "2 sites suivis");
  assert.equal(
    compter(2, "message client en attente", "messages clients en attente"),
    "2 messages clients en attente",
  );
  assert.equal(
    compter(2, "facture d’abonnement impayée", "factures d’abonnement impayées"),
    "2 factures d’abonnement impayées",
  );
});

test("negatif : la valeur absolue garde la regle (helper deja prevu pour)", () => {
  // L'ancien helper comparait `Math.abs(valeur)` a 2 : -1 restait au
  // singulier. Seul 0 change de forme ; ce comportement ne bouge pas.
  assert.equal(compter(-1, "site suivi", "sites suivis"), "-1 site suivi");
  assert.equal(compter(-2, "site suivi", "sites suivis"), "-2 sites suivis");
});

test("mesure illisible (null ou undefined) garde « — » et le pluriel", () => {
  assert.equal(compter(null, "site suivi", "sites suivis"), "— sites suivis");
  assert.equal(compter(undefined, "site suivi", "sites suivis"), "— sites suivis");
});
