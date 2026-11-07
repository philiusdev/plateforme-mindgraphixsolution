import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panneau = readFileSync(
  new URL("../components/admin/tableau-sites.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin/panneau-sites.module.css", import.meta.url),
  "utf8",
);

test("le bouton trois-points conserve le menu ouvert au clic et ferme seulement hors du menu", () => {
  assert.match(panneau, /addEventListener\("pointerdown", handlePointerDownOutside, true\)/);
  assert.match(panneau, /closest\("\[data-menu-site\]"\)/);
  assert.match(panneau, /closest\("\[data-site-actions-menu\]"\)/);
  assert.match(panneau, /data-site-actions-menu=\{site\.id\}/);
  assert.match(panneau, /addEventListener\("scroll", repositionner, true\)/);
  assert.doesNotMatch(panneau, /addEventListener\("scroll", fermer, true\)/);
  assert.match(panneau, /const hauteurMenu = menuActionsActif\.current\?\.getBoundingClientRect\(\)\.height \?\? 460/);
  assert.match(panneau, /const topAuDessus = rect\.top - hauteurBorne - 6/);
  assert.match(panneau, /repositionner\(\);\s*window\.addEventListener\("scroll", repositionner, true\)/);
  assert.match(panneau, /aria-expanded=\{menuEstOuvert\}/);
  assert.match(panneau, /aria-controls=\{menuEstOuvert \? `menu-actions-\$\{site\.id\}` : undefined\}/);
  assert.match(panneau, /id=\{`menu-actions-\$\{site\.id\}`\}/);
  assert.match(panneau, /styles\.boutonMenuActions/);
  assert.match(panneau, /<span className=\{styles\.libelleMenuActions\}>Options<\/span>/);
  assert.match(styles, /z-index:\s*1400/);
  assert.match(panneau, /fill="currentColor" stroke="none"/);
});

test("le menu trois-points tient dans la largeur de l’écran", () => {
  assert.match(panneau, /const largeur = Math\.min\(244, window\.innerWidth - 24\)/);
  assert.match(styles, /width:\s*min\(244px,\s*calc\(100vw - 24px\)\)/);
});

test("les largeurs du tableau gardent les actions hors de la colonne Site", () => {
  assert.match(styles, /\.tableau\s*\{[^}]*min-width:\s*1100px;[^}]*table-layout:\s*fixed;/);
  assert.match(styles, /\.colActions\s*\{\s*width:\s*225px;/);
  assert.doesNotMatch(styles, /\.celluleActions\s*\{[^}]*position:\s*sticky/s);
});
