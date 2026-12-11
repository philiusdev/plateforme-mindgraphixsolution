import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const routeDeploy = await readFile(
  new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url),
  "utf8",
);

test("les nouveaux sites Next.js reçoivent le garde de suspension et sa variable par défaut", () => {
  // Le garde de suspension (middleware/proxy selon la version de Next),
  // sa reponse 503 et la variable `SITE_SUSPENDED=false` sont poses par
  // mgs-vps a la creation du projet : la route console ne fait que relayer.
  assert.match(routeDeploy, /const CHEMIN = "\/v1\/admin\/sites\/deploy"/);
  assert.match(routeDeploy, /proxyAdmin\(request, \{[\s\S]{0,160}chemin: CHEMIN/);
  assert.match(routeDeploy, /requirePlatformPermission\(request, "sites\.provision"\)/);
  assert.doesNotMatch(routeDeploy, /assurerMiddlewareSuspension|SITE_SUSPENDED|getAdminClient|@supabase\/|supabase-admin/);
});
