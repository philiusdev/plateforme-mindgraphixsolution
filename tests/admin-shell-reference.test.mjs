import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("l’en-tête conserve la navigation simple de la référence sans télémétrie ajoutée", async () => {
  const dashboard = await lire("../components/admin-dashboard.tsx");

  assert.match(dashboard, /import \{ Bouton, FilAriane \} from "@\/components\/ui"/);
  assert.match(
    dashboard,
    /elements=\{\[\s*\{ libelle: "Centre de contrôle" \},\s*\{ libelle: libelleOnglet \},\s*\]\}/,
  );
  assert.match(dashboard, /AdminRecherche/);
  assert.match(dashboard, /boutonReductionNavigation/);
  assert.doesNotMatch(dashboard, /TelemetrieCockpit|statutPlateforme|etatActualisation|piedNavigation|groupeOnglet/);
});

test("l’accueil retrouve le hero simple et les accès rapides dans la colonne de gauche", async () => {
  const accueil = await lire("../components/admin/accueil.tsx");

  assert.match(accueil, /<header className=\{styles\.hero\}>/);
  assert.doesNotMatch(accueil, /Pilotage|heroMesures|derniereLecture|data-etat=\{etatPlateforme\}/);

  const colonne = accueil.indexOf('<div className={styles.colonnePrincipale}>');
  const raccourcis = accueil.indexOf('aria-labelledby="titre-raccourcis"');
  const journal = accueil.indexOf("{voirJournal ? (", raccourcis);

  assert.ok(colonne >= 0 && colonne < raccourcis && raccourcis < journal);
});
