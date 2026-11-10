import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const composant = readFileSync(
  new URL("../components/admin-activite-clients.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin-activite-clients.module.css", import.meta.url),
  "utf8",
);

test("les filtres d’activité passent en pile et restent tactiles sur mobile", () => {
  assert.match(composant, /className=\{`toolbar \$\{styles\.barreRecherches\}`\}/);
  assert.doesNotMatch(composant, /style=\{\{\s*flex:\s*1,\s*justifyContent:/);
  assert.match(
    styles,
    /@media \(max-width: 640px\) \{[\s\S]*?\.barreRecherches \{[^}]*flex-direction: column;/,
  );
  assert.match(styles, /\.rechercheBoutique input\s*\{[^}]*min-height: var\(--ui-target\);/);
  assert.match(styles, /\.selecteurBoutiques button\s*\{[^}]*min-height: var\(--ui-target\);/);
});
