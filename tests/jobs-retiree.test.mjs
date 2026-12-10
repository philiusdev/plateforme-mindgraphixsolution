import test from "node:test";
import assert from "node:assert/strict";

const { STATUT_FILE_RETIREE, corpsFileRetiree } = await import(
  "../lib/jobs/file-retiree-payload.ts"
);

test("la file de jobs retiree rend un 410 explicite", () => {
  assert.equal(STATUT_FILE_RETIREE, 410);
  assert.equal(corpsFileRetiree.code, "FILE_DE_JOBS_RETIREE");
  assert.match(corpsFileRetiree.error, /arrêtée/);
  assert.equal(corpsFileRetiree.remplacement.entretien, "/api/v1/maintenance");
  assert.equal(
    corpsFileRetiree.remplacement.renouvellement,
    "/api/v1/billing/renouvellement",
  );
});

test("la reponse ne contient aucune donnee de site ni de job", () => {
  const texte = JSON.stringify(corpsFileRetiree).toLowerCase();
  for (const interdit of ["site_id", "tenant_id", "payload", "secret", "token", "bearer"]) {
    assert.equal(texte.includes(interdit), false, `champ interdit expose: ${interdit}`);
  }
});
