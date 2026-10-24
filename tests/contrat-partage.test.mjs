import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

test("parité du contrat partagé", () => {
  const script = resolve(process.cwd(), "..", "scripts", "verifier-contrat-partage.mjs");
  const out = execFileSync(process.execPath, [script], { encoding: "utf8" });
  assert.match(out, /Parité parfaite/);
});
