import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { exporterRapportCSV } from "../lib/analytics/reports.ts";
import { exporter } from "../lib/search/query.ts";
import { serialiserCsv, serialiserLigneCsv } from "../lib/admin-csv.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

const RAPPORT_MALADE = {
  periode: { debut: "2026-10-01", fin: "2026-10-31" },
  demandes: { total: 3, parStatut: { "=1+1": 2, "@SUM(1;1)": 1 } },
  devis: { envoyes: 0, acceptes: 0, refuses: 0, tauxConversion: 0 },
  paiements: { totalMontant: 0, devise: "XOF", count: 0 },
  abonnements: { actifs: 0, expires: 0 },
};

test("le rapport d'activite CSV neutralise une cle de statut forgee", () => {
  const csv = exporterRapportCSV(RAPPORT_MALADE);
  // Aucune cellule ne s'ouvre sur un caractere de formule, avec ou sans
  // guillemet : soit le contenu est litteral, soit il porte le prefixe '.
  const celluleOuvreSurFormule = /(?:^|[;\r\n])"?[=+\-@]/;
  assert.equal(celluleOuvreSurFormule.test(csv), false, csv);
  assert.ok(csv.includes("'=1+1") || csv.includes("Demandes - =1+1"));
  assert.ok(csv.includes("Demandes - @SUM(1;1)"));
});

test("l'export CSV de la recherche neutralise les cellules", () => {
  const csv = exporter(
    [
      { id: "1", title: "=HYPERLINK(\"https://evil.test\",\"cliquez\")", type: "+1-555-0100", score: 42 },
      { id: "2", title: "titre sain", type: "demande", score: 7 },
    ],
    "csv",
  );
  const lignes = csv.split("\n");
  assert.ok(lignes[1].includes("'=HYPERLINK"), "la cellule titre est neutralisee");
  assert.ok(!lignes[1].slice(1).startsWith("="), "la cellule ne commence pas par =");
  assert.ok(lignes[1].includes("'+1-555-0100"), "le type forge en + est neutralise");
  assert.ok(lignes[2].includes("titre sain"));
});

test("les routes d'export n'interpolent pas les valeurs brutes dans le CSV", async () => {
  const analytics = await lire("../app/api/v1/analytics/export/route.ts");
  assert.match(analytics, /serialiserLigneCsv/);
  assert.doesNotMatch(analytics, /`\$\{row\./);

  const rapport = await lire("../app/api/v1/analytics/route.ts");
  assert.match(rapport, /exporterRapportCSV/);

  const admin = await lire("../app/api/admin/membres/export/route.ts");
  // Le CSV des membres est construit et neutralise par `mgs-vps` ; la console
  // relaie le flux brut sans interpoler de valeur.
  assert.match(admin, /brut: true/);
  assert.doesNotMatch(admin, /serialiserLigneCsv|`\$\{/);
});

test("le neutraliseur couvre = + - @ et les blancs de tete", () => {
  for (const candidat of ["=1+1", "+SUM(A1)", "-2+3", "@SUM(1:2)", "\t=1+1", "   @SUM(A1)", "\r\n=1+1"]) {
    const [cellule] = serialiserLigneCsv([candidat]).split(";");
    const contenu = cellule.slice(1, -1);
    assert.ok(contenu.startsWith("'"), `pas neutralisee : ${JSON.stringify(candidat)}`);
  }
  assert.equal(serialiserLigneCsv(["=1+1"]), `"'=1+1"`);
  assert.equal(serialiserCsv(["A"], [["=x"]]).charCodeAt(0), 0xfeff);
});
