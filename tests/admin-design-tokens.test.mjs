import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

/** Corps du premier bloc ouvert apres le selecteur cherche. */
function blocDe(css, selecteur) {
  const debut = css.indexOf(selecteur);
  assert.notEqual(debut, -1, `selecteur absent : ${selecteur}`);
  const fin = css.indexOf("\n}\n", debut);
  assert.notEqual(fin, -1, `bloc non ferme : ${selecteur}`);
  return css.slice(debut, fin);
}

test("jetons --console-* : valeurs exactes de la vitrine, clair par defaut, sombre sous data-theme", async () => {
  const global = await lire("../app/globals.css");
  const clair = blocDe(global, ":root {");
  const sombre = blocDe(global, '[data-theme="sombre"]');

  // Defaut livre clair : :root vient avant le bloc sombre et porte le fond creme.
  assert.ok(global.indexOf(":root {") < global.indexOf('[data-theme="sombre"]'));
  assert.match(clair, /--console-fond:\s*#fbf6ef;/i);
  assert.match(clair, /--console-surface:\s*#fffdf9;/i);
  assert.match(clair, /--console-surface-2:\s*#f5efe5;/i);
  assert.match(clair, /--console-encre:\s*#15161b;/i);
  assert.match(clair, /--console-doux:\s*rgb\(21 22 27\/\.62\);/i);
  assert.match(clair, /--console-accent:\s*#ff6b00;/i);
  assert.match(clair, /--console-accent-texte:\s*#b33a00;/i);
  assert.match(clair, /--console-bord:\s*rgb\(21 22 27\/\.12\);/i);
  assert.match(clair, /--console-succes:\s*#177245;/i);
  assert.match(clair, /--console-danger:\s*#b3261e;/i);
  assert.match(clair, /--console-rayon:\s*16px;/i);
  assert.match(clair, /--console-ombre:\s*0 6px 16px -10px rgb\(21 22 27\/\.18\);/i);
  assert.match(clair, /color-scheme:\s*light;/i);

  assert.match(sombre, /--console-fond:\s*#14161c;/i);
  assert.match(sombre, /--console-surface:\s*#1b1e26;/i);
  assert.match(sombre, /--console-surface-2:\s*#232733;/i);
  assert.match(sombre, /--console-encre:\s*#ece4d6;/i);
  assert.match(sombre, /--console-doux:\s*#a9a498;/i);
  assert.match(sombre, /--console-accent:\s*#ff6b00;/i);
  assert.match(sombre, /--console-accent-texte:\s*#ff8c42;/i);
  assert.match(sombre, /--console-bord:\s*rgb\(236 228 214\/\.14\);/i);
  assert.match(sombre, /color-scheme:\s*dark;/i);

  // L'ancien selecteur "dark" du bouton de theme existant reste branche.
  assert.match(global, /html\[data-theme="sombre"\],\s*html\[data-theme="dark"\] \{/);

  // Mapping des noms historiques vers les jetons, dans les deux themes :
  // les panneaux non retouches heritent sans reecriture.
  assert.equal(global.match(/--fond:\s*var\(--console-fond\)/gi)?.length, 2);
  assert.equal(global.match(/--surface:\s*var\(--console-surface\)/gi)?.length, 2);
  assert.equal(global.match(/--ink:\s*var\(--console-encre\)/gi)?.length, 2);
  assert.equal(global.match(/--primary:\s*var\(--console-encre\)/gi)?.length, 2);
  assert.equal(global.match(/--primary-texte:\s*var\(--console-accent-texte\)/gi)?.length, 2);
  assert.equal(global.match(/--carte-rayon:\s*var\(--console-rayon\)/gi)?.length, 2);
});

test("police : Montserrat chargee dans le layout sous --police-modele, corps et titres branches", async () => {
  const layout = await lire("../app/layout.tsx");
  assert.match(layout, /import \{ Montserrat \} from "next\/font\/google";/);
  assert.match(layout, /subsets:\s*\["latin", "latin-ext"\]/);
  assert.match(layout, /style:\s*\["normal", "italic"\]/);
  assert.match(layout, /variable:\s*"--police-modele"/);
  assert.match(layout, /display:\s*"swap"/);
  assert.match(layout, /<html lang="fr" className=\{montserrat\.variable\} suppressHydrationWarning>/);
  // Repli du script de theme : clair, jamais sombre force.
  assert.match(layout, /dataset\.theme='light'/);
  assert.doesNotMatch(layout, /dataset\.theme='dark'/);

  const global = await lire("../app/globals.css");
  assert.match(global, /--font-sans:\s*var\(--police-modele,/);
  assert.match(global, /--font-display:\s*var\(--police-modele,/);
});

test("primitives partagees : boutons pilule encre qui virent a l accent, focus accent-texte", async () => {
  const global = await lire("../app/globals.css");
  assert.match(global, /\.ui-bouton \{[^}]*border-radius:\s*999px;/s);
  assert.match(global, /\.button-secondary \{[^}]*border-radius:\s*999px;/s);
  assert.match(global, /\.ui-bouton-fantome \{[^}]*border-radius:\s*999px;/s);
  assert.match(global, /\.ui-bouton-danger \{[^}]*border-radius:\s*999px;/s);
  // Survol accent : le texte reste en encre sombre (--console-sur-accent).
  assert.match(global, /background:\s*var\(--primary-vif\); color:\s*var\(--console-sur-accent\);/);
  // Focus des champs : bordure et anneau accent-texte.
  assert.match(global, /\.stack input:focus[^{]*\{[^}]*border-color:\s*var\(--console-accent-texte\);/s);
});

test("page de connexion : panneau de marque creme a gauche, carte formulaire a droite, mobile empile", async () => {
  const page = await lire("../app/connexion/page.tsx");
  assert.match(page, /className="auth-shell auth-shell--security"/);
  assert.match(page, /className="auth-panneau-marque"/);
  assert.match(page, /src="\/images\/logo-mark\.png"/);
  assert.match(page, /<span>Mind Graphix Solution<\/span>/);
  // Baseline reprise telle quelle de la page, aucun texte marketing nouveau.
  assert.match(page, /Vous recevrez un lien de connexion sécurisé par e-mail\./);
  assert.match(page, /<AdminLoginForm\s*\/>/);
  assert.doesNotMatch(page, /logo-mark-clair\.png/);

  const global = await lire("../app/globals.css");
  assert.match(global, /\.auth-cadre:has\(> \.auth-panneau-marque\) \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\);/s);
  assert.match(global, /@media \(max-width: 760px\) \{[^}]*\.auth-cadre:has\(> \.auth-panneau-marque\) \{ grid-template-columns: minmax\(0, 1fr\); \}/s);
});
