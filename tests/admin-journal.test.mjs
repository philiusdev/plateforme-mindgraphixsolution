import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { masquerValeurAudit } from "../lib/admin-journal.ts";

const lecture = readFileSync(
  new URL("../lib/admin-journal-lecture.ts", import.meta.url),
  "utf8",
);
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
  assert.match(lecture, /id: z\.coerce[\s\S]*?\.int\("Identifiant invalide\."\)[\s\S]*?\.min\(1, "Identifiant invalide\."\)/);
  assert.match(route, /id: parametre\(url, "id"\)/);
  assert.match(route, /if \(filtres\.id !== undefined\) \{\s*requete = requete\.eq\("id", filtres\.id\);/);
  assert.match(journal, /label htmlFor=\{`\$\{idDetail\}-id`\}>ID exact<\/label>/);
});

test("la pagination est bornee : page refusee au-dela de 1 000, pages plafonnees", () => {
  // La borne est la meme cote schema et cote annonce de pages : une page
  // demandee au-dela de 1 000 est refusee (400), et `pages` ne promet jamais
  // un parcours que la route refuserait. « Non bornee » est donc impossible.
  assert.match(lecture, /export const PAGE_MAX_JOURNAL = 1_000;/);
  assert.match(lecture, /\.max\(PAGE_MAX_JOURNAL, "Page invalide : 1 000 pages au maximum\."\)/);
  assert.match(lecture, /\.max\(TAILLE_PAGE_MAX, `\$\{TAILLE_PAGE_MAX\} entrées au maximum par page\.`\)/);
  assert.match(route, /Math\.min\(PAGE_MAX_JOURNAL, Math\.max\(1, Math\.ceil\(total \/ filtres\.taille\)\)\)/);
});

test("la route refuse explicitement toute ecriture : 405 avec Allow GET", () => {
  // Lecture seule absolue : DELETE (et POST/PUT/PATCH) repondent 405,
  // avec l'en-tete Allow, jamais 404 ni 500 ni un succes deguise.
  for (const methode of ["POST", "PUT", "PATCH", "DELETE"]) {
    assert.match(route, new RegExp(`export function ${methode}\\(`), `export ${methode} manquant`);
  }
  assert.match(route, /status: 405/);
  assert.match(route, /Allow: "GET"/);
  assert.doesNotMatch(route, /export (async )?function (POST|PUT|PATCH|DELETE)[\s\S]{0,200}(journaliserAction|getAdminClient|\.insert\(|\.update\(|\.delete\()/);
});

test("la charge utile est relu avant envoi : aucun champ technique sensible ne sort", () => {
  // Double controle : masquage par cle a l'ecriture et par entree a la
  // lecture, puis assainissement de la charge JSON COMPLETE juste avant
  // `NextResponse.json` — et les chemins touches partent au journal serveur,
  // jamais au client.
  assert.match(route, /const assaini = assainirFuitesAudit\(charge\);/);
  assert.match(route, /if \(assaini\.fuites\.length > 0\)/);
  assert.match(route, /return NextResponse\.json\(assaini\.valeur\);/);
  // La verification arrive APRES la construction de la charge, jamais avant.
  assert.ok(route.indexOf("assainirFuitesAudit(charge)") > route.indexOf("const charge = {"));
});

test("la recherche libre passe par le serveur, jamais par le navigateur", () => {
  assert.match(route, /q: parametre\(url, "q"\)/);
  assert.match(route, /requete\.or\(\s*`action\.ilike\.\$\{motif\},cible\.ilike\.\$\{motif\},acteur\.ilike\.\$\{motif\}`,?\s*\)/);
  assert.match(route, /const motif = `%\$\{echapperRechercheLike\(filtres\.q\)\}%`/);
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
