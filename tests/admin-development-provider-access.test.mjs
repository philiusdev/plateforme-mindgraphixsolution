import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeGitHub = readFileSync(
  new URL("../app/api/admin/development/providers/github/repository/route.ts", import.meta.url),
  "utf8",
);
const routeDeployments = readFileSync(
  new URL("../app/api/admin/development/providers/deployments/route.ts", import.meta.url),
  "utf8",
);
const routeLogsVercel = readFileSync(
  new URL("../app/api/admin/development/providers/deployments/[deploymentId]/logs/route.ts", import.meta.url),
  "utf8",
);
const routeInventaire = readFileSync(
  new URL("../app/api/admin/development/providers/route.ts", import.meta.url),
  "utf8",
);
const routeConnexions = readFileSync(
  new URL("../app/api/admin/development/providers/connections/route.ts", import.meta.url),
  "utf8",
);
const routeSuppression = readFileSync(
  new URL("../app/api/admin/sites/suppression/route.ts", import.meta.url),
  "utf8",
);
const routeSnapshot = readFileSync(
  new URL("../app/api/internal/site-runner/snapshot/route.ts", import.meta.url),
  "utf8",
);
const connexions = readFileSync(new URL("../lib/admin-provider-connections.ts", import.meta.url), "utf8");
const migrationFournisseurs = readFileSync(
  new URL("../supabase/migrations/202611070001_connexions_fournisseurs_admin.sql", import.meta.url),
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
  assert.match(routeInventaire, /from\("sites"\)[\s\S]*?select\("github_repository,github_connection_id"\)[\s\S]*?not\("github_repository", "is", null\)/);
  assert.match(routeInventaire, /connectionId !== null && lien\.connectionIds\.has\(connectionId\)/);
  assert.match(inventaire, /Uniquement les dépôts GitHub associés aux sites enregistrés/);
});

test("les comptes personnels sont chiffres et les opérations utilisent le compte lié au site", () => {
  assert.match(connexions, /createCipheriv\("aes-256-gcm"/);
  assert.match(routeConnexions, /exigerCodePersonnel/);
  assert.match(routeConnexions, /encrypted_token: encryptedToken/);
  assert.match(routeConnexions, /authorization\.role !== "owner"/);
  assert.match(routeConnexions, /mode: parsed\.data\.mode/);
  assert.match(routeConnexions, /!fournisseurs\.has\("github"\) \|\| !fournisseurs\.has\("vercel"\)/);
  assert.match(routeSuppression, /lireIdentifiantsFournisseurSite\(cible\.id, "github"\)/);
  assert.match(routeSuppression, /entree\.identifiants\.teamId/);
  assert.doesNotMatch(routeSuppression, /process\.env\.MGS_(?:GITHUB|VERCEL)_TOKEN/);
  assert.match(routeSnapshot, /lireIdentifiantsFournisseurSite\(ticket\.site_id, "github"\)/);
  assert.match(connexions, /mode === "centralized"[\s\S]{0,100}parametres\.central_admin_email/);
  assert.match(routeConnexions, /Revenez au mode individuel avant de le déconnecter/);
  assert.match(readFileSync(new URL("../components/admin/connexions-fournisseurs.tsx", import.meta.url), "utf8"), /Compte unique du propriétaire/);
  assert.match(migrationFournisseurs, /create table if not exists public\.admin_provider_settings/);
  assert.match(migrationFournisseurs, /revoke all on public\.admin_provider_settings from public, anon, authenticated/);
  assert.match(migrationFournisseurs, /values \('global', 'individual', null\)/);
});

test("les projets et journaux Vercel restent bornés aux projets liés et à leur connexion", () => {
  assert.match(routeInventaire, /\.select\("vercel_project_id,vercel_connection_id"\)[\s\S]*?\.not\("vercel_project_id", "is", null\)/);
  assert.match(routeInventaire, /projetsAssocies\.get\(projet\.id\)/);
  assert.match(routeInventaire, /comptesAutorises\?\.has\(connexion\.connectionId\)/);
  assert.match(connexions, /\.eq\("vercel_project_id", projectId\)/);
  assert.match(connexions, /if \(!data\?\.length\) return null/);
  assert.match(connexions, /connexionsLiees\[0\] !== connectionId/);
  assert.match(routeDeployments, /Projet Vercel introuvable ou non associé au Centre/);
  assert.match(routeLogsVercel, /Projet Vercel introuvable ou non associé au Centre/);
});

test("un changement de filtre Archives relance la lecture même pendant le premier chargement", () => {
  assert.match(dashboard, /else if \(liste === "sites"\) \{[\s\S]{0,300}sections\.add\("sites"\)/);
});
