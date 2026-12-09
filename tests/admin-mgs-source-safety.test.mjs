import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import test from "node:test";

const ROOT = join(import.meta.dirname, "..", "app", "api", "admin", "agency");

async function routeFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await routeFiles(path));
    else if (entry.name === "route.ts") files.push(path);
  }
  return files;
}

test("les routes admin agency deleguent toutes les donnees a MGS", async () => {
  const routes = await routeFiles(ROOT);
  assert.ok(routes.length > 0, "Le domaine agency doit contenir des routes");

  for (const path of routes) {
    const route = relative(join(ROOT, "..", "..", "..", ".."), path);
    // Cette sonde appelle un site client externe ; elle ne lit ni n'ecrit la base.
    if (route === "app/api/admin/agency/royal-shop/readiness/route.ts") continue;

    const source = await readFile(path, "utf8");
    assert.match(source, /from ["']@\/lib\/mgs-api\/admin-proxy["']/, `${route} doit utiliser proxyAdmin`);
    assert.doesNotMatch(source, /getAdminClient|supabase\/admin|from ["'][^"']*supabase/, `${route} ne doit pas ecrire directement dans Supabase`);
  }
});
