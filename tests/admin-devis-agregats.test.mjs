import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { lireAgregatsDevis, tauxConversionDevis } from "../components/admin/contrat.ts";
import { formaterMontant } from "../lib/agency-shared-contract.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const accueil = lire("../components/admin/accueil.tsx");
const bandeau = lire("../components/admin/bandeau-mesures.tsx");
const consoleUi = lire("../components/admin/console-ui.tsx");
const consoleCss = lire("../components/admin/console.module.css");
const navigation = lire("../components/admin/navigation-onglets.tsx");

test("agregats devis : backend ancien, champ absent ou illisible = null par champ, jamais un zero invente", () => {
  assert.deepEqual(lireAgregatsDevis(null), {
    agency_paid_revenue_cents: null,
    agency_invoices_paid_count: null,
    agency_invoices_unpaid_overdue_count: null,
    agency_invoices_unpaid_overdue_cents: null,
    quotes_brouillon_count: null,
    quotes_envoye_count: null,
    quotes_accepte_count: null,
    quotes_refuse_count: null,
  });
  assert.deepEqual(lireAgregatsDevis(undefined), lireAgregatsDevis(null));
  assert.deepEqual(lireAgregatsDevis({}), lireAgregatsDevis(null));
  const illisibles = lireAgregatsDevis({
    agency_paid_revenue_cents: null,
    agency_invoices_paid_count: "3",
    agency_invoices_unpaid_overdue_count: Number.NaN,
    agency_invoices_unpaid_overdue_cents: Number.POSITIVE_INFINITY,
    quotes_brouillon_count: -1,
    quotes_envoye_count: undefined,
    quotes_accepte_count: null,
    quotes_refuse_count: "2",
  });
  assert.deepEqual(illisibles, lireAgregatsDevis(null));
});

test("agregats devis : champs presents tronques, zero explicite garde", () => {
  const agregats = lireAgregatsDevis({
    agency_paid_revenue_cents: 2500000.9,
    agency_invoices_paid_count: 4,
    agency_invoices_unpaid_overdue_count: 2.9,
    agency_invoices_unpaid_overdue_cents: 750000,
    quotes_brouillon_count: 0,
    quotes_envoye_count: 3,
    quotes_accepte_count: 2,
    quotes_refuse_count: 1,
  });
  assert.equal(agregats.agency_paid_revenue_cents, 2500000);
  assert.equal(agregats.agency_invoices_paid_count, 4);
  assert.equal(agregats.agency_invoices_unpaid_overdue_count, 2);
  assert.equal(agregats.agency_invoices_unpaid_overdue_cents, 750000);
  assert.equal(agregats.quotes_brouillon_count, 0);
  assert.equal(agregats.quotes_envoye_count, 3);
  assert.equal(agregats.quotes_accepte_count, 2);
  assert.equal(agregats.quotes_refuse_count, 1);
});

test("taux de conversion devis : accepte sur envoye plus accepte plus refuse, jamais avec un denominateur nul", () => {
  assert.equal(tauxConversionDevis(2, 1, 1), 0.5);
  assert.equal(tauxConversionDevis(1, 0, 0), 1);
  assert.equal(tauxConversionDevis(0, 2, 1), 0);
  assert.equal(tauxConversionDevis(0, 0, 0), null);
  assert.equal(tauxConversionDevis(null, 1, 1), null);
  assert.equal(tauxConversionDevis(1, null, 1), null);
  assert.equal(tauxConversionDevis(1, 1, null), null);
  assert.equal(tauxConversionDevis(undefined, undefined, undefined), null);
  assert.equal(tauxConversionDevis(-1, 1, 1), null);
});

test("formatage du CA prestations : les centimes ne s'affichent jamais bruts", () => {
  assert.match(formaterMontant(2500000), /25\s*000/);
  assert.match(formaterMontant(2500000), /CFA|XOF/);
  assert.doesNotMatch(formaterMontant(2500000), /^2500000$/);
  assert.match(formaterMontant(750050), /7\s*500/);
  assert.match(accueil, /formaterMontant\(revenuPrestationsCents\)/);
  assert.match(accueil, /formaterMontant\(montantPrestationEchuCents\)/);
});

test("accueil : la ligne factures de prestation echues est conditionnee a la presence et a >0, hors compteur abonnement", () => {
  assert.match(accueil, /facturesPrestationEchues !== null && facturesPrestationEchues > 0/);
  assert.match(accueil, /id: "factures-prestation-echues"/);
  assert.match(accueil, /"facture de prestation échue", "factures de prestation échues"/);
  const debut = accueil.indexOf('id: "factures-prestation-echues"');
  assert.ok(debut > 0, "ligne factures de prestation introuvable");
  const bloc = accueil.slice(debut, accueil.indexOf("Une ligne rendue pareil", debut));
  // Les factures de prestation vivent dans leur devis, dans « Mon agence » :
  // l'action y mene, jamais vers Argent ni son ancre abonnement.
  assert.match(bloc, /libelle: "Voir dans Devis et prestations"/);
  assert.match(bloc, /onClick: \(\) => onNaviguer\("agency"\)/);
  assert.doesNotMatch(bloc, /Voir dans Argent|onNaviguer\("billing"\)/);
  assert.doesNotMatch(bloc, /onClick: \(\) => \(onVoirFacturesImpayees|allerSection\("billing", "factures-impayees"\)/);
  // La ligne abonnement garde sa source et son perimetre inchanges.
  assert.match(accueil, /const facturesImpayees = facturationLue && facturation\?\.disponible\s*\n\s*\? facturation\.factures_impayees_pagination\.total/);
  assert.match(accueil, /"facture d’abonnement impayée", "factures d’abonnement impayées"/);
});

test("accueil : la zone devis lit les champs du contrat, le taux est calcule a l'affichage", () => {
  assert.match(accueil, /lireAgregatsDevis\(/);
  assert.match(accueil, /agency_paid_revenue_cents/);
  assert.match(accueil, /quotes_envoye_count/);
  assert.match(accueil, /quotes_accepte_count/);
  assert.match(accueil, /quotes_refuse_count/);
  assert.match(accueil, /"Devis envoyés"/);
  assert.match(accueil, /"Devis acceptés"/);
  assert.match(accueil, /"Devis refusés"/);
  assert.match(accueil, /tauxConversionDevis\(devisAcceptesAgregat, devisEnvoyesAgregat, devisRefusesAgregat\)/);
  assert.match(accueil, /tauxConversion === null \? "—"/);
});

test("accueil F6 : agregats illisibles presents en « — » avec note mesure indisponible, jamais masques", () => {
  // Les cartes CA et devis ne dependent plus que de la permission.
  assert.doesNotMatch(accueil, /voirFacturation && revenuPrestationsCents !== null/);
  assert.doesNotMatch(accueil, /voirAgence && devisEnvoyesAgregat !== null/);
  assert.doesNotMatch(accueil, /voirAgence && devisAcceptesAgregat !== null/);
  assert.doesNotMatch(accueil, /voirAgence && devisRefusesAgregat !== null/);
  assert.doesNotMatch(accueil, /devisEnvoyesAgregat !== null \|\| devisAcceptesAgregat !== null/);
  assert.match(accueil, /valeur=\{revenuPrestationsCents === null \? "—" : formaterMontant\(revenuPrestationsCents\)\}/);
  assert.match(accueil, /note=\{revenuPrestationsCents === null \? "mesure indisponible" : "encaissé en XOF, toutes périodes"\}/);
  assert.match(accueil, /valeur=\{nombre\(devisEnvoyesAgregat\)\}/);
  assert.match(accueil, /note=\{devisEnvoyesAgregat === null \? "mesure indisponible" : "devis de prestation"\}/);
  assert.match(accueil, /valeur=\{nombre\(devisAcceptesAgregat\)\}/);
  assert.match(accueil, /note=\{devisAcceptesAgregat === null \? "mesure indisponible" : "devis de prestation"\}/);
  assert.match(accueil, /valeur=\{nombre\(devisRefusesAgregat\)\}/);
  assert.match(accueil, /note=\{devisRefusesAgregat === null \? "mesure indisponible" : "devis de prestation"\}/);
  // Le taux garde sa formule quand il est lisible, « mesure indisponible » sinon.
  assert.match(accueil, /"mesure indisponible"\s*\n\s*: "acceptés sur envoyés, acceptés et refusés"/);
  // Ces champs entrent dans le bandeau « Certaines mesures n'ont pas pu etre comptees ».
  assert.match(bandeau, /lireAgregatsDevis\(mesures\)/);
  assert.match(bandeau, /agregats\.agency_paid_revenue_cents/);
  assert.match(bandeau, /agregats\.quotes_envoye_count, agregats\.quotes_accepte_count, agregats\.quotes_refuse_count/);
  assert.match(bandeau, /roleAutorisePermission\(role, "billing\.view"\)/);
  assert.match(bandeau, /roleAutorisePermission\(role, "agency\.view"\)/);
});

test("accueil F8 : CA en ton neutre a zero ou illisible, perimetre XOF toutes periodes", () => {
  assert.match(accueil, /ton=\{revenuPrestationsCents !== null && revenuPrestationsCents > 0 \? "vert" : "neutre"\}/);
  assert.match(accueil, /"encaissé en XOF, toutes périodes"/);
  // L'ancien ton vert code en dur a disparu de la carte CA.
  const debut = accueil.indexOf('libelle="Chiffre d’affaires des prestations payées"');
  assert.ok(debut > 0, "carte CA introuvable");
  const bloc = accueil.slice(Math.max(0, debut - 200), debut + 500);
  assert.doesNotMatch(bloc, /ton="vert"/);
});

test("accueil D4 : sur mobile, les notes de correction restent affichees", () => {
  // Valeur « — » ou note explicitement prioritaire (perimetre CA, formule).
  assert.match(consoleUi, /notePrioritaireEffective = notePrioritaire \|\| valeur === "—"/);
  assert.match(consoleUi, /"data-note-prioritaire": true/);
  const mobile = consoleCss.indexOf("@media (max-width: 620px)");
  assert.ok(mobile > 0, "bloc mobile 620px introuvable");
  const blocMobile = consoleCss.slice(mobile);
  assert.match(blocMobile, /\.kpiNote \{[^}]*display: none;/s);
  assert.match(blocMobile, /\.kpiNote\[data-note-prioritaire="true"\] \{[^}]*display: block;/s);
  // Le perimetre CA et la formule de conversion portent la priorite.
  const ca = accueil.indexOf('libelle="Chiffre d’affaires des prestations payées"');
  assert.match(accueil.slice(ca, ca + 600), /notePrioritaire/);
  const taux = accueil.indexOf('libelle="Taux de conversion des devis"');
  assert.match(accueil.slice(taux, taux + 600), /notePrioritaire/);
});

test("navigation : le badge agence est le compteur des devis envoyes, conditionne a presence et >0", () => {
  assert.match(navigation, /lireAgregatsDevis\(mesuresDuRole\)\.quotes_envoye_count/);
  const debut = navigation.indexOf("compteurs.agency = {");
  assert.ok(debut > 0, "badge agence introuvable");
  const bloc = navigation.slice(Math.max(0, debut - 300), debut + 300);
  assert.match(bloc, /devisEnvoyes !== null && devisEnvoyes > 0/);
  assert.match(bloc, /ton: "orange"/);
  assert.match(bloc, /"devis envoyé", "devis envoyés"/);
  // Le badge Argent garde son seul perimetre abonnement : aucun agregat
  // prestation ne rejoint `facturesImpayeesTotal` ni `compteurs.billing`.
  const billing = navigation.slice(navigation.indexOf("compteurs.billing = {"), navigation.indexOf("// Meme patron que ci-dessus"));
  assert.doesNotMatch(billing, /agency_invoices_unpaid_overdue|quotes_envoye/);
  assert.match(navigation, /quotes_envoye_count: roleAutorisePermission\(role, "agency\.view"\)/);
});
