import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("le centre de contrôle utilise le diagnostic universel, filtre et actualise les sites", async () => {
  const dashboard = await readFile(
    new URL("../components/admin/sante-plateforme.tsx", import.meta.url),
    "utf8",
  );

  assert.match(dashboard, /\/api\/admin\/sites\/readiness\?offset=/);
  assert.match(dashboard, /type="search"/);
  assert.match(dashboard, /setStatutFiltre\("indisponible"\)/);
  assert.match(dashboard, /document\.visibilityState === "visible"/);
  assert.match(dashboard, /Ouvrir le site/);
  assert.match(dashboard, /recontrolerSite\(site\.site_id\)/);
  assert.match(dashboard, /Exporter la sélection en CSV/);
  // L'export passe par le neutraliseur partage (lib/admin-csv), pas par une copie inline.
  assert.match(dashboard, /import \{ serialiserCsv \} from "@\/lib\/admin-csv"/);
  assert.match(dashboard, /serialiserCsv\(/);
  assert.doesNotMatch(dashboard, /const sur = /);
  assert.doesNotMatch(dashboard, /royal-shop\/readiness|Royal Shop/);
});

test("un échec de sonde reste visible avec les données précédentes et propose une reprise", async () => {
  const dashboard = await readFile(
    new URL("../components/admin/sante-plateforme.tsx", import.meta.url),
    "utf8",
  );

  assert.match(dashboard, /\{erreur && \(/);
  assert.doesNotMatch(dashboard, /\{erreur && !sante/);
  assert.match(dashboard, /La dernière mesure réussie reste affichée\./);
  assert.match(dashboard, /Réessayer la sonde/);
  assert.match(dashboard, /Les résultats précédents restent affichés\./);
  assert.match(dashboard, /Réessayer les diagnostics/);
});

test("la route de santé relaie le recontrôle unitaire à l'API", async () => {
  const route = await readFile(
    new URL("../app/api/admin/sites/readiness/route.ts", import.meta.url),
    "utf8",
  );

  // Le filtrage, la borne d'identifiant et la sonde vivent dans mgs-vps.
  assert.match(route, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(route, /chemin: "\/v1\/admin\/sites\/readiness"/);
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /getAdminClient|@supabase/);
});
