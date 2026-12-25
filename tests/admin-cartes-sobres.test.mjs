import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (relatif) => readFileSync(new URL(`../${relatif}`, import.meta.url), "utf8");

// Cartes sobres a toutes les largeurs : le patron `carteMobile` de
// `TableauDonnees` ne doit plus etre reserve au mobile sur les ecrans
// Argent, devis (liste), registre, journal et securite. Les donnees, les
// handlers et les textes visibles ne changent pas : seule la bascule
// tableau/cartes devient permanente sur ces listes.

test("ui-tableau : une bascule permanente cartes, sans palier de largeur", () => {
  const tableau = lire("components/ui/tableau.tsx");
  assert.match(tableau, /cartesToujours\?: boolean;/);
  assert.match(tableau, /ui-tableau--cartes-toujours/);
  const consoleCss = lire("app/console.css");
  assert.match(consoleCss, /\.ui-tableau--cartes-toujours > \.table-wrap \{\s*\n\s*display: none;/);
  assert.match(consoleCss, /\.ui-tableau--cartes-toujours > \.ui-card-list \{\s*\n\s*display: grid;/);
});

test("argent : factures impayees et abonnements offrent Liste/Grille", () => {
  const billing = lire("components/admin-billing.tsx");
  assert.equal((billing.match(/<SelecteurModeAffichage/g) ?? []).length, 2);
  // Le rendu carteMobile existant (colonnes choisies) est conserve tel quel.
  assert.match(billing, /carteMobile=\{\{ titre: \(f\) => f\.number, colonnes: \["espace", "emise", "echeance", "statut", "montant", "actions"\] \}\}/);
});

test("devis : la liste offre Liste/Grille, les lignes du detail restent un tableau", () => {
  const devis = lire("components/admin-agency-devis.tsx");
  assert.equal((devis.match(/<SelecteurModeAffichage/g) ?? []).length, 1);
  assert.match(devis, /carteMobile=\{\{ titre: \(l\) => l\.number, colonnes: \["status", "total", "validite", "actions"\] \}\}/);
  // Lignes du detail en cartes mobiles : le libelle est le titre de la carte,
  // il n'est donc plus repete en champ ; les colonnes chiffrees suivent.
  assert.match(devis, /carteMobile=\{\{ titre: \(l\) => l\.label, colonnes: colonnesLignes\.map\(\(c\) => c\.cle\)\.filter\(\(cle\) => cle !== "label"\) \}\}/);
});

test("registre et journal : listes offrent Liste/Grille", () => {
  assert.equal((lire("components/admin-registre.tsx").match(/<SelecteurModeAffichage/g) ?? []).length, 1);
  assert.equal((lire("components/admin-journal.tsx").match(/<SelecteurModeAffichage/g) ?? []).length, 1);
});

test("cartes sobres : matiere vitrine, jetons globaux alignes sur la vitrine par le lot shell", () => {
  // Precision proprietaire : meme langage que la vitrine mindgraphix.com
  // (creme, encre, orange reserve a l'action, Montserrat, pilules, cartes
  // filetees rayon 1.25rem). L'alignement est scope aux cartes permanentes :
  // aucune valeur --console-* globale ne change, donc les tests qui epinglent
  // les jetons (design-system, jetons.ts) restent valides tels quels.
  // Contrastes mesures sur la carte (--surface-2) : clair encre 15,79:1,
  // doux 4,84:1, accent-texte 5,21:1 ; sombre encre 11,8:1, doux 6,0:1,
  // accent-texte 6,44:1 — tous au-dessus du seuil AA petit texte (4,5:1).
  const consoleCss = lire("app/console.css");
  assert.match(consoleCss, /\.ui-tableau--cartes-toujours \.ui-data-card \{\s*\n\s*background: var\(--surface-2\);/);
  assert.match(consoleCss, /\.ui-tableau--cartes-toujours \.ui-data-card \{\s*\n\s*background: var\(--surface-2\);\s*\n\s*border: 1px solid var\(--carte-border\);\s*\n\s*border-radius: 1\.25rem;/);
  assert.match(consoleCss, /\.ui-tableau--cartes-toujours \.ui-data-card button \{\s*\n\s*border-radius: var\(--puce\);/);
  assert.match(consoleCss, /\.ui-tableau--cartes-toujours \.ui-data-card strong \{\s*\n\s*color: var\(--ink\);/);
  const globals = lire("app/globals.css");
  assert.match(globals, /--console-surface-2: #e2d8c6;/);
  assert.match(globals, /--console-surface-2: #232733;/);
  assert.match(globals, /--puce: 999px;/);
});

test("securite et sessions : listes sobres sur le meme patron, textes conserves", () => {
  const securite = lire("components/admin-securite.tsx");
  assert.doesNotMatch(securite, /<table/);
  assert.ok((securite.match(/<SelecteurModeAffichage/g) ?? []).length >= 3);
  assert.match(securite, /Présente sur ce serveur/);
  assert.match(securite, /Fin ou remplacement/);
  const sessions = lire("components/admin/vue-sessions.tsx");
  assert.doesNotMatch(sessions, /<table/);
  assert.match(sessions, /SelecteurModeAffichage/);
  assert.match(sessions, /Révoquer la session/);
});
