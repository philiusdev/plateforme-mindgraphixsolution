import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  CHAMPS_RECHERCHE,
  CHAMP_RECHERCHE_GLOBALE,
  estToucheActualiser,
  estToucheAide,
  estTouchePalette,
  estTouchePleinEcran,
  estToucheSante,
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

test("sante : H seul pour ouvrir le diagnostic de la plateforme", () => {
  assert.equal(estToucheSante({ key: "h", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(estToucheSante({ key: "H", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true);
  assert.equal(estToucheSante({ key: "h", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }), false);
  assert.equal(estToucheSante({ key: "h", ctrlKey: false, metaKey: true, shiftKey: false, altKey: false }), false);
  assert.equal(estToucheSante({ key: "h", ctrlKey: false, metaKey: false, shiftKey: true, altKey: false }), false);
  assert.equal(estToucheSante({ key: "h", ctrlKey: false, metaKey: false, shiftKey: false, altKey: true }), false);
  assert.equal(estToucheSante({ key: "g", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), false);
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

test("aucun raccourci inconnu : les predicats refusent toute touche sans rapport", () => {
  const sansModificateur = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  for (const key of ["a", "z", "q", "1", "?", "F5", "Enter", "Escape", "Tab", "ArrowLeft", "Backspace", " "]) {
    assert.equal(estToucheActualiser({ key, ...sansModificateur }), key === "r" || key === "R");
    assert.equal(estToucheSon({ key, ...sansModificateur }), key === "m" || key === "M");
    assert.equal(estTouchePleinEcran({ key, ...sansModificateur }), key === "f" || key === "F");
    assert.equal(estToucheSante({ key, ...sansModificateur }), key === "h" || key === "H");
    assert.equal(estTouchePalette({ key, ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }), key === "k" || key === "K");
    assert.equal(estToucheAide({ key, ctrlKey: false, metaKey: false, altKey: false }), key === "?");
  }
  // Un doigt de travers avec Ctrl ou Maj ne bascule rien.
  assert.equal(estToucheActualiser({ key: "r", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }), false);
  assert.equal(estToucheSon({ key: "m", ctrlKey: false, metaKey: false, altKey: false, shiftKey: true }), false);
  assert.equal(estTouchePleinEcran({ key: "f", ctrlKey: false, metaKey: false, altKey: false, shiftKey: true }), false);
  assert.equal(estToucheAide({ key: "?", ctrlKey: true, metaKey: false, altKey: false }), false);
});

test("onglets : un role restreint ne declenche le raccourci Alt+chiffre que sur ses onglets visibles", () => {
  // La liste des onglets visibles est la verite du raccourci : la fonction
  // positionRaccourciOnglet ne borne rien — c'est la liste qui tranche.
  const visibles = [{ id: "home" }, { id: "journal" }, { id: "guide" }];
  for (const [code, attendu] of [["Digit1", 0], ["Digit2", 1], ["Digit3", 2]]) {
    const position = positionRaccourciOnglet(code);
    assert.equal(visibles[position]?.id, visibles[attendu].id);
  }
  // Le quatrieme chiffre ne vise aucune destination pour ce role : le
  // raccourci n'y fait rien, plutot que de sauter sur un onglet masque.
  const position = positionRaccourciOnglet("Digit4");
  assert.equal(visibles[position], undefined);
});

test("chaque champ declare dans CHAMPS_RECHERCHE existe dans le panneau vise", () => {
  // Les predicats seuls ne prouvent rien sur le DOM : une cle declaree sans
  // attribut pose dans le panneau rend « / » muet. Chaque valeur non nulle est
  // donc assertiee contre la source du panneau qui doit la porter.
  const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
  const listeEspaces = lire("../components/admin/liste-espaces.tsx");
  assert.match(listeEspaces, /data-champ-recherche=\{`espaces-\$\{suffixe\}`\}/);
  const attentes = {
    sites: [["../components/admin/tableau-sites.tsx", 'data-champ-recherche="sites"']],
    clients: [["../components/admin/panneau-clients.tsx", 'data-champ-recherche="clients"']],
    demandes: [["../components/admin/panneau-demandes.tsx", 'data-champ-recherche="demandes"']],
    "espaces-commerce": [["../components/admin/panneau-commerce.tsx", 'suffixe="commerce"']],
    "espaces-facturation": [["../components/admin/panneau-facturation.tsx", 'suffixe="facturation"']],
    "espaces-admins": [["../components/admin/registre-admins.tsx", 'suffixe="admins"']],
  };
  const clesDeclarees = new Set(Object.values(CHAMPS_RECHERCHE).filter((cle) => cle !== null));
  for (const cle of clesDeclarees) {
    const preuves = attentes[cle];
    assert.ok(preuves, `aucune preuve associee a la cle declaree « ${cle} »`);
    for (const [chemin, motif] of preuves) {
      assert.ok(
        lire(chemin).includes(motif),
        `${chemin} ne porte pas ${motif} alors que CHAMPS_RECHERCHE declare « ${cle} »`,
      );
    }
  }
  // La recherche globale est le repli de « / » : son champ doit exister aussi.
  assert.equal(CHAMP_RECHERCHE_GLOBALE, "recherche-globale");
  assert.match(
    lire("../components/admin-dashboard.tsx"),
    /data-champ-recherche=\{CHAMP_RECHERCHE_GLOBALE\}/,
  );
});

test("recherche : un champ d'onglet absent retombe sur la recherche globale autorisee", () => {
  const sourceRecherche = sourceRaccourcis.slice(
    sourceRaccourcis.indexOf("export function useRaccourciRecherche"),
    sourceRaccourcis.indexOf("/**\n * La touche qui ouvre la palette"),
  );
  assert.match(sourceRecherche, /chercherChamp\(CHAMP_RECHERCHE_GLOBALE\)/);
  assert.match(sourceRecherche, /rechercheGlobaleAutorisee\) \{\s*champ = chercherChamp/);
});
