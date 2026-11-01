import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeCode = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/code/route.ts", import.meta.url),
  "utf8",
);
const routeIntegrations = readFileSync(
  new URL("../app/api/admin/sites/integrations/route.ts", import.meta.url),
  "utf8",
);
const routeOverview = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/overview/route.ts", import.meta.url),
  "utf8",
);
const ficheSite = readFileSync(new URL("../components/admin/fiche-site.tsx", import.meta.url), "utf8");
const editeur = readFileSync(new URL("../components/admin/editeur-code.tsx", import.meta.url), "utf8");

test("la lecture du code exige development.view et github.view", () => {
  assert.match(routeCode, /export async function GET/);
  assert.match(routeCode, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeCode, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
});

test("les ecritures exigent une confirmation recente", () => {
  assert.equal(
    (routeCode.match(/exigerReauthentification\(request, authorization\.email\)/g) ?? []).length,
    2,
  );
});

test("la branche principale reste consultable, mais jamais modifiable", () => {
  assert.match(
    routeCode,
    /if \(branch !== repository\.default_branch && !brancheDeveloppementValide\(params\.data\.siteId, branch\)\)/,
  );
  assert.match(routeCode, /read_only: !parsed\.data\.branch \|\| branch === repository\.default_branch/);
});

test("un depot sans projet Vercel ne bloque pas les ecritures", () => {
  assert.match(
    routeCode,
    /if \(!depot\.vercelProjectId\) \{[\s\S]{0,300}return null;/,
  );
});

test("les ecritures exigent development.edit et github.manage", () => {
  assert.match(routeCode, /export async function POST/);
  assert.match(routeCode, /export async function PUT/);
  assert.equal(
    (routeCode.match(/requirePlatformPermission\(request, "development\.edit"\)/g) ?? []).length,
    2,
  );
  assert.match(routeCode, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
});

test("aucune ecriture ne peut viser la branche principale", () => {
  assert.match(
    routeCode,
    /repository\.default_branch === parsed\.data\.branch[\s\S]{0,200}status: 403/,
  );
  assert.match(
    routeCode,
    /branch === repo\.default_branch[\s\S]{0,200}status: 400/,
  );
  assert.match(routeCode, /brancheDeveloppementValide\(params\.data\.siteId, parsed\.data\.branch\)/);
  assert.match(routeCode, /mgs\/development\/\$\{siteId\}\//);
});

test("les fichiers sensibles et les secrets sont refuses ou masques", () => {
  assert.match(routeCode, /cheminSensible\(parsed\.data\.path\)/);
  assert.match(routeCode, /cheminSensible\(item\.path\)/);
  assert.match(routeCode, /masquerSecrets\(source\)/);
  assert.match(routeCode, /masquerSecrets\(parsed\.data\.content\)/);
  assert.match(routeCode, /status: 422/);
});

test("les previews Vercel sont auditees avant toute ecriture Git", () => {
  assert.match(routeCode, /verifierVariablesPreview\(resultat\.envs\)/);
  assert.match(routeCode, /verifierIsolationPreview\(depot\)/);
  assert.equal((routeCode.match(/await verifierIsolationPreview\(depot\)/g) ?? []).length, 2);
  assert.match(routeCode, /Preview\/Development/);
});

test("un commit ne s'applique que si le SHA lu correspond encore", () => {
  assert.match(routeCode, /if \(currentSha !== parsed\.data\.sha\)/);
  assert.match(routeCode, /fichiersActuels\.some\(\(sha, index\) => sha !== files\[index\]\.sha\)/);
  assert.match(routeCode, /status: 409/);
});

test("les actions de developpement sont journalisees", () => {
  for (const action of [
    "branche_developpement_creee",
    "fichier_developpement_modifie",
    "fichiers_developpement_commites",
    "pull_request_developpement_creee",
  ]) {
    assert.match(routeCode, new RegExp(action));
  }
  assert.match(routeCode, /journaliserAction\(getAdminClient\(\), authorization\.email/);
});

test("la fiche site ouvre un editeur de code dans une section dediee", () => {
  assert.match(ficheSite, /id: "development", label: "Développement"/);
  assert.match(ficheSite, /Ouvrir l’éditeur de code/);
  assert.match(ficheSite, /<EditeurCode/);
  assert.match(ficheSite, /canEdit=\{permissions\?\.development_edit === true\}/);
  assert.match(routeOverview, /development_edit: roleAutorisePermission\(authorization\.role, "development\.edit"\)/);
});

test("l'editeur reste sur les routes MGS et ne touche jamais la production", () => {
  assert.match(editeur, /\/api\/admin\/sites\/integrations\?site_id=/);
  assert.match(editeur, /\/code`, \{/);
  assert.match(editeur, /action: "create_branch"/);
  assert.match(editeur, /action: "create_pull_request"/);
  assert.match(editeur, /La branche principale est protégée/);
  assert.doesNotMatch(editeur, /force:\s*true/);
});

test("l'editeur ouvre le dossier deploye et sait creer un fichier", () => {
  assert.match(editeur, /const RACINE_DEPLOYEE = "templates\/next-generic"/);
  assert.match(editeur, /useState\(RACINE_DEPLOYEE\)/);
  assert.match(editeur, /repliRacine/);
  assert.match(editeur, /\+ Nouveau fichier/);
  assert.match(editeur, /sha: fichierOuvert\.sha/);
  assert.match(editeur, /nouveau \? true : brouillon !== fichierOuvert\.content/);
});

test("un dossier absent renvoie 404 et l'editeur revient a la racine", () => {
  assert.match(routeCode, /class ErreurGitHub extends Error/);
  assert.match(routeCode, /error instanceof ErreurGitHub && error\.statut === 404/);
  assert.match(editeur, /setRepliRacine\(true\)/);
  assert.match(editeur, /setRepliRacine\(false\)/);
});

test("la vue integrations annonce l'edition seulement aux roles autorises", () => {
  assert.match(routeIntegrations, /const editionSource = roleAutorisePermission\(authorization\.role, "development\.edit"\)/);
  assert.match(routeIntegrations, /source_editing: editionSource/);
  assert.match(routeIntegrations, /production_deploy: false/);
});
