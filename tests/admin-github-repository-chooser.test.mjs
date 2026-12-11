import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const route = lire("../app/api/admin/sites/[siteId]/github-repository/route.ts");
const editeur = lire("../components/admin/editeur-code.tsx");
const inventaire = lire("../app/api/admin/development/providers/route.ts");

test("le rattachement exige les permissions, le code personnel et un compte GitHub visible", () => {
  assert.match(route, /requirePlatformPermission\(request, "development\.edit"\)/);
  assert.match(route, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
  assert.match(route, /exigerCodePersonnel\(request, authorization\.email\)/);
  // Resolution du jeton du compte choisi et limite fournisseur : mgs-vps.
  assert.doesNotMatch(route, /jetonCompte|provider_repository_write|getAdminClient|@supabase\/|supabase-admin/);
  assert.match(route, /proxyAdmin\(request, \{[\s\S]{0,160}github-repository/);
});

test("le depot est valide avec le compte choisi puis rattache sans ecraser une modification concurrente", () => {
  // Validation du depot (`full_name`), comparaison attendue
  // (`expected_repository` / `expected_compte_id`, `confirm_switch`) et
  // rattachement sans ecrasement : mgs-vps, qui journalise l'ecriture.
  assert.match(route, /proxyAdmin/);
  assert.doesNotMatch(route, /repoSchema|confirm_switch:|journaliserAction|\.from\("sites"\)\.update|update\.is\(|update\.eq\(/);
});

test("le choix masque les comptes desactives et n'affiche aucun depot avant inventaire", () => {
  assert.match(editeur, /compte\.provider === "github"[\s\S]{0,100}!compte\.desactive/);
  assert.match(editeur, /provider", "github"/);
  assert.match(editeur, /compte_id", compteGitHubSelectionne/);
  assert.match(editeur, /inclure_non_lies", "true"/);
  assert.match(editeur, /setDepotGitHubSelectionne\(""\)/);
  assert.match(editeur, /<option value="">Choisir un dépôt…<\/option>/);
  assert.match(editeur, /Aucun compte GitHub connecté ou partagé n’est accessible/);
  assert.match(editeur, /Aucun dépôt accessible n’a été détecté pour ce compte/);
  assert.match(editeur, /Ajouter un dépôt/);
  // L'inventaire est servi par mgs-vps, qui resout le jeton du compte choisi.
  assert.match(inventaire, /proxyAdmin\(request, \{[\s\S]{0,120}"\/v1\/admin\/development\/providers"/);
});
