import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeProvision = readFileSync(
  new URL("../app/api/admin/sites/provision/route.ts", import.meta.url),
  "utf8",
);
const interfaceProvision = readFileSync(
  new URL("../components/admin/provisionner-site.tsx", import.meta.url),
  "utf8",
);
const routeAdmin = readFileSync(
  new URL("../app/api/admin/route.ts", import.meta.url),
  "utf8",
);

test("le provisionnement déclenche l’automatisation serveur uniquement à la demande", () => {
  assert.match(routeProvision, /auto_deploy/);
  assert.match(routeProvision, /creerProjet/);
  assert.match(routeProvision, /configurationPrete/);
  assert.match(interfaceProvision, /auto_deploy: automatisationDemandee/);
  assert.match(interfaceProvision, /data\.deploiement/);
  assert.match(routeProvision, /adresseCompatibleAvecProjet\(input\.url \|\| null, input\.site_name\)/);
  assert.doesNotMatch(interfaceProvision, /fetch\("\/api\/admin\/sites\/deploy"/);
});

test("l’interface distingue les ressources créées du statut de déploiement confirmé", () => {
  assert.match(interfaceProvision, /creerProjetAutomatique/);
  assert.match(interfaceProvision, /auto_deploy/);
  assert.match(interfaceProvision, /attend la confirmation du webhook Vercel/);
  assert.doesNotMatch(interfaceProvision, /100% automatique|déploiement instantané/i);
});

test("les suppressions directes de sites et d’espaces sont refusées au profit de l’archivage", () => {
  assert.match(routeAdmin, /kind: z\.literal\("site"\)/);
  assert.match(routeAdmin, /kind: z\.literal\("tenant"\)/);
  assert.match(routeAdmin, /Les sites ne peuvent pas être supprimés[\s\S]{0,180}status: 409/);
  assert.match(routeAdmin, /Les espaces clients ne peuvent pas être supprimés[\s\S]{0,180}status: 409/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)\s*\.delete\(/);
  assert.doesNotMatch(routeAdmin, /\.from\("tenants"\)\s*\.delete\(/);
});
