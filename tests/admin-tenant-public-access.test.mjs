import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { appliquerParLots } from "../lib/parallele-borne.ts";

const route = await readFile(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
const parallel = await readFile(new URL("../lib/parallele-borne.ts", import.meta.url), "utf8");
const archiveRoute = await readFile(
  new URL("../app/api/admin/sites/archive/route.ts", import.meta.url),
  "utf8",
);
const interfaceEspaces = await readFile(
  new URL("../components/admin/liste-espaces.tsx", import.meta.url),
  "utf8",
);
const migration = await readFile(
  new URL("../supabase/migrations/202611090003_proteger_liens_publics_suspendus.sql", import.meta.url),
  "utf8",
);

test("les lots continuent après un échec et ne dépassent jamais la limite", async () => {
  let actifs = 0;
  let maximum = 0;
  const traites = [];
  const resultats = await appliquerParLots([0, 1, 2, 3, 4], 2, async (element) => {
    traites.push(element);
    actifs += 1;
    maximum = Math.max(maximum, actifs);
    await new Promise((resolve) => setTimeout(resolve, 1));
    actifs -= 1;
    if (element === 2) throw new Error("échec simulé");
  });
  assert.equal(maximum, 2);
  assert.deepEqual(traites, [0, 1, 2, 3, 4]);
  assert.deepEqual(resultats.map((resultat) => resultat.status), [
    "fulfilled",
    "fulfilled",
    "rejected",
    "fulfilled",
    "fulfilled",
  ]);
});

test("sécuriser les liens ne confirme pas à tort une nouvelle suspension", () => {
  assert.match(dashboard, /espace\.status === "suspended"[\s\S]*?Les liens publics de « \$\{espace\.name\} » sont sécurisés ; l’espace reste suspendu/);
});

test("un partiel recharge les sections avant l'erreur affichee", () => {
  assert.match(
    dashboard,
    /details\?\.status === "partial"[\s\S]*?await lire\(sections\)\.catch\(\(\) => false\)/,
  );
});
