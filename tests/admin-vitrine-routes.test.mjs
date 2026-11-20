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

  assert.match(route, /\.select\("content,updated_at"\)/);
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
  // DERNIERE_MIGRATION_ATTENDUE doit nommer la derniere migration livree.
  const sonde = await lire("../app/api/health/route.ts");
  assert.match(sonde, /DERNIERE_MIGRATION_ATTENDUE = "202611200001"/);
  assert.match(sonde, /"agency_site_content_versions"/);
});

test("la migration est la derniere livree et migrations:verifier la reconnait", async () => {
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

test("la restauration exige le code personnel ; la publication est un geste courant", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");
  const historique = await lire("../app/api/admin/agency/vitrine/historique/route.ts");

  // Rupture assumee (objectif 2026-11 « agir sans confirmation, sauf
  // destructif ») : publier le contenu assaini et fusionne est un geste de
  // moderation courant — un clic, sans code. Seule la restauration d'une
  // version (qui ecrase le contenu publie) garde le code.
  assert.doesNotMatch(extraireFonction(route, "POST"), /exigerCodePersonnel|exigerReauthentification/);
  assert.match(extraireFonction(historique, "POST"), /exigerCodePersonnel\(request, autorisation\.email\)/);
  // L'enregistrement du brouillon et l'abandon ne declenchent pas le code :
  // aucun geste de l'editeur ne le demande plus.
  assert.doesNotMatch(extraireFonction(route, "PATCH"), /exigerCodePersonnel|exigerReauthentification/);
  assert.doesNotMatch(extraireFonction(route, "DELETE"), /exigerCodePersonnel|exigerReauthentification/);
});

test("l'enregistrement du brouillon n'ecrit jamais le contenu publie", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");
  const patch = extraireFonction(route, "PATCH");

  assert.match(patch, /draft_content: contenu/);
  assert.doesNotMatch(patch, /\.update\(\{\s*content:/);
});

test("la publication assainit, journaliise, consigne une version et se verifie publiquement", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");
  const post = extraireFonction(route, "POST");

  assert.match(post, /assainirContenuVitrine/);
  assert.match(post, /journaliserAction/);
  assert.match(post, /contenu_vitrine_modifie/);
  assert.match(post, /agency_site_content_versions/);
  assert.match(route, /NOMBRE_VERSIONS_CONSERVEES = 50/);
  assert.match(post, /\/api\/v1\/site-content/);
  assert.match(post, /cache: "no-store"/);
  assert.match(post, /MESSAGE_PROPAGATION_VITRINE/);
  assert.match(post, /serialiserStable/);
  // La publication efface le brouillon dans la meme ecriture.
  assert.match(post, /draft_content: null/);
  // La verification couvre les deux cas : prouvee ou renvoyee en delai.
  assert.match(post, /"verifiee"/);
  assert.match(post, /"non_verifiee"/);
});

test("la validation de publication renvoie des erreurs de champ lisibles", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");

  assert.match(route, /detailsErreursZod\(analyse\.error\)/);
  assert.match(route, /"Le document n’est pas valide\."/);
  assert.match(route, /schemaEnveloppeVitrine/);
});

test("la restauration copie dans le brouillon et ne publie jamais directement", async () => {
  const historique = await lire("../app/api/admin/agency/vitrine/historique/route.ts");
  const post = extraireFonction(historique, "POST");

  assert.match(post, /draft_content: brouillon/);
  assert.doesNotMatch(post, /update\(\{\s*content:/);
  assert.match(post, /fusionnerProfond/);
  assert.match(post, /ACTION_RESTAURATION_VITRINE/);
  assert.match(post, /cible: "brouillon"/);
  // Fallback explicite quand le journal est la seule source.
  assert.match(historique, /admin_audit_log/);
});

test("l'historique borne la conservation aux 50 dernieres versions", async () => {
  const route = await lire("../app/api/admin/agency/vitrine/route.ts");

  assert.match(route, /\.delete\(\)/);
  assert.match(route, /limit\(NOMBRE_VERSIONS_CONSERVEES\)/);
  assert.match(route, /\.not\("id", "in"/);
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
