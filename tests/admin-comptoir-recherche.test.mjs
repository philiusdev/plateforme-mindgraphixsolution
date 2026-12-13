import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { construireParametresFactures } from "../components/admin/recherche-factures.ts";

const preuves = readFileSync(new URL("../components/admin-preuves-paiement.tsx", import.meta.url), "utf8");
const billing = readFileSync(new URL("../components/admin-billing.tsx", import.meta.url), "utf8");

test("le comptoir interroge la section billing en page 1 avec factures_q, via le helper partage", () => {
  const parametres = construireParametresFactures({ page: 1, taille: 50, recherche: "  FAC-2047  " });
  assert.equal(parametres.get("sections"), "billing");
  assert.equal(parametres.get("billing_page"), "1");
  assert.equal(parametres.get("billing_taille"), "50");
  assert.equal(parametres.get("factures_q"), "FAC-2047");
  assert.equal(construireParametresFactures({ page: 1, taille: 50, recherche: "   " }).has("factures_q"), false);
  // Meme construction dans le composant, jamais un lien en dur.
  assert.match(preuves, /construireParametresFactures\(\{ page: 1, taille: 50, recherche \}\)/);
  assert.match(preuves, /fetch\(`\/api\/admin\?\$\{parametres\.toString\(\)\}`/);
});

test("avec une recherche, le selecteur ne montre que les resultats serveur ; sans recherche, la page du panneau", () => {
  // La page courante n'est plus fusionnee aux resultats d'une recherche.
  assert.doesNotMatch(preuves, /\[\.\.\.resultatsComptoir, \.\.\.facturesImpayees\]/);
  assert.match(preuves, /const facturesComptoir = !rechercheNormaliseeComptoir \|\| filtreIgnoreComptoir\s*\n?\s*\? facturesImpayees\s*\n?\s*: resultatsComptoir;/);
  // Le panneau des impayees reste passe au comptoir pour le cas sans recherche.
  assert.match(billing, /<PanneauPreuvesPaiement peutGerer=\{peutGerer\} facturesImpayees=\{factures\} \/>/);
});

test("la recherche du comptoir est deboncee et son champ reprend le patron des impayees", () => {
  assert.match(preuves, /<ChampRecherche[\s\S]{0,320}libelle="Rechercher une facture impayée pour le comptoir"/);
  assert.match(preuves, /placeholder="Rechercher par numéro ou espace…"/);
  assert.match(preuves, /const minuteur = setTimeout\(\(\) => \{[\s\S]{0,1200}construireParametresFactures\(\{ page: 1, taille: 50, recherche \}\)[\s\S]{0,4000}300\);/);
  // Le champ ne pose que la saisie : aucun appel dans son onChange.
  assert.match(preuves, /onChange=\{setRechercheComptoir\}/);
});

test("les etats chargement, vide explicite et erreur avec Reessayer sont presents", () => {
  // Chargement : texte du patron voisin tant que la lecture est en cours.
  assert.match(preuves, /"Recherche des factures impayées…"/);
  // Vide explicite, avec effacement de la recherche.
  assert.match(preuves, /Aucune facture impayée pour cette recherche\./);
  assert.match(preuves, /onClick=\{effacerRechercheComptoir\}>\s+Effacer la recherche\s*<\/Bouton>/);
  assert.match(preuves, /function effacerRechercheComptoir\(\) \{/);
  // Erreur de lecture : message affiche et bouton de nouvelle tentative.
  assert.match(preuves, /panneRechercheComptoir/);
  assert.match(preuves, /onClick=\{\(\) => setTentativeComptoir\(\(valeur\) => valeur \+ 1\)\}>/);
  assert.match(preuves, />\s+Réessayer\s*<\/Bouton>/);
});

test("un backend sans factures_q est detecte et retombe sur la page affichee, sans promettre toute la base", () => {
  assert.match(preuves, /filtreIgnoreComptoir/);
  assert.match(preuves, /La recherche serveur n’est pas appliquée/);
  assert.doesNotMatch(preuves, /trouvée\$\{resultatsComptoir\.length > 1 \? "s" : ""\} dans toute la base/);
  // L'aide ne presente plus la page affichee comme la limite du selecteur.
  assert.doesNotMatch(preuves, /Le sélecteur propose les factures impayées affichées dans le panneau/);
  assert.match(preuves, /il ne propose que les factures impayées trouvées pour ce numéro ou cet espace/);
});

test("l'encaissement au comptoir garde son payload et sa reauthentification intacts", () => {
  assert.match(preuves, /construireCorpsComptoir\(\{\s+facture: \{ id: facture\.id, invoiceKind: facture\.invoiceKind \}/);
  assert.match(preuves, /fetchAvecReauthentification\("\/api\/admin\/agency\/facturation\/preuves\/comptoir"/);
  assert.match(preuves, /estAnnulationStepUp\(reponse\)/);
});
