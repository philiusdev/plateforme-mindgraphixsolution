import assert from "node:assert/strict";
import test from "node:test";

import {
  estPolitiqueRuntimeValide,
  politiqueRuntimeParDefaut,
  validerCommandeTerminal,
  validerPolitiqueRuntime,
} from "../lib/site-runtime-policy.ts";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const TENANT_ID = "22222222-2222-4222-8222-222222222222";

test("la politique par defaut d'un environnement de site respecte les limites d'isolation", () => {
  const politique = politiqueRuntimeParDefaut(SITE_ID, TENANT_ID);
  assert.equal(politique.allow_main_server_access, false);
  assert.equal(politique.allow_mgs_database_access, false);
  assert.equal(politique.cleanup_on_exit, true);
  assert.equal(estPolitiqueRuntimeValide(politique), true);
});

test("un runtime qui tente d'exposer le serveur MGS est refuse fermement", () => {
  const resultat = validerPolitiqueRuntime({
    site_id: SITE_ID,
    tenant_id: TENANT_ID,
    sandbox: "worker_isole",
    isolation: "strict",
    cpu_cores: 2,
    memory_mb: 768,
    max_processes: 30,
    timeout_ms: 180000,
    network: "preview_only",
    secrets_access: "none",
    allow_main_server_access: true,
    allow_mgs_database_access: false,
    allow_tenant_data_access: false,
    cleanup_on_exit: true,
    project_scoped_env: true,
    working_directory: "/workspace/site-abc",
    allowed_commands: ["git", "npm"],
  });

  assert.equal(resultat.ok, false);
  assert.ok(resultat.erreurs.some((erreur) => erreur.includes("serveur principal MGS")));
});

test("les limites CPU, memoire et reseau doivent rester strictes pour les projets clients", () => {
  const resultat = validerPolitiqueRuntime({
    site_id: SITE_ID,
    tenant_id: TENANT_ID,
    sandbox: "container",
    isolation: "strict",
    cpu_cores: 8,
    memory_mb: 8_000,
    max_processes: 500,
    timeout_ms: 1_800_000,
    network: "full",
    secrets_access: "none",
    allow_main_server_access: false,
    allow_mgs_database_access: false,
    allow_tenant_data_access: false,
    cleanup_on_exit: true,
    project_scoped_env: true,
    working_directory: "/workspace/site-demo",
    allowed_commands: ["git", "npm"],
  });

  assert.equal(resultat.ok, false);
  assert.ok(resultat.erreurs.some((erreur) => erreur.includes("CPU")));
  assert.ok(resultat.erreurs.some((erreur) => erreur.includes("reseau")));
});

test("un environnement sans secrets MGS ni partage entre tenants est autorise", () => {
  const resultat = validerPolitiqueRuntime({
    site_id: SITE_ID,
    tenant_id: TENANT_ID,
    sandbox: "container",
    isolation: "strict",
    cpu_cores: 1,
    memory_mb: 768,
    max_processes: 64,
    timeout_ms: 45000,
    network: "none",
    secrets_access: "none",
    allow_main_server_access: false,
    allow_mgs_database_access: false,
    allow_tenant_data_access: false,
    cleanup_on_exit: true,
    project_scoped_env: true,
    working_directory: "/workspace/site-rs",
    allowed_commands: ["npm", "node"],
  });

  assert.equal(resultat.ok, true);
  assert.ok(resultat.politique);
});

test("le terminal du site n'autorise que des commandes de projet et bloque les commandes shell arbitraires", () => {
  const politique = politiqueRuntimeParDefaut(SITE_ID, TENANT_ID);
  assert.equal(validerCommandeTerminal("npm test", politique).ok, true);
  assert.equal(validerCommandeTerminal("node --test", politique).ok, true);
  assert.equal(validerCommandeTerminal("git status", politique).ok, false);
  assert.equal(validerCommandeTerminal("bash -c 'id'", politique).ok, false);
  assert.equal(validerCommandeTerminal("git -C /etc status", politique).ok, false);
  assert.equal(validerCommandeTerminal("git status && rm -rf /", politique).ok, false);
});

test("une politique ne peut pas ajouter un binaire terminal arbitraire", () => {
  const politique = politiqueRuntimeParDefaut();
  const resultat = validerPolitiqueRuntime({
    ...politique,
    allowed_commands: [...politique.allowed_commands, "bash"],
  });

  assert.equal(resultat.ok, false);
  assert.equal(validerCommandeTerminal("bash -c 'id'", {
    ...politique,
    allowed_commands: ["bash"],
  }).ok, false);
});

test("les chemins de travail avec traversal sont refuses", () => {
  const resultat = validerPolitiqueRuntime({
    ...politiqueRuntimeParDefaut(SITE_ID, TENANT_ID),
    working_directory: "/workspace/site/../../etc",
  });

  assert.equal(resultat.ok, false);
});
