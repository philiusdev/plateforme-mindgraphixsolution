import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { masquerValeurAudit } from "../lib/admin-journal.ts";

const route = readFileSync(
  new URL("../app/api/admin/journal/route.ts", import.meta.url),
  "utf8",
);
const sourceJournal = readFileSync(
  new URL("../lib/admin-journal.ts", import.meta.url),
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

test("le chemin d'ecriture masque avant la persistance", () => {
  // Masquage effectif sur ce qui part dans la RPC : cles sensibles a tous
  // les niveaux, paires { name, value }, et refus de persister une chaine nue.
  assert.deepEqual(
    masquerValeurAudit({ password: "clair", nested: { access_token: "clair", garde: "visible" } }),
    { password: "[valeur masquée]", nested: { access_token: "[valeur masquée]", garde: "visible" } },
  );
  assert.deepEqual(
    masquerValeurAudit({ variables: [{ name: "SUPABASE_SERVICE_ROLE_KEY", value: "clair" }] }),
    { variables: [{ name: "SUPABASE_SERVICE_ROLE_KEY", value: "[valeur masquée]" }] },
  );
  assert.equal(masquerValeurAudit("Bearer jeton-nu"), "[valeur non masquable]");
  assert.equal(masquerValeurAudit(1234), 1234);
  assert.equal(masquerValeurAudit(false), false);
  assert.equal(masquerValeurAudit(null), null);
  assert.equal(masquerValeurAudit(undefined), null);

  // Et la source l'applique bien a la construction des parametres RPC,
  // donc avant l'ecriture en base — jamais apres.
  assert.match(sourceJournal, /import \{ masquerValeursAudit \} from "\.\/admin-audit-redaction\.ts"/);
  assert.match(sourceJournal, /const \{ error \} = await supabase\.rpc\("journaliser_action", \{/);
  assert.match(sourceJournal, /p_avant: masquerValeurAudit\(entree\.avant\)/);
  assert.match(sourceJournal, /p_apres: masquerValeurAudit\(entree\.apres\)/);
  assert.match(sourceJournal, /p_detail: masquerValeurAudit\(entree\.detail\)/);
  assert.doesNotMatch(sourceJournal, /p_avant: entree\.avant \?\? null/);
  assert.doesNotMatch(sourceJournal, /p_apres: entree\.apres \?\? null/);
  assert.doesNotMatch(sourceJournal, /p_detail: entree\.detail \?\? null/);
  const rpc = sourceJournal.indexOf('supabase.rpc("journaliser_action"');
  for (const parametre of ["p_avant: masquerValeurAudit", "p_apres: masquerValeurAudit", "p_detail: masquerValeurAudit"]) {
    assert.ok(sourceJournal.indexOf(parametre) > rpc, `${parametre} doit faire partie de l'appel RPC`);
  }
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
