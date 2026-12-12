import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  contenuCsvAnalyticsSite,
  lignesCsvAnalyticsSite,
  nomBaseFichierCsvAnalyticsSite,
} from "../components/admin/export-analytics-site.ts";

const panneau = readFileSync(
  new URL("../components/admin/panneau-site-analytics.tsx", import.meta.url),
  "utf8",
);
const helper = readFileSync(
  new URL("../components/admin/export-analytics-site.ts", import.meta.url),
  "utf8",
);

test("le CSV reprend la serie par jour puis les lignes par point d'acces affichees", () => {
  const donnees = {
    series: [
      { date: "2026-12-01", requetes: 12, erreurs: 1 },
      { date: "2026-12-02", requetes: 0, erreurs: 0 },
    ],
    par_endpoint: [
      { endpoint: "/api/v1/site-content", requetes: 9, erreurs: 0 },
      { endpoint: "/api/v1/billing/paiement", requetes: 3, erreurs: 2 },
    ],
  };
  assert.deepEqual(lignesCsvAnalyticsSite(donnees), [
    ["Par jour", "2026-12-01", "", 12, 1],
    ["Par jour", "2026-12-02", "", 0, 0],
    ["Par point d’accès", "", "/api/v1/site-content", 9, 0],
    ["Par point d’accès", "", "/api/v1/billing/paiement", 3, 2],
  ]);
  assert.equal(
    contenuCsvAnalyticsSite(donnees),
    '\uFEFF"Section";"Date";"Point d’accès";"Requêtes";"Erreurs"\r\n' +
      '"Par jour";"2026-12-01";"";"12";"1"\r\n' +
      '"Par jour";"2026-12-02";"";"0";"0"\r\n' +
      '"Par point d’accès";"";"/api/v1/site-content";"9";"0"\r\n' +
      '"Par point d’accès";"";"/api/v1/billing/paiement";"3";"2"',
  );
});

test("l'echappement CSV couvre point-virgule, virgule, guillemets et saut de ligne", () => {
  const csv = contenuCsvAnalyticsSite({
    series: [],
    par_endpoint: [
      { endpoint: 'point; "avec", virgule', requetes: 3, erreurs: 2 },
      { endpoint: "ligne\ndeux", requetes: 1, erreurs: 0 },
    ],
  });
  assert.equal(
    csv,
    '\uFEFF"Section";"Date";"Point d’accès";"Requêtes";"Erreurs"\r\n' +
      '"Par point d’accès";"";"point; ""avec"", virgule";"3";"2"\r\n' +
      '"Par point d’accès";"";"ligne\ndeux";"1";"0"',
  );
});

test("aucune valeur absente n'est rendue « undefined »", () => {
  const csv = contenuCsvAnalyticsSite({
    series: [{ date: undefined, requetes: undefined, erreurs: null }],
    par_endpoint: [{ endpoint: undefined, requetes: undefined, erreurs: undefined }],
  });
  assert.ok(!csv.includes("undefined"));
  assert.equal(
    csv,
    '\uFEFF"Section";"Date";"Point d’accès";"Requêtes";"Erreurs"\r\n' +
      '"Par jour";"";"";"";""\r\n' +
      '"Par point d’accès";"";"";"";""',
  );
  assert.deepEqual(lignesCsvAnalyticsSite(null), []);
  assert.deepEqual(lignesCsvAnalyticsSite({}), []);
});

test("sans ligne affichee, le contenu se limite aux en-tetes stables", () => {
  assert.equal(
    contenuCsvAnalyticsSite({ series: [], par_endpoint: [] }),
    '\uFEFF"Section";"Date";"Point d’accès";"Requêtes";"Erreurs"',
  );
});

test("le nom de fichier garde le siteId court, jamais l'UUID complet", () => {
  const base = nomBaseFichierCsvAnalyticsSite("123e4567-e89b-12d3-a456-426614174000");
  assert.equal(base, "analytics-123e4567");
  assert.ok(!base.includes("e89b"));
  assert.ok(!base.includes("426614174000"));
  assert.equal(nomBaseFichierCsvAnalyticsSite(""), "analytics-site");
  assert.equal(nomBaseFichierCsvAnalyticsSite(null), "analytics-site");
  assert.equal(nomBaseFichierCsvAnalyticsSite(undefined), "analytics-site");
});

test("le helper reutilise le serialiseur CSV partage de la console", () => {
  assert.match(helper, /import \{ serialiserCsv \} from "\.\.\/\.\.\/lib\/admin-csv\.ts"/);
  assert.match(helper, /serialiserCsv\(ENTETES_CSV_ANALYTICS_SITE, lignesCsvAnalyticsSite\(donnees\)\)/);
});

test("le bouton exporte la periode affichee, desactive sans donnees chargees", () => {
  assert.match(panneau, /Exporter la période affichée en CSV/);
  assert.match(panneau, /disabled=\{!peutExporter\}/);
  assert.match(panneau, /const peutExporter =\s*\n?\s*!chargement &&\s*\n?\s*!erreur &&\s*\n?\s*donnees !== null &&/);
  assert.match(panneau, /donnees\.series\.length > 0 \|\| donnees\.par_endpoint\.length > 0/);
  assert.match(panneau, /if \(!peutExporter \|\| !donnees\) return;/);
  assert.match(
    panneau,
    /televerserCsv\(\s*\n?\s*contenuCsvAnalyticsSite\(donnees\),\s*\n?\s*nomBaseFichierCsvAnalyticsSite\(siteId\),\s*\n?\s*\)/,
  );
});

test("l'export n'ajoute aucun appel reseau au panneau", () => {
  assert.equal(panneau.match(/fetch\(/g)?.length ?? 0, 1);
  assert.match(panneau, /analytics\?jours=\$\{jours\}/);
});
