import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

test("le garde-fou refuse un dépôt propre mais rejette les fichiers de reconnaissance", () => {
  const out = execFileSync(process.execPath, ["scripts/verify-hercules-false-positives.mjs"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.match(out, /Aucun fichier/);
});
