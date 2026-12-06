import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Contrat de la sonde après un changement d'URL publique.
 *
 * L'invalidation de `sites.probed_at`/`reachable` appartient désormais à
 * `mgs-vps`, qui la fait dans la même transaction que la mise à jour du site
 * et après le journal. La console ne peut plus modifier un site en local ni
 * oublier cette invalidation : elle relaie uniquement le PATCH.
 */
const route = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");

test("le PATCH du site est relayé et l'invalidation de sonde reste dans le service", () => {
  assert.match(route, /export async function PATCH/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: "\/v1\/admin" \}\)/);
  assert.doesNotMatch(route, /probed_at|probedAt|reachable|\.from\("sites"\)|\.update\(/);
});
