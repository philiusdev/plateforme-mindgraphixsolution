import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  estToucheActualiser,
  estToucheAide,
  estTouchePalette,
  estTouchePleinEcran,
  estToucheSon,
  hintRaccourciOnglet,
  positionRaccourciOnglet,
} from "../components/admin/clavier.ts";

const sourceRaccourcis = readFileSync(
  new URL("../components/admin/clavier.ts", import.meta.url),
  "utf8",
);

test("Alt+chiffre : la touche vise la position affichee, zero-basee", () => {
  assert.equal(positionRaccourciOnglet("Digit1"), 0);
  assert.equal(positionRaccourciOnglet("Digit9"), 8);
});

test("Alt+chiffre : le code de la touche, pas sa lettre, parce que les claviers divergent", () => {
  // AZERTY sans Maj : « Digit1 » produit `&`; macOS avec Option : produit `i`.
  // Rien d'autre que le code ne peut promettre le chiffre 1.
  assert.equal(positionRaccourciOnglet("Digit0"), null);
  assert.equal(positionRaccourciOnglet("KeyA"), null);
  assert.equal(positionRaccourciOnglet("Minus"), null);
  assert.equal(positionRaccourciOnglet(""), null);
});

test("hintRaccourciOnglet : le libelle d'un titre, jusqu'au neuvieme onglet", () => {
  assert.equal(hintRaccourciOnglet(0), "Alt+1");
  assert.equal(hintRaccourciOnglet(8), "Alt+9");
  assert.equal(hintRaccourciOnglet(9), null);
  assert.equal(hintRaccourciOnglet(Infinity), null);
});

test("aide : le point d'interrogation, sans modificateur de commande", () => {
  assert.equal(estToucheAide({ key: "?", ctrlKey: false, metaKey: false, altKey: false }), true);
  assert.equal(estToucheAide({ key: "?", ctrlKey: true, metaKey: false, altKey: false }), false);
  assert.equal(estToucheAide({ key: "?", ctrlKey: false, metaKey: true, altKey: false }), false);
  assert.equal(estToucheAide({ key: "?", ctrlKey: false, metaKey: false, altKey: true }), false);
  assert.equal(estToucheAide({ key: "/", ctrlKey: false, metaKey: false, altKey: false }), false);
});

test("actualisation : R seul, sans modificateur ni repetition de commande", () => {
  assert.equal(estToucheActualiser({ key: "r", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }), true);
  assert.equal(estToucheActualiser({ key: "R", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }), true);
  assert.equal(estToucheActualiser({ key: "r", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }), false);
  assert.equal(estToucheActualiser({ key: "r", ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }), false);
  assert.equal(estToucheActualiser({ key: "r", ctrlKey: false, metaKey: false, altKey: true, shiftKey: false }), false);
  assert.equal(estToucheActualiser({ key: "R", ctrlKey: false, metaKey: false, altKey: false, shiftKey: true }), false);
  assert.equal(estToucheActualiser({ key: "s", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }), false);
});

test("palette : Ctrl/Cmd + Maj + K, sans Alt", () => {
  assert.equal(estTouchePalette({ key: "k", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }), true);
  assert.equal(estTouchePalette({ key: "K", ctrlKey: false, metaKey: true, shiftKey: true, altKey: false }), true);
  assert.equal(estTouchePalette({ key: "k", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), false);
  assert.equal(estTouchePalette({ key: "k", ctrlKey: false, metaKey: false, shiftKey: true, altKey: false }), false);
  assert.equal(estTouchePalette({ key: "k", ctrlKey: true, metaKey: false, shiftKey: true, altKey: true }), false);
  assert.equal(estTouchePalette({ key: "j", ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }), false);
});

test("son : M seul pour basculer les alertes sonores", () => {
  assert.equal(estToucheSon({ key: "m", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(estToucheSon({ key: "M", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(estToucheSon({ key: "m", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), false);
  assert.equal(estToucheSon({ key: "m", ctrlKey: false, metaKey: false, shiftKey: true, altKey: false }), false);
  assert.equal(estToucheSon({ key: "m", ctrlKey: false, metaKey: false, shiftKey: false, altKey: true }), false);
});

test("plein écran : F seul pour basculer le plein écran", () => {
  assert.equal(estTouchePleinEcran({ key: "f", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(estTouchePleinEcran({ key: "F", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(estTouchePleinEcran({ key: "f", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), false);
  assert.equal(estTouchePleinEcran({ key: "f", ctrlKey: false, metaKey: false, shiftKey: true, altKey: false }), false);
});

test("les raccourcis de navigation et de recherche respectent saisie et modales", () => {
  const sourceOnglets = sourceRaccourcis.slice(
    sourceRaccourcis.indexOf("export function useRaccourcisOnglets"),
    sourceRaccourcis.indexOf("/* ========================================================================= *\n * L'AIDE"),
  );
  const sourceRecherche = sourceRaccourcis.slice(
    sourceRaccourcis.indexOf("export function useRaccourciRecherche"),
    sourceRaccourcis.indexOf("/**\n * La touche qui ouvre la palette"),
  );

  assert.match(sourceOnglets, /saisieEnCours\(evenement\.target\)\s*\|\|\s*dialogueModalOuvert\(\)/);
  assert.match(sourceRecherche, /if \(dialogueModalOuvert\(\)\) return;/);
  assert.match(sourceRecherche, /evenement\.key !== "Escape" && saisieEnCours\(evenement\.target\)/);
  assert.match(sourceRecherche, /!\s*evenement\.altKey\s*&&\s*!\s*evenement\.shiftKey/);
  assert.match(sourceRaccourcis, /querySelector\('\[role="dialog"\]\[aria-modal="true"\], dialog\[open\]'\)/);
  assert.match(sourceOnglets, /evenement\.ctrlKey \|\| evenement\.metaKey \|\| evenement\.shiftKey/);
});
