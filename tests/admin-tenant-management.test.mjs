import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";


// Le dossier `supabase/` a ete supprime : les mutations vivent dans mgs-vps.
const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");

test("les mutations de membres passent par mgs-vps, jamais par la console", () => {
  // La mutation est faite par `mgs-vps` dans sa transaction ; la console ne
  // peut plus appeler la RPC ni écrire `memberships` elle-même.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.doesNotMatch(routeAdmin, /modifier_membre_tenant|tenant_memberships|\.rpc\(/);
});
