import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("ouvrir les options ne peut pas agrandir le bandeau desktop", async () => {
  const [component, menu] = await Promise.all([
    lire("../components/admin/menu-options.tsx"),
    lire("../components/admin/menu-options.module.css"),
  ]);

  assert.match(component, /createPortal\([\s\S]*?document\.body/);
  assert.match(component, /getBoundingClientRect\(\)/);
  assert.match(menu, /\.panneau\s*\{[^}]*position:\s*fixed;/);
  assert.match(
    menu,
    /\.panneau\s*\{[^}]*max-height:\s*calc\(100dvh - var\(--ui-space-5\)\);/,
  );
});
