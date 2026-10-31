import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeProvision = readFileSync(
  new URL("../app/api/admin/sites/provision/route.ts", import.meta.url),
  "utf8",
);
const routeDeploy = readFileSync(
  new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url),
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
const routeSiteCallback = readFileSync(
  new URL("../app/auth/site-callback/route.ts", import.meta.url),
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

test("les accès GitHub/Vercel sont vérifiés avant de créer un client", () => {
  const verification = routeProvision.indexOf("await verifierConfigurationProvisionnement(config)");
  const creation = routeProvision.indexOf('admin.rpc("provisionner_site_client"');
  assert.notEqual(verification, -1);
  assert.notEqual(creation, -1);
  assert.ok(verification < creation);
  assert.match(routeDeploy, /Le jeton Vercel ne donne pas accès au compte/);
  assert.match(routeProvision, /if \(!automatisationDemandee && !input\.url\)/);
  assert.match(routeProvision, /automatisationDemandee && !adresseCompatibleAvecProjet\(input\.url \|\| null, input\.site_name\)/);
});

test("l’invitation d’un nouveau client sans URL attend que son site automatique soit prêt", () => {
  assert.match(routeProvision, /const invitationDifferee = !userId && !input\.url && automatisationDemandee/);
  assert.match(routeProvision, /inviterResponsable: invitationDifferee/);
  assert.match(routeDeploy, /if \(entrees\.inviterResponsable\)/);
  assert.match(routeDeploy, /client_user_id: clientUserId/);
  assert.match(routeProvision, /if \(deploiement\.client_user_id\)/);
  assert.doesNotMatch(routeProvision, /admin\.auth\.admin\.createUser\([\s\S]{0,180}automatisationDemandee/);
});

test("le callback central transmet les liens d’invitation et de confirmation au site", () => {
  assert.match(routeSiteCallback, /value === "magiclink" \|\| value === "invite" \|\| value === "signup"/);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("token_hash", tokenHash\)/);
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
