import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const routeDeploy = await readFile(
  new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url),
  "utf8",
);

test("les nouveaux sites Next.js reçoivent le garde de suspension et sa variable par défaut", () => {
  assert.match(routeDeploy, /assurerMiddlewareSuspension\(config\.githubOwner, repoName, depot\.default_branch, config\.githubToken\)/);
  assert.match(routeDeploy, /const fonction = Number\(major\) >= 16 \? "proxy" : "middleware"/);
  assert.match(routeDeploy, /process\.env\.SITE_SUSPENDED !== "true"/);
  assert.match(routeDeploy, /status: 503/);
  assert.match(routeDeploy, /"Cache-Control": "no-store, no-cache, must-revalidate"/);
  assert.match(routeDeploy, /key: "SITE_SUSPENDED", value: "false"/);
  assert.match(routeDeploy, /environmentVariables: variablesNouveauProjet/);
  assert.match(routeDeploy, /await ecrireVariablesVercel\(config, projetExistant\.id, environmentVariables\)/);
});
