import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

/**
 * Les contrats de securite de la vitrine : ce que la lecture publique expose,
 * ce que chaque operation admin exige, et ou le brouillon peut vivre.
 */

function extraireFonction(source, nom) {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.notEqual(debut, -1, `fonction ${nom} introuvable`);
  const suivantes = ["GET", "POST", "PATCH", "PUT", "DELETE"]
    .map((autre) => source.indexOf(`export async function ${autre}(`, debut + 1))
    .filter((position) => position !== -1);
  const fin = suivantes.length > 0 ? Math.min(...suivantes) : source.length;
  return source.slice(debut, fin);
}

test("la route publique n'expose que le contenu publie, jamais le brouillon", async () => {
  const route = await lire("../app/api/v1/site-content/route.ts");

  // La lecture vit dans mgs-vps : la console relaie, sans projeter de
  // colonne — ni `content` seul, ni a fortiori le brouillon.
  assert.match(route, /proxySite\(request, "\/api\/v1\/site-content"\)/);
  assert.doesNotMatch(route, /\.select\(/);
  const corps = route.slice(route.indexOf("export async function GET"));
  assert.doesNotMatch(corps, /draft_content/);
  assert.doesNotMatch(corps, /draft_updated/);
});

test("les migrations de la vitrine creent le brouillon et la table des versions, idempotemment", async () => {
  const migration = await lire("../supabase/migrations/202611160008_vitrine_brouillon_et_versions.sql");

  assert.match(migration, /add column if not exists draft_content/i);
  assert.match(migration, /create table if not exists public\.agency_site_content_versions/i);
  assert.match(migration, /agency_site_content_versions \(published_at desc/i);
  assert.match(migration, /revoke all on public\.agency_site_content_versions from anon, authenticated/i);
  assert.match(migration, /agency_site_content_draft_object/);
  // La sonde ne compare plus les migrations Supabase depuis la bascule mgs :
  // la table n'a plus a figurer dans sa liste de tables attendues.
  const sonde = await lire("../app/api/health/route.ts");
  assert.doesNotMatch(sonde, /DERNIERE_MIGRATION_ATTENDUE|"agency_site_content_versions"/);
  assert.match(sonde, /sonderMgs\(\)/);
});

test("la derniere migration livree reste la derniere du dossier", async () => {
  const { readdirSync } = await import("node:fs");
  const versions = readdirSync(new URL("../supabase/migrations", import.meta.url))
    .filter((nom) => nom.endsWith(".sql"))
    .map((nom) => nom.slice(0, 12))
    .sort();

  assert.equal(versions[versions.length - 1], "202611200001");
});

test("les operations d'ecriture exigent le role agency.manage ; la lecture agency.view", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");
  const historique = await lire("../app/api/admin/agency/vitrine/historique/route.ts");

  for (const methode of ["PATCH", "POST", "DELETE"]) {
    assert.match(extraireFonction(route, methode), /requirePlatformPermission\(request, "agency\.manage"\)/);
  }
  assert.match(extraireFonction(route, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(extraireFonction(historique, "GET"), /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(extraireFonction(historique, "POST"), /requirePlatformPermission\(request, "agency\.manage"\)/);
});

test("la vitrine est lue et écrite via mgs-vps, jamais dans Supabase", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");

  const lecture = extraireFonction(route, "GET");
  assert.match(lecture, /proxyAdmin\(request/);
  assert.match(lecture, /\/v1\/admin\/agency\/vitrine/);
  // `?actualiser=1` doit atteindre l'API : c'est elle qui force la source.
  assert.match(lecture, /search: new URL\(request\.url\)\.search/);

  for (const methode of ["PATCH", "POST", "DELETE"]) {
    const code = extraireFonction(route, methode);
    assert.match(code, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/vitrine" \}\)/, methode);
    assert.doesNotMatch(code, /getAdminClient|supabase-admin|journaliserAction|assainirContenuVitrine/, methode);
  }

  // Aucune écriture directe ni version locale ne subsiste dans la console.
  assert.doesNotMatch(route, /agency_site_content|draft_content|content:|NOMBRE_VERSIONS_CONSERVEES/);
});

test("la restauration exige le code personnel puis relaie à mgs-vps", async () => {
  const historique = await lire("../app/api/admin/agency/vitrine/historique/route.ts");
  const post = extraireFonction(historique, "POST");

  assert.match(post, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(post, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/vitrine\/historique" \}\)/);
  assert.doesNotMatch(post, /draft_content|fusionnerProfond|admin_audit_log|getAdminClient/);
  // La fusion et l'écriture dans le brouillon sont prouvées par
  // `mgs-vps/tests/admin-agence-vitrine.test.ts` (« restaure une version dans
  // le brouillon, jamais directement en public »).
});

test("la publication, le brouillon et la conservation des versions vivent dans mgs-vps", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");

  // La console ne peut plus assainir, journaliser, versionner ni publier :
  // elle relaie le document, et l'API applique ces règles dans sa transaction.
  assert.doesNotMatch(route, /assainirContenuVitrine|serialiserStable|agency_site_content_versions/);
  assert.doesNotMatch(route, /MESSAGE_PROPAGATION_VITRINE|contenu_vitrine_modifie/);
  assert.doesNotMatch(route, /draft_content: null|"verifiee"|"non_verifiee"/);

  // Preuves métier correspondantes : `admin-agence-vitrine.test.ts` couvre le
  // brouillon séparé, la publication assainie, les versions et l'abandon.
});

test("le panneau affiche les quatre etats et l'indication de brouillon non publie", async () => {
  const composant = await lire("../components/admin-vitrine.tsx");

  assert.match(composant, /Brouillon non publié\$\{modificationsTexte\}/);
  assert.match(composant, /Publié et vérifié/);
  assert.match(composant, /Publication non vérifiée/);
  assert.match(composant, /À jour/);
  assert.match(composant, /Publication…/);
  assert.match(composant, /Abandonner les changements/);
  assert.match(composant, /Enregistrer brouillon/);
  assert.match(composant, /Restaurer cette version/);
  assert.match(composant, /sectionsModifiees/);
  // Le message de propagation est affiche tel quel cote client.
  assert.match(composant, /n’a pas encore reflété le changement \(délai de propagation\)/);
});
