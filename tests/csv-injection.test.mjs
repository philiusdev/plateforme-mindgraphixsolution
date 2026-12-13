import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { serialiserCsv, serialiserLigneCsv } from "../lib/admin-csv.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

// L'ancien rapport d'activite CSV (`lib/analytics/reports`) a disparu avec
// la bascule mgs : sa neutralisation passait par le meme
// `serialiserLigneCsv` teste ci-dessous, qui reste le seul neutraliseur.

test("les routes d'export n'interpolent pas les valeurs brutes dans le CSV", async () => {
  const analytics = await lire("../app/api/v1/analytics/export/route.ts");
  // L'export est construit et neutralise par `mgs-vps` ; la console relaie
  // le flux brut sans interpoler de valeur.
  assert.match(analytics, /proxySite\(request, "\/v1\/analytics\/export"\)/);
  assert.doesNotMatch(analytics, /corpsEndpointAbsent|serialiserLigneCsv|`\$\{row\.|evenements_analytics.*from|from\("evenements_analytics"\)/);

  const rapport = await lire("../app/api/v1/analytics/route.ts");
  assert.match(rapport, /proxySite\(request, "\/v1\/analytics"\)/);
  assert.doesNotMatch(rapport, /corpsEndpointAbsent|exporterRapportCSV|genererRapportActivite/);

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
