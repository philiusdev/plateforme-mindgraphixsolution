import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les vues de tableau utilisent le squelette et le premier chargement la marque animée", async () => {
  const squelette = await lire("../components/ui/squelette.tsx");
  const dashboard = await lire("../components/admin-dashboard.tsx");
  const chargementRoute = await lire("../app/loading.tsx");
  const styles = await lire("../app/globals.css");

  assert.match(squelette, /aria-busy="true"/);
  assert.match(squelette, /role="status"/);
  assert.match(dashboard, /import \{ Confirmation, Squelette, useToast \} from "@\/components\/ui"/);
  assert.match(dashboard, /<Squelette lignes=\{8\} colonnes=\{5\} \/>/);
  assert.match(dashboard, /<Squelette lignes=\{6\} colonnes=\{5\} \/>/);
  assert.match(dashboard, /<Squelette/);
  assert.doesNotMatch(dashboard, /<ChargementConsole/);
  assert.match(chargementRoute, /<ChargementConsole/);
  assert.match(chargementRoute, /variante="plein"/);
  assert.match(chargementRoute, /Préparation de votre espace/);
  assert.match(styles, /\.ui-squelette-cellule\s*\{[\s\S]*?animation:\s*ui-balayage/);
  assert.match(styles, /@keyframes ui-balayage/);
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
