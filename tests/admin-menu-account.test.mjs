import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("menu compte : le profil, la securite et la session sont distingues visuellement", async () => {
  const [component, styles] = await Promise.all([
    lire("../components/admin/menu-compte.tsx"),
    lire("../components/admin/menu-compte.module.css"),
  ]);

  assert.match(component, /<span className=\{styles\.groupeLibelle\}>Profil<\/span>/);
  assert.match(component, /<span className=\{styles\.groupeLibelle\}>Sécurité<\/span>/);
  assert.match(component, /<span className=\{styles\.groupeLibelle\}>Session<\/span>/);
  assert.match(component, /className=\{styles\.deconnexion\}/);
  assert.match(styles, /\.groupeLibelle\s*\{[^}]*text-transform:\s*uppercase/);
  assert.match(styles, /\.deconnexion\s*\{[^}]*border:\s*1px solid color-mix\(in srgb, var\(--danger\) 38%, var\(--line\)\)/);
});
