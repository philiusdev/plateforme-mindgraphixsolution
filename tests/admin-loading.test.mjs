import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les chargements de la console réutilisent le squelette animé du journal", async () => {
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
  assert.match(chargementRoute, /<Squelette lignes=\{8\} colonnes=\{5\} \/>/);
  assert.match(styles, /\.ui-squelette-cellule\s*\{[\s\S]*?animation:\s*ui-balayage/);
  assert.match(styles, /@keyframes ui-balayage/);
});
