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
  assert.match(route, /jetonCompte\(parsed\.data\.compte_id, authorization\.email, "github"\)/);
  assert.match(route, /provider_repository_write/);
  assert.match(route, /AbortSignal\.timeout/);
});

test("le depot est valide avec le compte choisi puis rattache sans ecraser une modification concurrente", () => {
  assert.match(route, /repository: repoSchema/);
  assert.match(route, /depot\.full_name\.toLowerCase\(\) !== parsed\.data\.repository\.toLowerCase\(\)/);
  assert.match(route, /confirm_switch/);
  assert.match(route, /expected_repository/);
  assert.match(route, /expected_compte_id/);
  assert.match(route, /update\(\{ github_repository: depot\.full_name, compte_github_id: parsed\.data\.compte_id \}\)/);
  assert.match(route, /update\.is\("github_repository", null\)/);
  assert.match(route, /update\.eq\("github_repository", precedente\.github_repository\)/);
  assert.match(route, /update\.is\("compte_github_id", null\)/);
  assert.match(route, /update\.eq\("compte_github_id", precedente\.compte_github_id\)/);
  assert.match(route, /if \(\s*!data \|\|/);
  assert.match(route, /journaliserAction\(admin, authorization\.email/);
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
