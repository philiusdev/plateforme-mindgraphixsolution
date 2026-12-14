import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (relatif) => readFileSync(new URL(`../${relatif}`, import.meta.url), "utf8");

test("les saisies mobiles passent en 16 px dans le palier 760 existant (anti zoom iOS)", () => {
  const styles = lire("app/console.css");
  assert.match(
    styles,
    /@media \(max-width: 760px\) \{[\s\S]*?input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):not\(\[type="hidden"\]\),\s*select,\s*textarea\s*\)\s*\{[^}]*font-size: 16px;/,
  );
});

test("la barre basse fermee repartit ses groupes a parts egales, feuille ouverte exclue", () => {
  const styles = lire("components/admin-dashboard.module.css");
  assert.match(
    styles,
    /\.navigationConsole:not\(\[data-sections-ouvertes="true"\]\) \.groupeOnglets \{\s*flex: 1 1 0;\s*min-width: 0;/,
  );
  assert.match(
    styles,
    /\.navigationConsole:not\(\[data-sections-ouvertes="true"\]\) :global\(\.tabs button\) \{\s*width: 100%;/,
  );
});

test("les tableaux de devis d'agence utilisent le rendu cartes mobiles existant", () => {
  const devis = lire("components/admin-agency-devis.tsx");
  assert.match(devis, /carteMobile=\{\{ titre: \(l\) => l\.number \}\}/);
  assert.match(devis, /carteMobile=\{\{ titre: \(l\) => l\.label \}\}/);
});

test("securite et sessions empilent leurs tableaux en cartes avec intitulés, propositions en cartes sobres", () => {
  const securite = lire("components/admin-securite.tsx");
  const securiteCss = lire("components/admin-securite.module.css");
  const sessions = lire("components/admin/vue-sessions.tsx");
  const sessionsCss = lire("components/admin/vue-sessions.module.css");
  const propositions = lire("components/admin/panneau-propositions.tsx");
  const propositionsCss = lire("components/admin/panneau-propositions.module.css");

  for (const [marqueur, source] of [
    ['data-label="Espace / site"', securite],
    ['data-label="Variable"', securite],
    ['data-label="Adresse appelée"', securite],
    ['data-label="Utilisateur"', sessions],
    ['data-label="Adresse IP"', sessions],
  ]) {
    assert.ok(source.includes(marqueur), `intitulé manquant : ${marqueur}`);
  }
  assert.match(securiteCss, /@media \(max-width: 600px\) \{[\s\S]*?content: attr\(data-label\);/);
  assert.match(sessionsCss, /@media \(max-width: 600px\) \{[\s\S]*?content: attr\(data-label\);/);
  // Les propositions sont des cartes a tous les formats : categorie et statut
  // restent visibles dans l'en-tete de carte, sans tableau ni data-label.
  assert.match(propositions, /className=\{styles\.cartes\}/);
  assert.match(propositions, /Suggestions de tous les administrateurs/);
  assert.doesNotMatch(propositions, /<table/);
  assert.match(propositionsCss, /\.carte \{[\s\S]*?border: 1px solid var\(--carte-border\);/);
});

test("les liens seuls-sur-leur-ligne des fiches prennent la hauteur tactile en mobile", () => {
  const sites = lire("components/admin/panneau-sites.module.css");
  assert.match(sites, /\.lienSite,\s*\.champInput \{\s*min-height: var\(--cible-tactile\);/);
  const ficheClient = lire("components/admin/fiche-client.module.css");
  assert.match(ficheClient, /\.navigationClient a \{\s*min-height: var\(--cible-tactile\);/);
  assert.match(ficheClient, /\.emailLien,\s*\.site a \{\s*min-height: var\(--cible-tactile\);/);
});
