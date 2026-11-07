import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin-dashboard.module.css", import.meta.url),
  "utf8",
);
const options = readFileSync(
  new URL("../components/admin/menu-options.tsx", import.meta.url),
  "utf8",
);

test("le lien de section est dans Options et la barre mobile tient sur une ligne", () => {
  assert.doesNotMatch(tableauDeBord, /styles\.copierLien/);
  assert.match(options, /Copier le lien de cette section/);
  assert.match(styles, /@media \(max-width: 560px\) \{[\s\S]*?\.actionsOutils \{[^}]*flex-wrap: nowrap;/);
});
