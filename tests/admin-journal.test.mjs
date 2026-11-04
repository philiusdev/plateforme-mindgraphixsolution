import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/journal/route.ts", import.meta.url),
  "utf8",
);
const journal = readFileSync(
  new URL("../components/admin-journal.tsx", import.meta.url),
  "utf8",
);

test("le journal accepte un identifiant positif et le recherche exactement", () => {
  assert.match(route, /id: z\.coerce[\s\S]*?\.int\("Identifiant invalide\."\)[\s\S]*?\.min\(1, "Identifiant invalide\."\)/);
  assert.match(route, /id: parametre\(url, "id"\)/);
  assert.match(route, /if \(filtres\.id !== undefined\) \{\s*requete = requete\.eq\("id", filtres\.id\);/);
  assert.match(journal, /label htmlFor=\{`\$\{idDetail\}-id`\}>ID exact<\/label>/);
});

test("les changements distinguent les clés absentes et ignorent l’ordre des clés JSON", () => {
  assert.match(journal, /Object\.hasOwn\(avantObjet \?\? \{\}, cle\)/);
  assert.match(journal, /Object\.hasOwn\(apresObjet \?\? \{\}, cle\)/);
  assert.match(journal, /Object\.keys\(objetA\)\.sort\(\)/);
  assert.match(journal, /Object\.keys\(objetB\)\.sort\(\)/);
  assert.match(journal, /avantPresent !== apresPresent \|\| !egalAudit\(valeurAvant, valeurApres\)/);
});

test("l’export contient les horodatages exacts et les états expurgés", () => {
  assert.match(journal, /timeZoneName: "short"/);
  assert.match(journal, /second: "2-digit"/);
  assert.match(journal, /dateUtc\(entree\.at\)/);
  assert.match(journal, /"État avant \(JSON expurgé\)"/);
  assert.match(journal, /"État après \(JSON expurgé\)"/);
  assert.match(journal, /"Détails \(JSON expurgé\)"/);
  assert.match(route, /avant: masquerValeursAudit\(entree\.avant\)/);
  assert.match(route, /apres: masquerValeursAudit\(entree\.apres\)/);
  assert.match(route, /detail: masquerValeursAudit\(entree\.detail\)/);
});

test("les événements ciblant un site résolvent et affichent son nom", () => {
  assert.match(route, /\.from\("sites"\)[\s\S]*?\.select\("id,name"\)[\s\S]*?\.in\("id", idsSites\)/);
  assert.match(route, /function nomDansAudit/);
  assert.match(route, /cible_nom: entree\.cible_id/);
  assert.match(route, /const sourcesLibelles = \[/);
  assert.match(journal, /cible_nom: typeof ligne\.cible_nom === "string"/);
  assert.match(journal, /Nom \/ référence de la cible/);
});

test("les autres cibles du journal ont un libellé et un nom ou une référence visible", () => {
  for (const cible of [
    "site_credentials",
    "billing_plans",
    "agency_quotes",
    "agency_invoices",
    "agency_site_content",
    "storage.agency-showcase",
    "agency_contracts",
  ]) {
    assert.ok(journal.includes(`"${cible}"`), `cible non proposée dans les filtres : ${cible}`);
    assert.ok(
      journal.includes(`${cible}:`) || journal.includes(`${cible}":`),
      `cible sans libellé : ${cible}`,
    );
  }
  assert.match(route, /if \(entree\.cible !== "tenant_membership"/);
  assert.match(route, /cible_nom: entree\.cible_id/);
});
