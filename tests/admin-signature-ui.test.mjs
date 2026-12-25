import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const devis = readFileSync(new URL("../components/admin-agency-devis.tsx", import.meta.url), "utf8");

test("la signature est consultable volontairement depuis le contrat signé", () => {
  assert.match(devis, /function ApercuSignatureContrat\(/);
  assert.match(devis, /if \(!contrat\.signed_at\) return null;/);
  assert.match(devis, /Afficher la signature/);
  assert.match(devis, /signatureVisible \? \(/);
  assert.match(devis, /src=\{`\/api\/admin\/agency\/contrats\/\$\{encodeURIComponent\(contrat\.id\)\}\/signature`\}/);
  assert.match(devis, /alt=\{`Signature du contrat \$\{contrat\.number\}`\}/);
  assert.match(devis, /onError=\{\(\) => setSignatureIndisponible\(true\)\}/);
  assert.match(devis, /La signature est momentanément indisponible\./);
  assert.match(devis, /<ApercuSignatureContrat key=\{contrat\.id\} contrat=\{contrat\} \/>/);
});

test("l’aperçu reste privé, sans préchargement, et ne modifie pas les droits de suivi", () => {
  const debut = devis.indexOf("function ApercuSignatureContrat(");
  const fin = devis.indexOf("export function AdminAgencyDevis(", debut);
  const apercu = devis.slice(debut, fin);
  const affichage = apercu.indexOf("signatureVisible ? (");
  const image = apercu.indexOf("<img");
  assert.ok(affichage >= 0 && image > affichage, "l’image n’est rendue qu’après activation");
  assert.equal((devis.match(/lectureSeule=\{!peutGererSuivi\}/g) ?? []).length, 3);
  assert.match(devis, /<SelecteurSuivi id=\{contrat\.id\} libelle=\{`le contrat \$\{contrat\.number\}`\} lectureSeule=\{!peutGererSuivi\} \/>/);
  assert.doesNotMatch(apercu, /peutGerer|journaliserAction|console\.(error|warn|log)/);
});
