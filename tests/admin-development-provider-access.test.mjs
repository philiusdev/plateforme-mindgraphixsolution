import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Routes de developpement de la console.
 *
 * Depuis la bascule, la console ne parle plus directement a GitHub ni a Vercel :
 * elle verifie la session et le role, puis relaie vers `mgs-vps`. Les garanties
 * metier (jetons personnels, limitation fournisseur, verification du depot,
 * masquage des secrets) sont prouvees par la suite de tests de `mgs-vps`.
 */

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

test("l'inventaire des fournisseurs est garde puis relaye au VPS", () => {
  assert.match(inventaire, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(inventaire, /proxyAdmin\(request, \{[\s\S]{0,120}"\/v1\/admin\/development\/providers"/);
  assert.match(inventaire, /search: new URL\(request\.url\)\.search/);
  // Seul un role autorise a rattacher un depot peut demander tous les depots.
  assert.match(inventaire, /inclure_non_lies[\s\S]{0,260}"github\.manage"/);
  assert.match(comptesUi, /Aucun dépôt de ce compte n’est associé à un site/);
  assert.match(comptesUi, /Aucun dépôt lié ne correspond à ce filtre/);
});

test("l'explorateur GitHub garde la permission puis relaie la lecture", () => {
  assert.match(depot, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(depot, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(depot, /proxyAdmin\(request, \{[\s\S]{0,140}"\/v1\/admin\/development\/providers\/github\/repository"/);
  assert.match(depot, /search: new URL\(request\.url\)\.search/);
});

test("les appels Vercel gardent la permission puis relaient au VPS", () => {
  for (const [source, chemin] of [
    [deploiements, "/v1/admin/development/providers/deployments"],
    [logs, "/v1/admin/development/providers/deployments/"],
  ]) {
    assert.match(source, /requirePlatformPermission\(request, "development\.view"\)/);
    assert.match(source, /roleAutorisePermission\(authorization\.role, "vercel\.view"\)/);
    assert.ok(source.includes(chemin), `chemin ${chemin}`);
    assert.match(source, /proxyAdmin\(/);
  }
  assert.match(logs, /encodeURIComponent\(deploymentId\)/);
  assert.match(logs, /\/logs`/);
});

test("les mutations de comptes gardent la permission et delèguent le step-up", () => {
  for (const handler of ["POST", "PATCH", "DELETE"]) {
    const position = comptes.indexOf(`export async function ${handler}`);
    assert.notEqual(position, -1);
    const corps = comptes.slice(position);
    assert.match(corps, /requirePlatformPermission\(request, "development\.edit"\)/);
    assert.match(corps, /proxyAdmin\(request, \{[\s\S]{0,40}chemin: CHEMIN/);
  }
  assert.match(comptes, /export async function GET[\s\S]{0,200}"development\.view"/);
  assert.match(mode, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(mode, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/development\/comptes\/mode"/);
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
  // L'ecriture idempotente (une ligne par administrateur et fournisseur) est
  // desormais assuree par mgs-vps et prouvee par ses tests d'integration.
});

test("les ecritures GitHub gardent la permission et relaient au VPS", () => {
  assert.match(fichiers, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(fichiers, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(fichiers, /requirePlatformPermission\(request, "development\.edit"\)/);
  assert.match(fichiers, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
  assert.match(fichiers, /proxyAdmin\(request, \{ chemin: CHEMIN \}\)/);
});

test("la limitation fournisseur des sites reste fail-closed et conserve uniquement des empreintes", () => {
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
