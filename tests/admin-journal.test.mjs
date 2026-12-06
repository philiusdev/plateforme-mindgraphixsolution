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

test("le journal relaie l'identifiant exact et la recherche au service", () => {
  // Le filtrage et la validation positive de l'identifiant vivent dans
  // `mgs-vps` (`schemaFiltresJournal`) : la console ne lit plus la table.
  assert.match(route, /chemin: "\/v1\/admin\/journal"/);
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.match(route, /requirePlatformPermission\(request, "audit\.view"\)/);
  assert.doesNotMatch(route, /getAdminClient|@supabase|\.from\("/);
  assert.match(journal, /label htmlFor=\{`\$\{idDetail\}-id`\}>ID exact<\/label>/);
});

test("la pagination est relayée sans être réécrite par la console", () => {
  // Les bornes (page 1..1000, 100 entrées au maximum) sont appliquées par
  // `mgs-vps`. La console transmet la query telle quelle et ne fabrique
  // jamais une page de substitution.
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /PAGE_MAX_JOURNAL|TAILLE_PAGE_MAX|Math\.min\(/);
});

test("la route refuse explicitement toute ecriture : 405 avec Allow GET", () => {
  // Lecture seule absolue : DELETE (et POST/PUT/PATCH) repondent 405,
  // avec l'en-tete Allow, jamais 404 ni 500 ni un succes deguise.
  for (const methode of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.match(route, new RegExp(`export const ${methode} = methodeInterdite`), `export ${methode} manquant`);
  }
  assert.match(route, /status: 405/);
  assert.match(route, /Allow: "GET"/);
  assert.doesNotMatch(route, /export (async )?function (POST|PUT|PATCH|DELETE)[\s\S]{0,200}(journaliserAction|getAdminClient|\.insert\(|\.update\(|\.delete\()/);
});

test("la console ne relit ni ne réécrit la charge utile du journal", () => {
  // Le masquage des états avant/après/détails est fait par `mgs-vps`, à la
  // lecture (`masquerValeursAudit`) comme à l'écriture (`domain/audit`).
  // La console se contente de relayer la réponse, sans reconstruire d'objet.
  assert.match(route, /proxyAdmin\(request, \{/);
  assert.doesNotMatch(route, /assainirFuitesAudit|masquerValeursAudit|const charge =/);
});

test("la recherche libre passe par le serveur, jamais par le navigateur", () => {
  // Le `ilike` est construit côté `mgs-vps` ; la console transmet `q` dans la
  // query et ne filtre jamais dans le navigateur.
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /\.or\(|ilike/);
  // Cote client, c'est bien le parametre `q` de l'URL qui part vers la route.
  assert.match(journal, /const propre = valeur\.trim\(\);\s*\n\s*if \(propre\) parametres\.set\(cle, propre\);/);
  assert.match(journal, /q: ""/);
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
  // La réponse arrive déjà expurgée de `mgs-vps`.
  assert.doesNotMatch(route, /masquerValeursAudit\(entree/);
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
  // donc avant l'ecriture en base — jamais apres. Ce chemin reste utilise
  // par les routes qui n'ont pas encore ete portees.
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

test("les événements ciblant un site affichent le nom résolu par le service", () => {
  // La résolution `cible_id` -> nom de site est faite par `mgs-vps`, qui
  // renvoie déjà `cible_nom`. L'écran ne joint plus la table `sites`.
  assert.doesNotMatch(route, /\.from\("sites"\)|nomDansAudit|sourcesLibelles/);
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
  assert.doesNotMatch(route, /tenant_membership|cible_nom: entree\.cible_id/);
});
