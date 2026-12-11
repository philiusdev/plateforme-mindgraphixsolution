import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const vercelOps = lire("../lib/vercel-operations.ts");
const hebergement = lire("../lib/hebergement-site.ts");
const redeploy = lire("../app/api/admin/sites/[siteId]/redeploy/route.ts");
const env = lire("../app/api/admin/sites/[siteId]/env/route.ts");
const envVar = lire("../app/api/admin/sites/[siteId]/env/[varId]/route.ts");
const domaines = lire("../app/api/admin/sites/[siteId]/domaines/route.ts");
const domaine = lire("../app/api/admin/sites/[siteId]/domaines/[domaine]/route.ts");
const verificationDomaine = lire("../app/api/admin/sites/[siteId]/domaines/[domaine]/verification/route.ts");
const promote = lire("../app/api/admin/sites/[siteId]/deployments/[deploymentId]/promote/route.ts");
const annulation = lire("../app/api/admin/sites/[siteId]/deployments/[deploymentId]/cancel/route.ts");
const git = lire("../app/api/admin/sites/[siteId]/git/route.ts");
const baseDeDonnees = lire("../app/api/admin/development/base-de-donnees/route.ts");
const sauvegarde = lire("../.github/workflows/sauvegarde-production.yml");
const baseDeDonneesWorkflow = lire("../.github/workflows/base-de-donnees.yml");

test("les valeurs des variables d'environnement ne quittent jamais le serveur", () => {
  assert.match(vercelOps, /delete entree\.value/);
  assert.match(vercelOps, /type: "encrypted"/);
  // La reponse de creation Vercel a la forme { created: { id }, failed: [] } ;
  // l'identifiant est lu au bon endroit et `failed` non vide est un refus.
  assert.match(vercelOps, /corps\.created/);
  assert.match(vercelOps, /corps\.failed/);
  // Aucun retour de l'API ne doit porter une cle « value » cote lecture.
  assert.doesNotMatch(vercelOps, /return\s*\{[^}]*\bvalue\b/);
  // La valeur ne part jamais dans un log (ni a la creation ni au remplacement).
  assert.doesNotMatch(vercelOps, /console\.(log|info|debug|error)\([^)]*(coros|vars?|value)/i);
});

test("le helper d’hébergement lie le site à ses propres jetons", () => {
  assert.match(hebergement, /jetonsSite\(site\.id\)/);
  assert.match(hebergement, /vercel_project_id/);
});

test("le redéploiement exige le droit Vercel, le code personnel et journalise", () => {
  assert.match(redeploy, /requirePlatformPermission\(request, "vercel\.deploy"\)/);
  assert.match(redeploy, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(redeploy, /journaliserAction/);
  assert.match(redeploy, /site_redeploie_production/);
  assert.match(vercelOps, /AbortSignal\.timeout/);
  // Redeploiement de la derniere production READY, jamais d’une tete de branche arbitraire.
  assert.match(vercelOps, /deploymentId/);
  assert.match(vercelOps, /forceNew", "1"/);
  assert.match(vercelOps, /target: "production"/);
});

test("la liste des variables est ouverte à la lecture, l’écriture est double-gatée", () => {
  assert.match(env, /requirePlatformPermission\(request, "vercel\.view"\)/);
  assert.match(env, /requirePlatformPermission\(request, "sites\.credentials\.manage"\)/);
  assert.match(env, /roleAutorisePermission\(authorization\.role, "secrets\.manage"\)/);
  assert.match(env, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(env, /journaliserAction/);
  assert.match(env, /encrypted/);
  assert.match(env, /CLE_ENV_ECART/);
  // Les cibles de la variable sont restreintes aux trois environnements Vercel.
  assert.match(env, /z\.enum\(CIBLES_ENV\)/);
});

test("la mise à jour et la suppression d’une variable reprennent le même double garde-fou", () => {
  assert.match(envVar, /requirePlatformPermission\(request, "sites\.credentials\.manage"\)/);
  assert.match(envVar, /secrets\.manage/);
  assert.match(envVar, /exigerReauthentification/);
  assert.match(envVar, /variable_env_modifiee/);
  assert.match(envVar, /variable_env_supprimee/);
});

test("les domaines se listent sans code personnel mais s’écrivent avec", () => {
  assert.match(domaines, /requirePlatformPermission\(request, "vercel\.view"\)/);
  assert.match(domaines, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(domaines, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(domaines, /journaliserAction/);
  assert.match(domaine, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(domaine, /domaine_projet_retire/);
  assert.match(verificationDomaine, /vercel\.view/);
  assert.match(verificationDomaine, /domaine_projet_verifie/);
  // Le DNS n’est jamais modifie par l’API : seul Vercel est appele.
  assert.doesNotMatch(domaines, /registrar|dns_update|update_dns/i);
  assert.doesNotMatch(domaine, /registrar|dns_update|update_dns/i);
});

test("la branche par défaut ne peut pas être supprimée depuis la console", () => {
  assert.match(git, /requirePlatformPermission\(request, "github\.manage"\)/);
  assert.match(git, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(git, /default_branch/);
  assert.match(git, /403/);
  assert.match(git, /branche_developpement_supprimee/);
  assert.match(git, /pull_request_fermee/);
  assert.match(git, /AbortSignal\.timeout/);
});

test("les workflows de production ne partent que du dépôt maître, sous propriétaire", () => {
  // GET : etat des runs, accessible en lecture Developpement.
  assert.match(baseDeDonnees, /requirePlatformPermission\(request, "development\.view"\)/);
  // POST : lancement reserve a production.deploy + code personnel.
  assert.match(baseDeDonnees, /requirePlatformPermission\(request, "production\.deploy"\)/);
  assert.match(baseDeDonnees, /exigerReauthentification\(request, authorization\.email\)/);
  // La route relaie vers le stub mgs : aucun workflow n'est lance depuis la
  // console, aucun journal de base n'est ecrit, le 503 de mgs est rendu tel quel.
  assert.match(baseDeDonnees, /proxyAdmin\(request, \{ chemin: CHEMIN/);
  assert.match(baseDeDonnees, /\/v1\/admin\/development\/base-de-donnees/);
  assert.doesNotMatch(baseDeDonnees, /journaliserAction|getAdminClient|dispatches/);
  // Jamais de mot de passe de base relaye depuis le serveur.
  assert.doesNotMatch(baseDeDonnees, /SUPABASE_DB_PASSWORD|x-oauth-scopes|portee_workflow/);
});

test("le workflow de sauvegarde est en lecture seule et à confirmation explicite", () => {
  assert.match(sauvegarde, /workflow_dispatch/);
  assert.match(sauvegarde, /confirmer:/);
  // La planification nocturne (cron 03:17 UTC) s'exécute sans confirmation ;
  // la création manuelle exige ta validation explicite.
  assert.match(sauvegarde, /if: github\.event_name == 'schedule' \|\| inputs\.confirmer == true/);
  assert.match(sauvegarde, /schedule:/);
  assert.match(sauvegarde, /17 3 \* \* \*/);
  assert.match(sauvegarde, /pg_dump --format=custom/);
  assert.match(sauvegarde, /actions\/upload-artifact@/);
  assert.match(sauvegarde, /retention-days: 30/);
  // Aucun write bascule de schema ou d’acces Supabase.
  assert.doesNotMatch(sauvegarde, /supabase db push|db push --linked/);
  assert.match(baseDeDonneesWorkflow, /workflow_dispatch/);
  assert.match(baseDeDonneesWorkflow, /appliquer_migrations_production == true/);
});

test("rétablir la production exige le propriétaire, vérifie le projet et journalise", () => {
  assert.match(promote, /requirePlatformPermission\(request, "production\.deploy"\)/);
  assert.match(promote, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(promote, /deploiement\.projectId !== site\.vercelProjectId/);
  assert.match(promote, /target !== "production"/);
  assert.match(promote, /readyState !== "READY"/);
  assert.match(promote, /production_retablie_sur_deploiement/);
  // Le deploymentId doit etre un identifiant Vercel bien forme.
  assert.match(promote, /\^dpl_\[A-Za-z0-9\]/);
  // L'operation ne declenche jamais de rebuild : elle repinte uniquement les alias.
  assert.match(vercelOps, /promote\/\{deploiement\}/);
});

test("annuler un déploiement en cours ne vise jamais un déploiement d’un autre projet", () => {
  assert.match(annulation, /requirePlatformPermission\(request, "vercel\.deploy"\)/);
  assert.match(annulation, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(annulation, /deploiement\.projectId !== site\.vercelProjectId/);
  assert.match(annulation, /deploiement_annule/);
  assert.match(annulation, /\^dpl_\[A-Za-z0-9\]/);
  assert.match(vercelOps, /deployments\/\{varId\}\/cancel/);
  assert.match(vercelOps, /method: "PATCH"/);
});
