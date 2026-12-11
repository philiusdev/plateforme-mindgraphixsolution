import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";


const migration = readFileSync(
  new URL("../supabase/migrations/202610300004_proteger_administrateurs_des_espaces.sql", import.meta.url),
  "utf8",
);
const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");

test("les mutations de membres sont atomiques et protegees par un verrou par espace", () => {
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /v_nombre_admins <= 1/);
  assert.match(migration, /outcome', 'last_admin/);
  assert.match(migration, /grant execute on function public\.modifier_membre_tenant[\s\S]*to service_role/);
  // La mutation est faite par `mgs-vps` dans sa transaction ; la console ne
  // peut plus appeler la RPC ni écrire `memberships` elle-même.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.doesNotMatch(routeAdmin, /modifier_membre_tenant|tenant_memberships|\.rpc\(/);
});
