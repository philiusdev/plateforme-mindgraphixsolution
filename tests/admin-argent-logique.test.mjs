import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const billing = lire("../components/admin-billing.tsx");
const billingCss = lire("../components/admin-billing.module.css");
const formules = lire("../components/admin-billing-formules.tsx");
const formulesCss = lire("../components/admin-billing-formules.module.css");
const preuves = lire("../components/admin-preuves-paiement.tsx");
const preuvesCss = lire("../components/admin-preuves-paiement.module.css");
const tableau = lire("../components/ui/tableau.tsx");

test("L1 : la dette globale dit « hors recherche, toute la base » seulement pendant une recherche", () => {
  assert.match(billing, /rechercheFacturesActive \? ", hors recherche, toute la base" : ""/);
  assert.match(billing, /sur \$\{pageCourante\.total\.toLocaleString\("fr-FR"\)\}\$\{rechercheFactures \? ` pour « \$\{rechercheFactures\} »` : ""\}/);
});

test("L2 : le total serveur des preuves est lu s'il arrive, sinon « 50 premières affichées »", () => {
  assert.match(preuves, /const totalBrut = corps\?\.pagination\?\.total \?\? corps\?\.total \?\? corps\?\.preuves_total;/);
  assert.match(preuves, /"50 premières affichées"/);
  // Compteur « En attente » seulement sur son onglet, sur un nombre sur.
  assert.match(preuves, /statut === "en_attente" && !chargement\s*\n?\s*\? \(totalPreuves \?\? \(preuves\.length < 50/);
  assert.match(preuves, /valeur === "en_attente" && compteurEnAttente/);
  // L'export reste celui de la liste affichee.
  assert.match(preuves, /exporterListeCsv\(\s*\n?\s*"preuves-paiement",/);
});

test("L3 : le comptoir capture factures_impayees_pagination.total et annonce « 50 premières sur N »", () => {
  assert.match(preuves, /corps\?\.billing\?\.factures_impayees_pagination/);
  assert.match(preuves, /`50 premières sur \$\{totalComptoir\.toLocaleString\("fr-FR"\)\} pour cette recherche`/);
  // Sans total serveur, le libelle de page reste dit.
  assert.match(preuves, /onglet, page affichée, sans recherche/);
});

test("L4 : le titre du comptoir nomme les factures d'abonnement et renvoie les prestations au devis", () => {
  assert.match(preuves, /Enregistrer un règlement au comptoir \(factures d’abonnement\)/);
  assert.match(preuves, /Les factures de prestation se règlent depuis leur devis\./);
});

test("L7 : cartes formules — abonnement nul selon billing_interval, setup dans la devise, detail tronque nomme", () => {
  assert.match(formules, /formule\.billing_interval === "year"\s*\n?\s*\? "Sans abonnement annuel"\s*\n?\s*: "Sans abonnement mensuel"/);
  assert.match(formules, /formaterMontant\(formule\.setup_price_cents, formule\.currency\)/);
  assert.doesNotMatch(formules, /setup_price_cents \/ 100\} F CFA/);
  assert.match(formules, /formule\.abonnements_tronque && statuts \? " · détail par statut tronqué" : ""/);
});

test("L9 : Relancer est desactive hors statut open, Marquer payée inchange", () => {
  assert.match(billing, /disabled=\{!peutGerer \|\| busy \|\| relanceEnCoursId !== null \|\| f\.status !== "open"\}/);
  assert.match(billing, /f\.status !== "open"\s*\n?\s*\? "Relance réservée aux factures ouvertes \(impayées\)\."/);
  assert.match(billing, /disabled=\{busy\}\s*\n?\s*onClick=\{\(\) =>\s*\n?\s*setOperation\(\{\s*\n?\s*genre: "encaisser",/);
});

test("cartes Argent compactes : champs en ligne via data-cle, montant a droite, actions en rangee mobile, handlers inchanges dans les rendus", () => {
  // Le patron de carte expose la cle de colonne : la disposition compacte de
  // l'onglet Argent vise les champs par cle, sans toucher aux rendus.
  assert.match(tableau, /data-cle=\{colonne\.cle\}/);
  // Liste en une colonne pleine largeur, carte en flux : titre, espace,
  // montant pousse a droite, actions a droite, detail en sous-ligne.
  assert.match(billingCss, /\.ui-tableau--cartes-toujours > \.ui-card-list\) \{\s*\n\s*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(billingCss, /\[data-cle="montant"\]\) \{ order: 3; margin-left: auto;/);
  assert.match(billingCss, /\[data-cle="actions"\]\) \{ order: 4; margin-left: auto;/);
  assert.match(billingCss, /@media \(max-width: 640px\) \{[\s\S]*?\[data-cle="actions"\]\) \{\s*\n\s*order: 20;\s*\n\s*flex: 1 1 100%;/s);
  // Montants jamais tronques, « echue » detachee de la date.
  assert.match(billingCss, /\[data-cle="montant"\] strong\)[\s\S]*?white-space: nowrap;/);
  assert.match(billingCss, /\.echue \{[\s\S]*?border-radius: 999px;/);
  // Preuves : meme grammaire (titre + montant a droite, actions en sous-ligne).
  assert.match(preuvesCss, /\.colMontant \{[\s\S]*?margin-left: auto;/);
  assert.match(preuvesCss, /@media \(max-width: 640px\) \{[\s\S]*?display: contents;/s);
  // Forfaits : prix jamais coupe, actions a 44 px.
  assert.match(formulesCss, /\.prix \{[\s\S]*?white-space: nowrap;/);
  assert.match(formulesCss, /\.panneau :global\(\.text-button\) \{\s*\n\s*min-height: var\(--cible-tactile\);/);
});

test("D1 : « échue » en rouge gras dans les impayées, colonne numero hors des cartes mobiles", () => {
  assert.match(billing, /<small className=\{styles\.echue\}>échue<\/small>/);
  assert.match(billingCss, /\.echue \{\s*\n\s*color: var\(--console-danger, var\(--danger\)\);\s*\n\s*font-weight: 700;/);
  assert.match(billing, /carteMobile=\{\{ titre: \(f\) => f\.number, colonnes: \["espace", "emise", "echeance", "statut", "montant", "actions"\] \}\}/);
});
