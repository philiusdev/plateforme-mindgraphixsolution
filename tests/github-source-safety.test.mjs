import assert from "node:assert/strict";
import test from "node:test";

import {
  brancheDeveloppementValide,
  cheminSensible,
  cheminValide,
  masquerSecrets,
  verifierVariablesPreview,
} from "../lib/github-source-safety.ts";
import { masquerSortieRunner } from "../lib/masquer-secrets.mjs";

test("path validation rejects traversal and control characters", () => {
  assert.equal(cheminValide(""), true);
  assert.equal(cheminValide("src/pages/home page.tsx"), true);
  assert.equal(cheminValide("../.env"), false);
  assert.equal(cheminValide("src/../../secrets"), false);
  assert.equal(cheminValide("src\\..\\secrets"), false);
  assert.equal(cheminValide("src/\u0000file.ts"), false);
  assert.equal(cheminValide("a".repeat(1501)), false);
  assert.equal(cheminValide("a".repeat(1500)), true);
});

test("sensitive files and credential directories are excluded", () => {
  for (const path of [
    ".env.production",
    "config/.aws/credentials",
    "cert.pem",
    "src/id_rsa",
    "config/secrets.json",
    "terraform.tfstate",
  ]) {
    assert.equal(cheminSensible(path), true, `${path} should be hidden`);
  }
  assert.equal(cheminSensible("src/components/home.tsx"), false);
});

test("development branches must be scoped to the exact site", () => {
  const siteId = "123e4567-e89b-12d3-a456-426614174000";
  assert.equal(brancheDeveloppementValide(siteId, `mgs/development/${siteId}/a1b2c3d4`), true);
  assert.equal(brancheDeveloppementValide(siteId, "main"), false);
  assert.equal(brancheDeveloppementValide(siteId, `mgs/development/other-site/a1b2c3d4`), false);
  assert.equal(brancheDeveloppementValide(siteId, `mgs/development/${siteId}/../main`), false);
});

test("les previews refusent les identifiants de la plateforme, pas ceux du site", () => {
  assert.equal(verifierVariablesPreview([
    { key: "MGS_SITE_ID", type: "plain", target: ["production", "preview", "development"] },
    { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", type: "sensitive", target: ["preview"] },
    { key: "MGS_SITE_SECRET", type: "encrypted", target: ["preview"] },
    { key: "MGS_SITE_SECRET", type: "encrypted", target: ["production"] },
  ]), "safe");
  assert.equal(verifierVariablesPreview([
    { key: "MGS_GITHUB_TOKEN", type: "encrypted", target: ["production", "preview"] },
  ]), "unsafe");
  assert.equal(verifierVariablesPreview([
    { key: "MGS_COMPTES_FOURNISSEURS_CLE", type: "encrypted", target: ["preview"] },
  ]), "unsafe");
  assert.equal(verifierVariablesPreview([
    { key: "CRON_SECRET", type: "encrypted", target: ["development"] },
  ]), "unsafe");
  assert.equal(verifierVariablesPreview([
    { key: "WAVE_API_KEY", type: "encrypted", target: ["preview"] },
  ]), "unsafe");
  for (const key of [
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_SECRET_KEY",
    "DATABASE_URL",
    "POSTGRES_PASSWORD",
    "POSTGRES_PRISMA_URL",
    "DB_PASSWORD",
    "SERVICE_ROLE_KEY",
    "ADMIN_TOKEN",
  ]) {
    assert.equal(verifierVariablesPreview([
      { key, type: "encrypted", target: ["preview"] },
    ]), "unsafe", `${key} must not reach an unreviewed preview`);
  }
  assert.equal(verifierVariablesPreview([
    { key: "SUPABASE_SERVICE_ROLE_KEY", type: "encrypted", target: ["production"] },
  ]), "safe");
  assert.equal(verifierVariablesPreview([
    { key: "MGS_GITHUB_TOKEN", type: "encrypted", target: ["production"] },
  ]), "safe");
  assert.equal(verifierVariablesPreview([{ key: "UNKNOWN", type: "encrypted" }]), "unknown");
  assert.equal(verifierVariablesPreview(null), "unknown");
});

test("high confidence credentials and secret assignments are masked", () => {
  const source = [
    'STRIPE_SECRET_KEY = "sk_test_0123456789abcdef"',
    "GITHUB_TOKEN=github_pat_abcdefghijklmnopqrstuvwxyz123456",
    "DATABASE_URL=postgres://user:private-pass@example.invalid/database # local",
    "DATABASE_URL=process.env.DATABASE_URL",
    "const ordinaryCode = true;",
    "-----BEGIN RSA PRIVATE KEY-----",
    "sensitive key body",
    "-----END RSA PRIVATE KEY-----",
  ].join("\n");

  const result = masquerSecrets(source);
  assert.equal(result.contenu.includes("sk_test_0123456789abcdef"), false);
  assert.equal(result.contenu.includes("github_pat_abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(result.contenu.includes("private-pass"), false);
  assert.match(result.contenu, /DATABASE_URL=process\.env\.DATABASE_URL/);
  assert.equal(result.contenu.includes("sensitive key body"), false);
  assert.match(result.contenu, /const ordinaryCode = true;/);
  assert.ok(result.masquages >= 3);
});

test("runner output masks bearer tokens and recognized credentials", () => {
  const output = masquerSortieRunner(
    "Authorization: Bearer abc.def_123\ngithub_pat_abcdefghijklmnopqrstuvwxyz123456",
  );
  assert.equal(output.contenu.includes("abc.def_123"), false);
  assert.equal(output.contenu.includes("github_pat_abcdefghijklmnopqrstuvwxyz123456"), false);
  assert.equal(output.masquages, 2);
});
