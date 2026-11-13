import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("les erreurs de lecture des comptes fournisseurs sont visibles et relançables", async () => {
  const source = await readFile(
    new URL("../components/admin/comptes-fournisseurs.tsx", import.meta.url),
    "utf8",
  );
  const debut = source.indexOf("export function ComptesFournisseurs(");
  const fin = source.indexOf("\nexport function ", debut + 1);
  const composant = source.slice(debut, fin < 0 ? undefined : fin);

  assert.match(composant, /\{erreur && \([\s\S]*role="alert"/);
  assert.match(composant, /Réessayer les ressources/);
  assert.match(composant, /if \(actif\) setChargement\(false\)/);
  assert.match(composant, /\{etat && comptesVisibles\.length === 0/);
});

test("les erreurs de lecture des ressources ont une action de reprise distincte d’un état vide", async () => {
  const source = await readFile(
    new URL("../components/admin/comptes-fournisseurs.tsx", import.meta.url),
    "utf8",
  );
  const debut = source.indexOf("function RessourcesCompte(");
  const fin = source.indexOf("\nexport function ", debut + 1);
  const composant = source.slice(debut, fin < 0 ? undefined : fin);

  assert.match(composant, /\{erreur && \([\s\S]*role="alert"/);
  assert.match(composant, /onClick=\{\(\) => void charger\(suite\)\}/);
  assert.match(composant, /!chargement && !erreur && depots\.length === 0/);
});
