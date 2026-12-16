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
  // Pied allege : le declencheur est le ⋯ seul, sans libelle visible.
  assert.doesNotMatch(panneau, /libelleMenuActions/);
  assert.match(panneau, /aria-label=\{`Actions pour \$\{site\.name\}`\}/);
  assert.match(styles, /z-index:\s*1400/);
  assert.match(panneau, /fill="currentColor" stroke="none"/);
});

test("le menu trois-points tient dans la largeur de l’écran", () => {
  assert.match(panneau, /const largeur = Math\.min\(244, window\.innerWidth - 24\)/);
  assert.match(styles, /width:\s*min\(244px,\s*calc\(100vw - 24px\)\)/);
});

test("les actions d’une ligne gardent une cible tactile adaptée", () => {
  const debutMobile = styles.indexOf("@media (max-width: 620px)");
  assert.notEqual(debutMobile, -1);
  const stylesMobiles = styles.slice(debutMobile);

  assert.match(styles, /\.boutonFiche\s*\{[^}]*min-height:\s*var\(--cible-tactile\);[^}]*border-radius:\s*var\(--rayon\)/s);
  assert.match(styles, /\.boutonMenuActions\s*\{[^}]*min-height:\s*var\(--cible-tactile\)/);
  assert.match(stylesMobiles, /\.boutonMenuActions,[\s\S]*?\.champInput\s*\{\s*min-height:\s*var\(--cible-tactile\)/);
  assert.match(stylesMobiles, /\.boutonMenuActions\s*\{\s*min-width:\s*var\(--cible-tactile\);/);
});

test("la grille de cartes garde les actions dans la carte, hors de l'identite", () => {
  // Remplace les largeurs de colonnes du tableau : chaque carte est une
  // colonne de grille autonome, l'action corrective y est en pleine largeur.
  assert.match(styles, /\.grilleCartes\s*\{[^}]*display:\s*grid;/s);
  assert.match(styles, /\.carteSite\s*\{[^}]*display:\s*flex;/s);
  // Rangee d'actions a droite comme Argent : plus de pleine largeur.
  assert.match(styles, /\.boutonProposition\s*\{[^}]*width:\s*auto;/s);
  assert.doesNotMatch(styles, /position:\s*sticky/s);
});

test("les sous-onglets et filtres de Sites utilisent les tokens de thème", () => {
  assert.match(styles, /\.barreNavigation\s*\{[^}]*gap:\s*var\(--espace-3\)/s);
  assert.match(styles, /\.sousOnglet\s*\{[^}]*min-height:\s*var\(--cible-tactile\);[^}]*border-radius:\s*var\(--rayon\)/s);
  // Filtres en listes libellees : plus de mur de pastilles.
  assert.match(styles, /\.selectFiltre\s*\{[^}]*min-height:\s*var\(--cible-tactile\);[^}]*border-radius:\s*var\(--rayon\)/s);
  assert.doesNotMatch(panneau, /pillEtat/);
  assert.doesNotMatch(styles, /\.pillEtat/);
  assert.match(
    styles,
    /\.sousOngletActif\s*\{[^}]*box-shadow:\s*inset 0 1px 0 color-mix\(in srgb, var\(--ink\) 4%, transparent\)/s,
  );
  assert.doesNotMatch(styles, /rgba?\(/);
});
