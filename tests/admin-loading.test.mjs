import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les vues de tableau utilisent le squelette et le premier chargement la marque animée", async () => {
  const squelette = await lire("../components/ui/squelette.tsx");
  const dashboard = await lire("../components/admin-dashboard.tsx");
  const sites = await lire("../components/admin/tableau-sites.tsx");
  const accueil = await lire("../components/admin/accueil.tsx");
  const chargementRoute = await lire("../app/loading.tsx");
  const chargementConsole = await lire("../components/ui/chargement-console.tsx");
  const styles = await lire("../app/globals.css");

  assert.match(squelette, /aria-busy="true"/);
  assert.match(squelette, /role="status"/);
  // Le squelette vit dans les panneaux (sites, accueil) ; la console importe
  // l'etat vide pour l'onglet dont la premiere lecture a echoue.
  assert.match(dashboard, /import \{ ChargementConsole, Confirmation, EtatVide, useToast \} from "@\/components\/ui"/);
  assert.match(sites, /<Squelette lignes=\{6\} colonnes=\{6\} \/>/);
  assert.match(accueil, /<Squelette lignes=\{4\} colonnes=\{3\} \/>/);
  assert.match(dashboard, /<ChargementConsole/);
  assert.match(chargementRoute, /<ChargementConsole/);
  assert.match(chargementRoute, /variante="plein"/);
  assert.match(chargementRoute, /Préparation de votre espace/);
  assert.match(chargementConsole, /variante === "plein" \? <SecurityMatrix inline \/> : null/);
  assert.match(styles, /\.ui-squelette\s*\{/);
  assert.match(styles, /\.ui-chargement-orbite\s*\{[^}]*animation:\s*ui-chargement-rotation/s);
  assert.match(styles, /@keyframes ui-chargement-rotation/);
  const cockpit = await lire("../app/cockpit-design.css");
  assert.match(cockpit, /\.ui-chargement--plein\s*\{[^}]*background:\s*var\(--fond\)/s);
  assert.doesNotMatch(cockpit, /\.ui-chargement\s*\{[^}]*color-scheme:\s*dark/);
  assert.match(cockpit, /background:\s*linear-gradient\(90deg,\s*var\(--primary-profond\)/);
  assert.match(cockpit, /\.ui-chargement\s*>\s*\.security-matrix/);
  assert.match(cockpit, /@keyframes hud-chargement-anneau/);
  assert.match(cockpit, /@keyframes hud-chargement-signal/);
  assert.match(cockpit, /\.ui-chargement-orbite\s*\{\s*display:\s*none/s);
  assert.match(cockpit, /@keyframes hud-chargement-signal[\s\S]*?translateY/);
});

test("l’animation de marque apparaît après validation du code et au premier chargement", async () => {
  const formulaire = await lire("../components/admin-login-form.tsx");
  const chargementRoute = await lire("../app/loading.tsx");
  const styles = await lire("../app/globals.css");

  assert.match(formulaire, /if \(ouvertureCentre\)[\s\S]*?<ChargementConsole[\s\S]*?Code vérifié/);
  assert.match(formulaire, /setOuvertureCentre\(true\);\s*router\.replace\("\/"\)/);
  assert.match(formulaire, /setOuvertureCentre\(true\);[\s\S]*?router\.refresh\(\)/);
  assert.match(chargementRoute, /<ChargementConsole/);
  assert.match(chargementRoute, /chargement-route/);
  assert.match(styles, /\.auth-transition\s*\{[\s\S]*?position:\s*fixed/);
});

test("les nouvelles animations de chargement respectent les préférences de mouvement réduit", async () => {
  const cockpit = await lire("../app/cockpit-design.css");
  assert.match(cockpit, /\.ui-chargement-marque::before,[\s\S]*?\.ui-chargement-orbite,\s*\.ui-chargement\s*\{\s*animation:\s*none !important/s);
});
