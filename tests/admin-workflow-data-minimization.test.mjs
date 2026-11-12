import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les diagnostics admin ne publient pas les adresses des comptes", async () => {
  const workflow = await lire("../.github/workflows/diagnostic-admin.yml");

  assert.match(workflow, /secrets\.ADMIN_EMAIL_TO_CHECK/);
  assert.match(workflow, /email = :'cible'/);
  assert.doesNotMatch(workflow, /select\s+email\s*,/i);
  assert.doesNotMatch(workflow, /@[a-z0-9.-]+\.[a-z]{2,}/i);
});

test("les diagnostics Auth et SMTP ne consignent pas les reponses brutes", async () => {
  const workflow = await lire("../.github/workflows/base-de-donnees.yml");

  assert.doesNotMatch(workflow, /jq\s+\.\s+"\$RUNNER_TEMP\/(?:smtp|otp)\.json"/);
  assert.doesNotMatch(workflow, /jq\s+-c\s+\.\s+"\$RUNNER_TEMP\/(?:smtp|otp)\.json"/);
  assert.doesNotMatch(workflow, /smtp_(?:user|admin_email|pass)\s*[,}]/);
});

test("la CI des pull requests est en lecture seule et sans secret", async () => {
  const workflow = await lire("../.github/workflows/ci.yml");

  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /contents:\s*read/);
  assert.match(workflow, /persist-credentials:\s*false/);
  assert.doesNotMatch(workflow, /pull_request_target/);
  assert.doesNotMatch(workflow, /secrets\./);
});

test("les vérifications Deno ignorent le lock npm de l'application", async () => {
  const ci = await lire("../.github/workflows/ci.yml");
  const deploiement = await lire("../.github/workflows/deployer-email-auth.yml");

  assert.match(ci, /deno check --no-npm --frozen/);
  assert.match(ci, /deno test --no-npm --frozen/);
  assert.match(deploiement, /deno check --no-npm --frozen/);
  assert.match(deploiement, /deno test --no-npm --frozen/);
});

test("les secrets ne sont pas exposes aux actions de checkout ou d'installation", async () => {
  const workflows = await Promise.all([
    lire("../.github/workflows/base-de-donnees.yml"),
    lire("../.github/workflows/ci.yml"),
    lire("../.github/workflows/deployer-email-auth.yml"),
    lire("../.github/workflows/diagnostic-admin.yml"),
    lire("../.github/workflows/diagnostic-auth-redirects.yml"),
    lire("../.github/workflows/diagnostic-sites-health.yml"),
    lire("../.github/workflows/diagnostiquer-resend.yml"),
    lire("../.github/workflows/site-runner.yml"),
  ]);

  for (const workflow of workflows) {
    assert.doesNotMatch(workflow, /^      [A-Z0-9_]+:\s*\$\{\{\s*secrets\./m);
    assert.doesNotMatch(workflow, /^\s*-?\s*uses:\s*[^\s]+@(?![0-9a-f]{40}\b)[^\s]+/m);
  }
});
