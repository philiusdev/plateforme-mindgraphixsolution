import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  construireParametresFactures,
  normaliserRechercheFactures,
} from "../components/admin/recherche-factures.ts";

const panneau = readFileSync(new URL("../components/admin-billing.tsx", import.meta.url), "utf8");

// Le bloc du panneau « Factures impayées » : du titre a sa fermeture.
const debutPanneau = panneau.indexOf('titre="Factures d’abonnement impayées"');
const finPanneau = panneau.indexOf("</PanneauConsole>", debutPanneau);
assert.ok(debutPanneau >= 0 && finPanneau > debutPanneau, "panneau Factures impayées introuvable");
const blocPanneau = panneau.slice(debutPanneau, finPanneau);

test("factures_q est absent sans recherche et present, coupe, avec une recherche", () => {
  const sansRecherche = construireParametresFactures({ page: 2, taille: 50, recherche: "" });
  assert.equal(sansRecherche.get("sections"), "billing");
  assert.equal(sansRecherche.get("billing_page"), "2");
  assert.equal(sansRecherche.get("billing_taille"), "50");
  assert.equal(sansRecherche.has("factures_q"), false);

  const espacesSeuls = construireParametresFactures({ page: 1, taille: 20, recherche: "   " });
  assert.equal(espacesSeuls.has("factures_q"), false);

  const avecRecherche = construireParametresFactures({ page: 1, taille: 20, recherche: "  FAC-2047  " });
  assert.equal(avecRecherche.get("factures_q"), "FAC-2047");
});

test("la recherche est bornee a 120 caracteres apres le trim", () => {
  assert.equal(normaliserRechercheFactures("".padStart(130, "a")).length, 120);
  assert.equal(normaliserRechercheFactures(`  ${"b".repeat(130)}  `), "b".repeat(120));
  assert.equal(normaliserRechercheFactures("  espace test  "), "espace test");
});

test("page et taille sont bornees comme le serveur", () => {
  const bornees = construireParametresFactures({ page: 0, taille: 999, recherche: "" });
  assert.equal(bornees.get("billing_page"), "1");
  assert.equal(bornees.get("billing_taille"), "100");

  const defauts = construireParametresFactures({ page: Number.NaN, taille: 0, recherche: "" });
  assert.equal(defauts.get("billing_page"), "1");
  assert.equal(defauts.get("billing_taille"), "20");
});

test("la barre de recherche est dans le panneau, avant le tableau", () => {
  assert.match(blocPanneau, /placeholder="Rechercher par numéro ou espace…"/);
  assert.match(blocPanneau, /<ChampRecherche[\s\S]{0,320}valeur=\{saisieFactures\}/);
  assert.match(blocPanneau, /libelle="Rechercher une facture impayée par numéro ou par espace"/);
  assert.ok(
    blocPanneau.indexOf("Rechercher par numéro ou espace…") < blocPanneau.indexOf("<TableauDonnees"),
    "la recherche doit preceder le tableau",
  );
});

test("aucun appel sans debounce : le champ ne fait que saisir, l'effet appelle", () => {
  // Le champ ne pose que la saisie : aucun demanderFactures dans onChange.
  assert.match(blocPanneau, /onChange=\{setSaisieFactures\}/);
  assert.doesNotMatch(blocPanneau, /onChange=\{[^}]*demanderFactures/);

  // L'appel de recherche vit dans le minuteur, avec retour a la premiere page.
  assert.match(
    panneau,
    /useEffect\(\(\) => \{\s+const minuteur = setTimeout\(\(\) => \{[\s\S]{0,320}void demanderFactures\(1, pageCourante\.taille, normalisee\);[\s\S]{0,120}DELAI_RECHERCHE_MS\)/,
  );
  // Une recherche deja demandee ne relance pas de lecture, meme en cours :
  // la garde porte sur la derniere demande, pas sur la derniere appliquee.
  assert.match(panneau, /if \(normalisee === derniereRechercheFactures\.current\) return;/);
  assert.match(panneau, /derniereRechercheFactures\.current = rechercheNormalisee;/);

  // L'appel reseau des factures passe par le helper, jamais par un lien en dur.
  assert.match(panneau, /construireParametresFactures\(\{ page, taille, recherche: rechercheNormalisee \}\)/);
  assert.doesNotMatch(panneau, /billing_page=\$\{page\}/);
});

test("le bouton Effacer n'apparait que quand une recherche est active", () => {
  assert.match(blocPanneau, /\{rechercheFacturesActive \? \(/);
  assert.match(blocPanneau, /onClick=\{effacerRechercheFactures\}>\s+Effacer\s*<\/Bouton>/);
  assert.match(panneau, /function effacerRechercheFactures\(\) \{\s+setSaisieFactures\(""\);\s+void demanderFactures\(1, pageCourante\.taille, ""\);/);
});

test("le total affiche est celui du filtre, pas celui de la base", () => {
  // Le resume du tableau et la pagination lisent pageCourante.total, que la
  // lecture filtree remplace par le total du resultat ; pendant une recherche,
  // le resume nomme le terme (« sur N pour « terme » »).
  assert.match(blocPanneau, /Factures impayées \$\{premiere\} à \$\{derniere\} sur \$\{pageCourante\.total\.toLocaleString\("fr-FR"\)\}\$\{rechercheFactures \? ` pour « \$\{rechercheFactures\} »` : ""\}/);
  assert.match(blocPanneau, /total=\{pageCourante\.total\}/);
  // La somme globale au-dessus reste celle de toute la dette, avec le suffixe
  // « hors recherche, toute la base » seulement pendant une recherche.
  assert.match(panneau, /Le montant ci-dessus est la somme exacte de toute la dette, y compris les factures qui ne sont pas sur cette page\./);
  assert.match(blocPanneau, /rechercheFacturesActive \? ", hors recherche, toute la base" : ""/);
});

test("l'etat vide filtre est distinct de l'absence totale de dettes", () => {
  assert.match(blocPanneau, /rechercheFactures && pageCourante\.total === 0\s*\? "Aucune facture impayée pour cette recherche\."/);
  assert.match(blocPanneau, /Aucune facture impayée ne correspond à « \$\{rechercheFactures\} »/);
  assert.match(blocPanneau, /onClick=\{effacerRechercheFactures\}>\s+Effacer la recherche\s*<\/Bouton>/);
  // L'absence totale garde son libelle d'origine.
  assert.match(blocPanneau, /"Aucune facture en attente\."/);
  assert.match(blocPanneau, /"Aucune facture ouverte ni irrécouvrable n’est enregistrée dans la base\."/);
});

test("export CSV et encaissement restent ceux de la page affichee", () => {
  assert.match(blocPanneau, /Exporter cette page en CSV \(\{factures\.length\}\)/);
  assert.match(blocPanneau, /Marquer payée/);
});
