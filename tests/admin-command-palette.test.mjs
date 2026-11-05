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
