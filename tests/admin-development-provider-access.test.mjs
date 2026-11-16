import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const inventaire = lire("../app/api/admin/development/providers/route.ts");
const depot = lire("../app/api/admin/development/providers/github/repository/route.ts");
const deploiements = lire("../app/api/admin/development/providers/deployments/route.ts");
const logs = lire("../app/api/admin/development/providers/deployments/[deploymentId]/logs/route.ts");
const comptes = lire("../app/api/admin/development/comptes/route.ts");
const comptesUi = lire("../components/admin/comptes-fournisseurs.tsx");
const mode = lire("../app/api/admin/development/comptes/mode/route.ts");
const fichiers = lire("../app/api/admin/development/comptes/fichiers/route.ts");
const limites = lire("../lib/admin-provider-rate-limit.ts");
const migration = lire("../supabase/migrations/202611070002_limiter_acces_fournisseurs_admin.sql");

test("les comptes personnels exposent uniquement les depots de leur compte autorise", () => {
  assert.match(inventaire, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(inventaire, /compte_id: z\.string\(\)\.uuid\(\)\.optional\(\)/);
  assert.match(inventaire, /jetonCompte\(parsed\.data\.compte_id, authorization\.email/);
  assert.match(inventaire, /api\.github\.com\/user\/repos/);
  assert.match(inventaire, /inclure_non_lies: z\.literal\("true"\)\.optional\(\)/);
  assert.match(inventaire, /parsed\.data\.inclure_non_lies \? undefined : compte\?\.id/);
  assert.match(inventaire, /parsed\.data\.inclure_non_lies[\s\S]{0,220}"github\.manage"/);
  assert.match(inventaire, /\.eq\("compte_github_id", compteId\)/);
  assert.match(inventaire, /!parsed\.data\.inclure_non_lies/);
  assert.match(inventaire, /depot\.site_associe \|\| !filtrer/);
  assert.match(inventaire, /api\.vercel\.com\/v9\/projects/);
  assert.match(inventaire, /verifierLimiteFournisseur\([\s\S]{0,80}"provider_inventory"/);
  assert.match(inventaire, /signal: AbortSignal\.timeout/);
  assert.match(inventaire, /RESPONSE_LIMIT/);
  assert.equal((inventaire.match(/"provider_inventory"/g) ?? []).length, 1);
  assert.match(comptesUi, /Aucun dépôt de ce compte n’est associé à un site/);
  assert.match(comptesUi, /Aucun dépôt lié ne correspond à ce filtre/);
});

test("l'explorateur GitHub valide les depots et limite chaque lecture", () => {
  assert.match(depot, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(depot, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(depot, /repository: z\.string\(\)\.trim\(\)\.min\(3\)\.max\(201\)/);
  assert.match(depot, /https:\/\/api\.github\.com\/repos\//);
  assert.match(depot, /verifierLimiteFournisseur\([\s\S]{0,80}"provider_repository"/);
  assert.match(depot, /LIMITE_REPONSE/);
  assert.match(depot, /AbortSignal\.timeout/);
});

test("les appels Vercel verifient la permission et sont limites avant le fournisseur", () => {
  for (const [source, action] of [
    [deploiements, "provider_deployments"],
    [logs, "provider_logs"],
  ]) {
    assert.match(source, /requirePlatformPermission\(request, "development\.view"\)/);
    assert.match(source, /roleAutorisePermission\(authorization\.role, "vercel\.view"\)/);
    assert.match(source, /jetonCompte\(parsed\.data\.compte_id, authorization\.email, "vercel"\)/);
    assert.match(source, /verifierLimiteFournisseur\(/);
    assert.ok(source.includes(`"${action}"`));
    assert.match(source, /AbortSignal\.timeout/);
  }
});

test("les changements de compte et de mode ont step-up et limitation atomique", () => {
  for (const handler of ["POST", "PATCH", "DELETE"]) {
    const position = comptes.indexOf(`export async function ${handler}`);
    assert.notEqual(position, -1);
    const corps = comptes.slice(position);
    assert.match(corps, /requirePlatformPermission/);
    assert.match(corps, /exigerCodePersonnel\(request, authorization\.email\)/);
    assert.match(corps, /verifierLimiteFournisseur\([\s\S]{0,100}"provider_account_mutation"/);
  }
  assert.match(mode, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(mode, /verifierLimiteFournisseur\([\s\S]{0,100}"provider_account_mutation"/);
});

test("le mode compte unique utilise les comptes centraux aussi pour les sites existants", () => {
  const lib = lire("../lib/comptes-fournisseurs.ts");
  const interfaceComptes = lire("../components/admin/comptes-fournisseurs.tsx");
  const jetonsSite = lib.slice(lib.indexOf("export async function jetonsSite"));

  assert.match(jetonsSite, /if \(mode\.mode === "unique"\)/);
  assert.match(jetonsSite, /const sitePerso = await jetonsSiteLies\(admin, siteId\);/);
  assert.match(jetonsSite, /if \(sitePerso\) return sitePerso;/);
  assert.match(jetonsSite, /compteAvecJeton\(mode\.compte_github_id, "github"\)/);
  assert.match(jetonsSite, /compteAvecJeton\(mode\.compte_vercel_id, "vercel"\)/);
  assert.match(jetonsSite, /Promise\.allSettled/);
  assert.match(jetonsSite, /resultat\.vercelTeamId = lectureVercel\.value\.compte\.team_id/);
  assert.match(interfaceComptes, /Nouvelles créations et projets non rattachés/);
  assert.match(interfaceComptes, /ne basculera pas vers un compte individuel/);
});

test("remplacer un jeton conserve le réglage de partage existant", () => {
  assert.match(comptesUi, /function basculerFormulaire\(\) \{\s*const ouvrir = !formulaire;\s*if \(ouvrir\) setPartage\(compte\?\.shared \?\? true\);\s*setFormulaire\(ouvrir\);\s*\}/);
  assert.match(comptesUi, /le réglage de partage actuel est conservé/);
  assert.match(comptes, /onConflict: "admin_email,provider"/);
});

test("les ecritures GitHub exigent une branche de collaboration, une confirmation et une limite", () => {
  assert.match(fichiers, /BRANCHE_COLLABORATION = \/\^mgs\\\/collaboration\\\//);
  assert.match(fichiers, /depot\.default_branch === parsed\.data\.branch/);
  assert.match(fichiers, /masquerSecrets\(parsed\.data\.content\)\.masquages > 0/);
  assert.match(fichiers, /exigerCodePersonnel\(request, authorization\.email\)/);
  assert.equal((fichiers.match(/"provider_repository_write"/g) ?? []).length, 2);
  assert.match(fichiers, /Le fichier a changé sur cette branche depuis son chargement/);
});

test("la limitation fournisseur est fail-closed et conserve uniquement des empreintes", () => {
  assert.match(limites, /createHmac\("sha256", cle\)/);
  assert.match(limites, /empreinteIpRequete\(request\)/);
  assert.match(limites, /consume_admin_provider_rate_limit/);
  assert.match(limites, /reponseLimiteFournisseurIndisponible/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /interval '15 minutes'/);
  assert.match(migration, /provider_repository_write/);
  assert.match(migration, /provider_account_mutation/);
  assert.match(migration, /grant execute on function public\.consume_admin_provider_rate_limit\(text, text, text\)\s+to service_role/);
  assert.doesNotMatch(migration, /^\s*(?:email|ip)\s+(?:text|varchar)/m);
});
