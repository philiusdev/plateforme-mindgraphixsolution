import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const styles = readFileSync(
  new URL("../components/admin/guide-centre-controle.module.css", import.meta.url),
  "utf8",
);

test("les liens d’accès rapide du guide conservent une cible tactile minimale", () => {
  assert.match(styles, /\.acces button\s*\{[^}]*min-height:\s*var\(--ui-target\);/);
});
