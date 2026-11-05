import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("ouvrir les options ne peut pas agrandir le bandeau desktop", async () => {
  const [dashboard, menu] = await Promise.all([
    lire("../components/admin-dashboard.module.css"),
    lire("../components/admin/menu-options.module.css"),
  ]);

  assert.match(dashboard, /\.topbar\s*\{[^}]*height:\s*60px;[^}]*flex:\s*0 0 60px;/);
  assert.match(dashboard, /@media \(max-width: 1180px\)\s*\{[\s\S]*?\.topbar\s*\{[^}]*height:\s*auto;[^}]*flex-basis:\s*auto;/);
  assert.match(menu, /\.panneau\s*\{[^}]*position:\s*absolute;/);
  assert.match(menu, /@media \(max-width: 760px\)\s*\{[\s\S]*?\.panneau\s*\{[^}]*position:\s*fixed;/);
});
