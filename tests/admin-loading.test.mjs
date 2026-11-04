import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("l’écran de chargement utilise une animation de marque sobre et accessible", async () => {
  const composant = await lire("../components/ui/chargement-console.tsx");
  const styles = await lire("../app/globals.css");

  assert.match(composant, /role="status"[\s\S]*aria-live="polite"/);
  assert.match(composant, /className="ui-chargement-medaillon"/);
  assert.doesNotMatch(composant, /ui-chargement-halo/);
  assert.match(styles, /\.ui-chargement-medaillon::before[\s\S]*?border-radius:\s*50%;[\s\S]*?animation:\s*ui-chargement-rotation/);
  assert.match(styles, /\.ui-chargement-barre > span[\s\S]*?animation:\s*ui-chargement-barre/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.ui-chargement-barre > span\s*\{\s*animation:\s*none;/);
});
