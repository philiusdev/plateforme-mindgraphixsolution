import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");



test("la CI des pull requests est en lecture seule et sans secret", async () => {
  const workflow = await lire("../.github/workflows/ci.yml");

  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /contents:\s*read/);
  assert.match(workflow, /persist-credentials:\s*false/);
  assert.doesNotMatch(workflow, /pull_request_target/);
  assert.doesNotMatch(workflow, /secrets\./);
});


test("les secrets ne sont pas exposes aux actions de checkout ou d'installation", async () => {
  const workflows = await Promise.all([
    lire("../.github/workflows/ci.yml"),
    lire("../.github/workflows/sonde-fasomode.yml"),
    lire("../.github/workflows/site-runner.yml"),
  ]);

  for (const workflow of workflows) {
    assert.doesNotMatch(workflow, /^      [A-Z0-9_]+:\s*\$\{\{\s*secrets\./m);
    assert.doesNotMatch(workflow, /^\s*-?\s*uses:\s*[^\s]+@(?![0-9a-f]{40}\b)[^\s]+/m);
  }
});
