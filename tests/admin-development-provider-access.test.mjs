import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeGitHub = readFileSync(
  new URL("../app/api/admin/development/providers/github/repository/route.ts", import.meta.url),
  "utf8",
);
const routeInventaire = readFileSync(
  new URL("../app/api/admin/development/providers/route.ts", import.meta.url),
  "utf8",
);
const inventaire = readFileSync(
  new URL("../components/admin/inventaire-fournisseurs.tsx", import.meta.url),
  "utf8",
);
const panneauDeveloppement = readFileSync(
  new URL("../components/admin/panneau-developpement.tsx", import.meta.url),
  "utf8",
);
const editeur = readFileSync(new URL("../components/admin/editeur-code.tsx", import.meta.url), "utf8");
const ficheSite = readFileSync(new URL("../components/admin/fiche-site.tsx", import.meta.url), "utf8");
const provisionnement = readFileSync(new URL("../components/admin/provisionner-site.tsx", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");

test("les détails GitHub sont servis côté serveur avec permission, validation, bornes et hôte fixe", () => {
  assert.match(routeGitHub, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeGitHub, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(routeGitHub, /repository: z\.string\(\)\.trim\(\)\.min\(3\)\.max\(201\)/);
  assert.match(routeGitHub, /https:\/\/api\.github\.com/);
  assert.match(routeGitHub, /AbortSignal\.timeout/);
  assert.match(routeGitHub, /LIMITE_REPONSE/);
  assert.match(routeGitHub, /pull_requests:/);
  assert.match(routeGitHub, /issues:/);
  assert.match(routeGitHub, /branches:/);
  assert.match(routeGitHub, /commits:/);
});

test("GitHub se consulte depuis le Centre et ne redirige plus vers les fournisseurs", () => {
  assert.match(inventaire, /Explorer le dépôt/);
  assert.match(inventaire, /\/api\/admin\/development\/providers\/github\/repository/);
  assert.match(inventaire, /Pull requests/);
  assert.match(inventaire, /Issues/);
  assert.match(inventaire, /Branches/);
  assert.match(inventaire, /Commits/);

  for (const fichier of [inventaire, panneauDeveloppement, editeur, ficheSite, provisionnement]) {
    assert.doesNotMatch(fichier, /href=\{[^}]*github|href=\{[^}]*vercel|href=\{[^}]*supabase/i);
    assert.doesNotMatch(
      fichier,
      /href=["']https:\/\/(?:github\.com|vercel\.com|supabase\.com)/i,
    );
  }
});

test("l'inventaire GitHub ne renvoie que les dépôts associés aux sites", () => {
  assert.match(routeInventaire, /from\("sites"\)[\s\S]*?select\("github_repository"\)[\s\S]*?not\("github_repository", "is", null\)/);
  assert.match(routeInventaire, /depotsAssocies\.has\(depot\.full_name\.toLocaleLowerCase\("en"\)\)/);
  assert.match(inventaire, /Uniquement les dépôts GitHub associés aux sites enregistrés/);
});

test("un changement de filtre Archives relance la lecture même pendant le premier chargement", () => {
  assert.match(dashboard, /else if \(liste === "sites"\) \{[\s\S]{0,300}sections\.add\("sites"\)/);
});
