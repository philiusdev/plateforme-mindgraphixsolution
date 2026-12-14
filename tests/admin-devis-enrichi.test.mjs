import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  analyserLignes,
  construireCorpsCreationDevis,
  lirePrestationsDevis,
  montantLigneCents,
  nouvelleLigneSaisie,
} from "../lib/agency-devis-form.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const demandeId = "123e4567-e89b-12d3-a456-426614174000";

// Formule d'apercu prouvee ci-dessous, la meme que le serveur :
// brut = arrondi(quantite x prix unitaire en centimes)
// net ligne = arrondi(brut x (1 - remise ligne / 100))
// sous-total = somme des nets
// assiette TVA ligne = arrondi(net x (1 - remise globale / 100))  [remise globale proratisée par ligne]
// remise globale affichee = sous-total - somme des assiettes
// TVA ligne = arrondi(assiette x taux TVA / 100) ; TVA totale = somme des TVA par ligne
// TTC = somme des assiettes + TVA totale

test("apercu devis : sans remise ni TVA, les totaux actuels sont inchanges", () => {
  const analyse = analyserLignes([
    { label: "Création du site", quantite: "1", prixUnitaire: "250000" },
    { label: "Semaines de formation", quantite: "1,5", prixUnitaire: "20000" },
  ]);
  assert.equal(analyse.erreur, null);
  assert.equal(analyse.total_cents, 28_000_000);
  assert.equal(analyse.sous_total_cents, 28_000_000);
  assert.equal(analyse.remise_globale_cents, 0);
  assert.equal(analyse.total_tva_cents, 0);
  assert.equal(analyse.total_ttc_cents, 28_000_000);
  // Aucun champ enrichi ne part quand l'agent n'a rien saisi : backend ancien inchange.
  assert.deepEqual(analyse.lignes[0], {
    label: "Création du site",
    quantity: 1,
    unit_price_cents: 25_000_000,
    sort_order: 0,
  });
  assert.equal("remise_pct" in analyse.lignes[0], false);
  assert.equal("taux_tva_pct" in analyse.lignes[0], false);
  assert.equal(montantLigneCents(nouvelleLigneSaisie()), null);
});

test("apercu devis : cas combine remise ligne, remise globale proratisée et TVA par ligne", () => {
  // Ligne 1 : brut 10 000 000, remise 10 % -> net 9 000 000 ; assiette apres remise globale 10 % = 8 100 000 ; TVA 18 % = 1 458 000.
  // Ligne 2 : brut 3 000 000, sans remise -> net 3 000 000 ; assiette = 2 700 000 ; TVA 0 % = 0.
  // Sous-total 12 000 000 ; remise globale 1 200 000 ; TVA 1 458 000 ; TTC 12 258 000.
  const analyse = analyserLignes(
    [
      { label: "Site vitrine", quantite: "1", prixUnitaire: "100000", remisePct: "10", tauxTvaPct: "18" },
      { label: "Formation", quantite: "1,5", prixUnitaire: "20000", tauxTvaPct: "0" },
    ],
    "10",
  );
  assert.equal(analyse.erreur, null);
  assert.equal(analyse.detail_lignes[0].montant_brut_cents, 10_000_000);
  assert.equal(analyse.detail_lignes[0].montant_net_cents, 9_000_000);
  assert.equal(analyse.detail_lignes[0].base_tva_cents, 8_100_000);
  assert.equal(analyse.detail_lignes[0].tva_cents, 1_458_000);
  assert.equal(analyse.detail_lignes[1].montant_brut_cents, 3_000_000);
  assert.equal(analyse.detail_lignes[1].montant_net_cents, 3_000_000);
  assert.equal(analyse.detail_lignes[1].base_tva_cents, 2_700_000);
  assert.equal(analyse.detail_lignes[1].tva_cents, 0);
  assert.equal(analyse.sous_total_cents, 12_000_000);
  assert.equal(analyse.remise_globale_cents, 1_200_000);
  assert.equal(analyse.total_tva_cents, 1_458_000);
  assert.equal(analyse.total_ttc_cents, 12_258_000);
  assert.equal(analyse.total_cents, 12_258_000);
  assert.equal(analyse.lignes[0].remise_pct, 10);
  assert.equal(analyse.lignes[0].taux_tva_pct, 18);
  assert.equal("remise_pct" in analyse.lignes[1], false);
  assert.equal(analyse.lignes[1].taux_tva_pct, 0);
  // Le montant affiche par ligne est le net apres remise de ligne.
  assert.equal(
    montantLigneCents({ label: "x", quantite: "1", prixUnitaire: "100000", remisePct: "10" }),
    9_000_000,
  );
});

test("apercu devis : arrondis a l'entier sur les pourcentages decimaux", () => {
  // Brut 99 900 ; remise 12,5 % -> net arrondi(87 412,5) = 87 413.
  // Remise globale 10 % proratisée -> assiette arrondi(78 671,7) = 78 672 ; remise globale affichee 8 741.
  // TVA 18 % -> arrondi(14 160,96) = 14 161 ; TTC = 78 672 + 14 161 = 92 833.
  const analyse = analyserLignes(
    [{ label: "Prestation", quantite: "3", prixUnitaire: "333", remisePct: "12,5", tauxTvaPct: "18" }],
    "10",
  );
  assert.equal(analyse.erreur, null);
  assert.equal(analyse.detail_lignes[0].montant_brut_cents, 99_900);
  assert.equal(analyse.detail_lignes[0].montant_net_cents, 87_413);
  assert.equal(analyse.detail_lignes[0].base_tva_cents, 78_672);
  assert.equal(analyse.detail_lignes[0].tva_cents, 14_161);
  assert.equal(analyse.sous_total_cents, 87_413);
  assert.equal(analyse.remise_globale_cents, 8_741);
  assert.equal(analyse.total_tva_cents, 14_161);
  assert.equal(analyse.total_ttc_cents, 92_833);
});

test("apercu devis : les taux hors bornes sont refuses avant l'envoi", () => {
  const base = { label: "x", quantite: "1", prixUnitaire: "100" };
  assert.match(analyserLignes([{ ...base, remisePct: "101" }]).erreur, /remise/);
  assert.match(analyserLignes([{ ...base, remisePct: "-1" }]).erreur, /remise/);
  assert.match(analyserLignes([{ ...base, tauxTvaPct: "-2" }]).erreur, /TVA/);
  assert.match(analyserLignes([{ ...base, tauxTvaPct: "101" }]).erreur, /TVA/);
  assert.match(analyserLignes([base], "101").erreur, /remise globale/);
  assert.match(analyserLignes([{ ...base, remisePct: "100" }]).erreur, /strictement positif/);
  assert.match(analyserLignes([base], "100").erreur, /strictement positif/);
});

test("creation de devis enrichi : les champs payload exacts partent, les absents sont omis", () => {
  const construit = construireCorpsCreationDevis({
    requestId: demandeId,
    saisies: [{ label: "Site vitrine", quantite: "1", prixUnitaire: "100000", remisePct: "10", tauxTvaPct: "18" }],
    joursValidite: 14,
    notes: "",
    remiseGlobalePct: "10",
    conditionsPaiement: " Paiement à 30 jours. ",
    delaiLivraisonJours: "10",
    acomptePct: "30",
  });
  assert.equal(construit.erreur, null);
  assert.equal(construit.corps.remise_globale_pct, 10);
  assert.equal(construit.corps.conditions_paiement, "Paiement à 30 jours.");
  assert.equal(construit.corps.delai_livraison_jours, 10);
  assert.equal(construit.corps.acompte_pct, 30);
  assert.equal(construit.corps.lignes[0].remise_pct, 10);
  assert.equal(construit.corps.lignes[0].taux_tva_pct, 18);

  const simple = construireCorpsCreationDevis({
    requestId: demandeId,
    saisies: [{ label: "Site vitrine", quantite: "1", prixUnitaire: "100000" }],
    joursValidite: 14,
    notes: "",
    remiseGlobalePct: "",
    conditionsPaiement: "  ",
    delaiLivraisonJours: "",
    acomptePct: "",
  });
  assert.equal(simple.erreur, null);
  for (const cle of ["remise_globale_pct", "conditions_paiement", "delai_livraison_jours", "acompte_pct"]) {
    assert.equal(cle in simple.corps, false, `cle ${cle} omise quand elle n'est pas saisie`);
  }

  const base = { requestId: demandeId, saisies: [{ label: "x", quantite: "1", prixUnitaire: "100" }], joursValidite: 14, notes: "" };
  assert.match(construireCorpsCreationDevis({ ...base, acomptePct: "101" }).erreur, /acompte/);
  assert.match(construireCorpsCreationDevis({ ...base, delaiLivraisonJours: "1,5" }).erreur, /délai de livraison/);
  assert.match(construireCorpsCreationDevis({ ...base, delaiLivraisonJours: "-1" }).erreur, /délai de livraison/);
  assert.match(construireCorpsCreationDevis({ ...base, delaiLivraisonJours: "0" }).erreur, /délai de livraison/);
  assert.match(construireCorpsCreationDevis({ ...base, conditionsPaiement: "x".repeat(2001) }).erreur, /conditions de paiement/);
});

test("prestations du selecteur : lecture defensive des formes de reponse, lignes illisibles ignorees", () => {
  const depuisCatalogue = lirePrestationsDevis({
    catalogue: {
      services: [
        { id: "s1", code: "site", title: "Création de site", price_cents: 25_000_000, currency: "XOF", turnaround_hours: 168 },
        { id: "", title: "Sans identifiant" },
        { title: "Sans identifiant non plus" },
        null,
      ],
    },
  });
  assert.deepEqual(depuisCatalogue, [
    { id: "s1", code: "site", title: "Création de site", price_cents: 25_000_000, currency: "XOF", turnaround_hours: 168 },
  ]);
  assert.deepEqual(lirePrestationsDevis({ services: [{ id: "s2", title: "Formation", price_cents: null }] }), [
    { id: "s2", code: "", title: "Formation", price_cents: null, currency: "XOF", turnaround_hours: null },
  ]);
  assert.deepEqual(lirePrestationsDevis(null), []);
  assert.deepEqual(lirePrestationsDevis({}), []);
  assert.deepEqual(lirePrestationsDevis("invalide"), []);
});

test("formulaire de devis : selecteur de prestation en repli propre, champs enrichis presents", () => {
  const demandes = lire("../components/admin-agency-requests.tsx");
  const helper = lire("../lib/agency-devis-form.ts");
  // Liste chargee via le relais existant ; en cas d'echec, liste vide silencieuse.
  assert.match(demandes, /fetch\("\/api\/admin\/agency\/config"/);
  assert.match(demandes, /lirePrestationsDevis\(/);
  assert.match(demandes, /prestationsDevis\.length > 0/);
  // Selecteur seulement si la liste a repondu ; sinon la saisie libre actuelle reste seule.
  assert.match(demandes, /Prestation \(facultatif\)/);
  for (const libelle of ["Remise (%)", "TVA (%)", "Remise globale (%)", "Conditions de paiement", "Délai de livraison (jours ouvrables)", "Acompte (%)"]) {
    assert.ok(demandes.includes(libelle), `champ « ${libelle} » present`);
  }
  assert.match(demandes, /"18 %"/);
  assert.match(demandes, /"0 %"/);
  // Apercu en direct depuis le helper pur, totaux detailles affiches.
  assert.match(demandes, /analyserLignes\(saisie\.lignes, saisie\.remiseGlobalePct\)/);
  assert.match(demandes, /Sous-total/);
  assert.match(demandes, /Total TVA/);
  assert.match(demandes, /total_ttc_cents/);
  // Payload exact construit par le helper et envoye par la creation existante en deux appels.
  for (const cle of ["remise_pct", "taux_tva_pct", "remise_globale_pct", "conditions_paiement", "delai_livraison_jours", "acompte_pct"]) {
    assert.ok(helper.includes(cle), `cle payload ${cle} dans le helper`);
  }
  assert.match(demandes, /conditionsPaiement: saisie\.conditionsPaiement/);
  assert.match(demandes, /delaiLivraisonJours: saisie\.delaiLivraisonJours/);
  assert.match(demandes, /acomptePct: saisie\.acomptePct/);
  assert.match(demandes, /remiseGlobalePct: saisie\.remiseGlobalePct/);
});

test("detail de devis : totaux enrichis quand presents, duplication via le POST existant, recherche q", () => {
  const devis = lire("../components/admin-agency-devis.tsx");
  // Rendu defensif : les champs enrichis ne s'affichent que s'ils sont presents.
  assert.match(devis, /montant_brut_cents/);
  assert.match(devis, /remise_pct/);
  assert.match(devis, /taux_tva_pct/);
  assert.match(devis, /sous_total_cents/);
  assert.match(devis, /remise_globale_cents/);
  assert.match(devis, /total_tva_cents/);
  assert.match(devis, /total_ttc_cents/);
  assert.match(devis, /conditions_paiement/);
  assert.match(devis, /delai_livraison_jours/);
  assert.match(devis, /acompte_pct/);
  // Statuts existants conserves, aucun nouveau statut cree cote client.
  assert.match(devis, /expire: "Expiré"/);
  assert.match(devis, /remplace: "Remplacé"/);
  // Duplication : nouveau brouillon via le POST existant, aucun nouvel endpoint.
  assert.match(devis, /Dupliquer/);
  assert.match(devis, /fetchAvecReauthentification\("\/api\/admin\/agency\/devis", \{[^}]*method: "POST"/);
  assert.doesNotMatch(devis, /dupliquer\("|\/duplication|devis\/\$\{devisId\}\/dupliquer/);
  // Recherche deboncee de la liste, transmise en ?q=.
  assert.match(devis, /ChampRecherche/);
  assert.match(devis, /parametres\.set\("q", recherche/);
});
