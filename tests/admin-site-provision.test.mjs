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

test("le type et le nom du site sont transmis au modèle Vercel", () => {
  assert.match(routeProvision, /site_type: input\.site_type/);
  assert.match(routeDeploy, /site_type: typeSite\.data/);
  assert.match(routeDeploy, /key: "MGS_SITE_NAME", value: entrees\.site_name/);
  assert.match(routeDeploy, /key: "MGS_SITE_TYPE", value: entrees\.site_type/);
  assert.match(routeDeploy, /key: "MGS_TEMPLATE_VERSION", value: "1\.2\.0"/);
  assert.match(routeDeploy, /site_type: TypeSite/);
  assert.match(routeDeploy, /z\.enum\(TYPES_SITE\)\.safeParse\(linkedSite\.site_type\)/);
});

test("les applications mobiles utilisent aussi la création automatique et le modèle Expo", () => {
  assert.match(routeProvision, /const automatisationDemandee = input\.auto_deploy !== false/);
  assert.doesNotMatch(routeProvision, /site_type !== "application"/);
  assert.match(interfaceProvision, /modèle Expo fournit un APK Android/);
  assert.match(routeDeploy, /templates\/expo-generic\/mobile\/app\.config\.ts/);
  assert.match(routeDeploy, /templates\/next-generic\/app\/api\/mobile\/config\/route\.ts/);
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
  assert.match(routeProvision, /if \(!userId && invitationDifferee\)[\s\S]{0,350}admin\.auth\.admin\.createUser/);
  assert.match(routeProvision, /if \(userId\)[\s\S]{0,220}tenant_memberships/);
});

test("le callback central transmet les liens d’invitation et de confirmation au site", () => {
  assert.match(routeSiteCallback, /value === "magiclink" \|\| value === "invite" \|\| value === "signup"/);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("token_hash", tokenHash\)/);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("next", "\/espace-client"\)/);
  assert.doesNotMatch(routeSiteCallback, /searchParams\.set\("next", "\/admin"\)/);
});

test("l’interface distingue les ressources créées du statut de déploiement confirmé", () => {
  assert.match(interfaceProvision, /creerProjetAutomatique/);
  assert.match(interfaceProvision, /auto_deploy/);
  assert.match(interfaceProvision, /attend la confirmation du webhook Vercel/);
  assert.doesNotMatch(interfaceProvision, /100% automatique|déploiement instantané/i);
});

test("les ressources existantes ne sont reprises que si la base les associe au même site", () => {
  assert.match(routeDeploy, /\.select\("github_repository,vercel_project_id"\)/);
  assert.match(routeDeploy, /githubRequestOptionnel<\{[\s\S]{0,120}\}>\(`\/repos\/\$\{githubRepository\}`/);
  assert.match(routeDeploy, /projetVercelOptionnel\(config, projetEnregistre \?\? repoName\)/);
  assert.match(routeDeploy, /upsert=true/);
  assert.match(routeDeploy, /lienExistant = true/);
  assert.match(routeDeploy, /lien_existant: lienExistant/);
  assert.match(routeDeploy, /if \(depotExistant && !depotAssocieAuSite\)/);
  assert.match(routeDeploy, /if \(projetExistant && \(!projetEnregistre \|\| projetExistant\.id !== projetEnregistre\)\)/);
  assert.match(routeDeploy, /projetExistant\.link\.org/);
  assert.match(routeDeploy, /\.is\("github_repository", null\)/);
  assert.match(routeDeploy, /\.is\("vercel_project_id", null\)/);
  assert.match(routeDeploy, /if \(site\.github_repository && site\.vercel_project_id\)/);
  const lectureDepot = routeDeploy.indexOf("githubRequestOptionnel<{");
  const generationDepot = routeDeploy.indexOf("/generate`");
  assert.notEqual(lectureDepot, -1);
  assert.notEqual(generationDepot, -1);
  assert.ok(lectureDepot < generationDepot);
  const lectureProjet = routeDeploy.indexOf("projetVercelOptionnel(config, projetEnregistre ?? repoName)");
  const creationProjet = routeDeploy.indexOf("/v11/projects${projectQuery");
  assert.notEqual(lectureProjet, -1);
  assert.notEqual(creationProjet, -1);
  assert.ok(lectureProjet < creationProjet);
  const verificationProjet = routeDeploy.indexOf("if (projetExistant && (!projetEnregistre");
  const miseAJourVariables = routeDeploy.indexOf("await ecrireVariablesVercel");
  assert.ok(verificationProjet < miseAJourVariables);
});

test("un nom deja pris est signale avant toute creation", () => {
  assert.match(routeDeploy, /export async function verifierDisponibiliteNom/);
  assert.match(routeDeploy, /proposerNomsLibres/);
  assert.match(routeDeploy, /githubRequestOptionnel<\{ full_name\?: string \}>\(`\/repos\/\$\{repo\}`/);
  assert.match(routeDeploy, /redirect: "manual"/);
  assert.match(routeDeploy, /response\.status >= 300 && response\.status < 400/);
  assert.match(routeProvision, /await verifierDisponibiliteNom\(config, input\.site_name\)/);
  const verificationNom = routeProvision.indexOf("await verifierDisponibiliteNom(config, input.site_name)");
  const creation = routeProvision.indexOf('admin.rpc("provisionner_site_client"');
  assert.notEqual(verificationNom, -1);
  assert.notEqual(creation, -1);
  assert.ok(verificationNom < creation, "le nom doit etre verifie avant toute ecriture en base");
  assert.match(routeProvision, /code: "NOM_DEJA_UTILISE"/);
  assert.match(routeProvision, /suggestions: disponibilite\.suggestions/);
  assert.match(interfaceProvision, /setSuggestionsNom/);
  assert.match(interfaceProvision, /reprendreNom/);
});

test("l’interface ne présente pas un compte client non invité comme prêt à se connecter", () => {
  assert.match(interfaceProvision, /accesClient\.invitation_sent/);
  assert.match(interfaceProvision, /accesClient\.existing_account/);
  assert.match(interfaceProvision, /aucune invitation n’a été confirmée[\s\S]{0,100}ne peut pas encore activer son accès/i);
  assert.match(interfaceProvision, /role=\{!accesClient\.invitation_sent && !accesClient\.existing_account \? "alert" : "status"\}/);
});

test("le nettoyage d’un provisionnement échoué supprime les sites avant l’espace", () => {
  const debut = routeProvision.indexOf("async function supprimerEspaceIncomplet");
  const fin = routeProvision.indexOf("export async function GET");
  assert.notEqual(debut, -1);
  assert.notEqual(fin, -1);
  const nettoyage = routeProvision.slice(debut, fin);

  const suppressionSites = nettoyage.indexOf('.from("sites")');
  const suppressionEspace = nettoyage.indexOf('.from("tenants")');
  assert.notEqual(suppressionSites, -1);
  assert.notEqual(suppressionEspace, -1);
  assert.ok(
    suppressionSites < suppressionEspace,
    "les sites doivent être supprimés avant l’espace : sites.tenant_id n’est pas en cascade",
  );
  assert.match(nettoyage, /\.eq\("tenant_id", tenantId\)/);
  assert.match(nettoyage, /\.eq\("id", tenantId\)/);
});

test("les suppressions directes de sites et d’espaces sont refusées au profit de l’archivage", () => {
  assert.match(routeAdmin, /kind: z\.literal\("site"\)/);
  assert.match(routeAdmin, /kind: z\.literal\("tenant"\)/);
  assert.match(routeAdmin, /Les sites ne peuvent pas être supprimés[\s\S]{0,180}status: 409/);
  assert.match(routeAdmin, /Les espaces clients ne peuvent pas être supprimés[\s\S]{0,180}status: 409/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)\s*\.delete\(/);
  assert.doesNotMatch(routeAdmin, /\.from\("tenants"\)\s*\.delete\(/);
});
