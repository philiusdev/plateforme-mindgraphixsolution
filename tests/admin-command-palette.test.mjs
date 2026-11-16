import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const palette = readFileSync(
  new URL("../components/admin/palette-commandes.tsx", import.meta.url),
  "utf8",
);

test("la palette de commandes est rendue dans le portail global avant de bloquer le défilement", () => {
  assert.match(palette, /import \{ createPortal \} from "react-dom"/);
  assert.match(palette, /if \(!ouvert \|\| !portailDisponible\) return null;/);
  assert.match(palette, /return createPortal\([\s\S]*document\.body/);
  assert.match(palette, /if \(!ouvert \|\| !portailDisponible\) return;[\s\S]*document\.body\.style\.overflow = "hidden"/);
});

/* ========================================================================= *
 * LES COMMANDES DE LA PALETTE (source du tableau de bord)
 * ========================================================================= */

const tableauBord = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
const debutPalette = tableauBord.indexOf("const commandesPalette = useMemo(");
const finPalette = tableauBord.indexOf("Le compte a rebours de l'actualisation automatique");
const blocPalette = tableauBord.slice(debutPalette, finPalette > 0 ? finPalette : undefined);

test("palette : chaque commande de navigation provient des onglets affiches, jamais d'un onglet masque", () => {
  // Une seule source pour les onglets : la liste role-filtree. Aucun onglet
  // precis code en dur — un role restreint ne voit pas de commande pour un
  // ecran interdit.
  assert.match(blocPalette, /\.\.\.visibles\.map\(\(item\) => \(\{/);
  assert.match(blocPalette, /id: `onglet-\$\{item\.id\}`/);
  assert.match(blocPalette, /label: `Ouvrir \$\{item\.label\}`/);
  assert.doesNotMatch(blocPalette, /onglet-billing|onglet-registre|onglet-security|onglet-guide/);
});

test("palette : les commandes de liste n'existent que si leur onglet est visible", () => {
  assert.match(blocPalette, /visibles\.some\(\(item\) => item\.id === "sites"\)/);
  assert.match(blocPalette, /visibles\.some\(\(item\) => item\.id === "support"\)/);
  assert.match(blocPalette, /id: "action-filtrer-injoignables"/);
  assert.match(blocPalette, /id: "action-ouvrir-tickets"/);
});

test("palette : les libelles suivent l'etat reel (bascule auto, son, theme, densite, plein ecran)", () => {
  assert.match(blocPalette, /autoActif \? "Désactiver l'actualisation automatique" : "Activer l'actualisation automatique"/);
  assert.match(blocPalette, /sonActif \? "Couper le son des alertes" : "Activer le son des alertes"/);
  assert.match(blocPalette, /theme === "dark" \? "Passer en thème clair" : "Passer en thème sombre"/);
  assert.match(blocPalette, /densite === "confort" \? "Passer en densité compacte" : "Passer en densité confort"/);
  assert.match(blocPalette, /pleinEcran \? "Quitter le plein écran" : "Passer en mode plein écran \/ Kiosk"/);
});

test("palette : les raccourcis annonces correspondent aux touches ecoutees par la console", () => {
  // R (actualiser), F (plein ecran), M (son) et ? (aide) sont les touches
  // codees dans clavier.ts ; la palette annonce la meme chose.
  assert.match(blocPalette, /id: "action-actualiser"[\s\S]{0,250}raccourci: "R"/);
  assert.match(blocPalette, /id: "action-plein-ecran"[\s\S]{0,200}raccourci: "F"/);
  assert.match(blocPalette, /id: "action-bascule-son"[\s\S]{0,250}raccourci: "M"/);
  assert.match(blocPalette, /id: "action-aide"[\s\S]{0,250}raccourci: "\?"/);
});

test("palette : les quatre cadences d'actualisation sont proposees, aucune en dur hors liste", () => {
  for (const cadence of [15, 30, 60, 120]) {
    assert.match(blocPalette, new RegExp(`action-cadence-${cadence}s`));
  }
});

test("palette : les actions restent des passerelles vers les actions de l'ecran, pas des raccourcis inventes", () => {
  assert.match(blocPalette, /void rafraichirRef\.current\(\)/);
  assert.match(blocPalette, /copierLien\(\)/);
  assert.match(blocPalette, /filtrerSitesEtOuvrirRef\.current\("injoignable"\)/);
  assert.match(blocPalette, /filtrerSitesEtOuvrirRef\.current\("sans-visite"\)/);
  assert.match(blocPalette, /naviguerVersOnglet\("support", "tickets"\)/);
  assert.match(blocPalette, /naviguerVersOnglet\("support", "demandes"\)/);
  assert.match(blocPalette, /basculerAide/);
  assert.match(blocPalette, /void deconnexion\(\)/);
});

test("palette : aucun identifiant n'est en dur vers un onglet, les onglets pilotent la navigation", () => {
  assert.match(blocPalette, /\.\.\.visibles\.map\(\(item\) => \(\{/);
  assert.match(blocPalette, /\.\.\.\(visibles\.some\(\(item\) => item\.id === "sites"\)/);
  assert.match(blocPalette, /\.\.\.\(visibles\.some\(\(item\) => item\.id === "support"\)/);
});

test("palette : aucune commande destructrice sans cible precise — pas de faux geste", () => {
  // Suspendre un site, publier la vitrine demandent une cible : elles restent
  // dans leurs panneaux, la ou la cible est sans ambiguite.
  assert.doesNotMatch(blocPalette, /suspend|suspension/i);
  assert.doesNotMatch(blocPalette, /publier/i);
});
