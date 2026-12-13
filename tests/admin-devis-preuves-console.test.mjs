import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  analyserLignes,
  construireCorpsCreationDevis,
  montantLigneCents,
  nouvelleLigneSaisie,
} from "../lib/agency-devis-form.ts";
import {
  construireCorpsComptoir,
  erreurSaisieComptoir,
  extraireBase64,
  montantSaisiCents,
} from "../lib/preuve-comptoir-form.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("devis en lignes : le total suit quantite x prix unitaire, virgule comprise", () => {
  const analyse = analyserLignes([
    { label: "Création du site", quantite: "1", prixUnitaire: "250000" },
    { label: "Semaines de formation", quantite: "1,5", prixUnitaire: "20000" },
  ]);
  assert.equal(analyse.erreur, null);
  assert.equal(analyse.total_cents, 25_000_000 + 3_000_000);
  assert.deepEqual(analyse.lignes[1], {
    label: "Semaines de formation",
    quantity: 1.5,
    unit_price_cents: 2_000_000,
    sort_order: 1,
  });
  assert.equal(montantLigneCents({ label: "x", quantite: "2", prixUnitaire: "100" }), 20_000);
  assert.equal(montantLigneCents(nouvelleLigneSaisie()), null);
});

test("devis en lignes : les saisies invalides sont refusees avant l'envoi", () => {
  assert.match(analyserLignes([]).erreur, /au moins une ligne/);
  assert.match(analyserLignes([{ label: " ", quantite: "1", prixUnitaire: "100" }]).erreur, /description/);
  assert.match(analyserLignes([{ label: "x", quantite: "0", prixUnitaire: "100" }]).erreur, /quantité/);
  assert.match(analyserLignes([{ label: "x", quantite: "1", prixUnitaire: "" }]).erreur, /prix unitaire/);
  // Un total nul ne part jamais : le serveur le refuse aussi (409).
  assert.match(analyserLignes([{ label: "x", quantite: "1", prixUnitaire: "0" }]).erreur, /strictement positif/);
});

test("creation de devis : le corps exact part vers la route devis existante", () => {
  const demandeId = "123e4567-e89b-12d3-a456-426614174000";
  const construit = construireCorpsCreationDevis({
    requestId: demandeId,
    saisies: [{ label: " Boutique ", quantite: "2", prixUnitaire: "75000" }],
    joursValidite: 30,
    notes: " Relance sous 10 jours. ",
  });
  assert.equal(construit.erreur, null);
  assert.deepEqual(construit.corps, {
    request_id: demandeId,
    lignes: [{ label: "Boutique", quantity: 2, unit_price_cents: 7_500_000, sort_order: 0 }],
    jours_validite: 30,
    notes: "Relance sous 10 jours.",
  });
  const sansNotes = construireCorpsCreationDevis({
    requestId: demandeId,
    saisies: [{ label: "Boutique", quantite: "1", prixUnitaire: "75000" }],
    joursValidite: 14,
    notes: "  ",
  });
  assert.equal(sansNotes.corps.notes, null);
  assert.match(
    construireCorpsCreationDevis({
      requestId: demandeId,
      saisies: [{ label: "Boutique", quantite: "1", prixUnitaire: "75000" }],
      joursValidite: 0,
      notes: "",
    }).erreur,
    /validité/,
  );
});

test("comptoir : le corps abonnement ne porte aucune cle hors contrat", () => {
  const corps = construireCorpsComptoir({
    facture: { id: "facture-1" },
    reference: " TX-2026-001 ",
    montantCents: 1_500_000,
    dataBase64: "QUJD",
    fileName: "recu.jpg",
  });
  assert.deepEqual(corps, {
    invoice_id: "facture-1",
    transaction_ref: "TX-2026-001",
    amount_declared: 1_500_000,
    data_base64: "QUJD",
    file_name: "recu.jpg",
  });
  // Le discriminateur ne part que pour une facture d'agence explicite.
  const corpsAgence = construireCorpsComptoir({
    facture: { id: "facture-2", invoiceKind: "agency_invoices" },
    reference: "TX-2",
    montantCents: 500_000,
    dataBase64: "QUJD",
    fileName: "",
  });
  assert.equal(corpsAgence.invoice_kind, "agency_invoices");
  assert.equal("file_name" in corpsAgence, false);
});

test("comptoir : lecture de fichier et gardes de saisie", () => {
  assert.equal(extraireBase64("data:image/jpeg;base64,QUJD"), "QUJD");
  assert.equal(extraireBase64("QUJD"), "QUJD");
  assert.equal(montantSaisiCents("15000"), 1_500_000);
  assert.equal(montantSaisiCents(""), null);
  assert.match(
    erreurSaisieComptoir({ factureId: "", reference: "TX-1", montantCents: 100, aFichier: true }),
    /facture/,
  );
  assert.match(
    erreurSaisieComptoir({ factureId: "f", reference: "TX-1", montantCents: 100, aFichier: false }),
    /fichier justificatif/,
  );
  assert.equal(
    erreurSaisieComptoir({ factureId: "f", reference: "TX-1", montantCents: 100, aFichier: true }),
    null,
  );
});

test("file des demandes : « Créer un devis » ouvre le formulaire en lignes, le chiffrage simple a disparu", () => {
  const demandes = lire("../components/admin-agency-requests.tsx");
  assert.match(demandes, /Créer un devis/);
  assert.doesNotMatch(demandes, /ouvrirFormulaire\(demande, "chiffrer"\)/);
  assert.doesNotMatch(demandes, /Montant du devis en/);
  // Formulaire en lignes : description, quantite, prix unitaire, ajout et retrait.
  for (const libelle of [">Description<", ">Quantité<", "Prix unitaire (", "Ajouter une ligne", "Retirer"]) {
    assert.ok(demandes.includes(libelle), `champ ou bouton « ${libelle} » present`);
  }
  assert.match(demandes, /Total du devis :/);
  // Creation via le relais existant avec step-up, puis transition chiffrer
  // avec le total calcule depuis les lignes, dans cet ordre.
  assert.match(demandes, /fetchAvecReauthentification\("\/api\/admin\/agency\/devis"/);
  const creation = demandes.indexOf('fetchAvecReauthentification("/api/admin/agency/devis"');
  const transition = demandes.indexOf('action: "chiffrer"');
  assert.ok(creation !== -1 && transition !== -1 && creation < transition, "creation puis transition, dans cet ordre");
  assert.match(demandes, /montant_cents: construit\.total_cents/);
  assert.match(demandes, /onDevisCree\?\.\(devisCree\.id\)/);
});

test("panneau agence : le devis cree depuis Messages s'ouvre dans le panneau devis existant", () => {
  // Le canal agence vit dans Messages ; son callback monte au tableau de
  // bord, qui vise « Mon agence » avec le devis a ouvrir.
  const inbox = lire("../components/admin/panneau-demandes.tsx");
  assert.match(inbox, /onDevisCree=\{onDevisAgenceCree\}/);
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /onDevisAgenceCree=\{\(devisId\) => \{[\s\S]*?setDevisAgenceAOuvrir\(devisId\);[\s\S]*?naviguerVersOnglet\("agency"\);/);
  assert.match(dashboard, /devisAOuvrirExterne=\{devisAgenceAOuvrir\}/);
  const agence = lire("../components/admin-agency.tsx");
  assert.match(agence, /devisAOuvrir=\{devisCreeId\}/);
  assert.match(agence, /setDevisCreeId\(devisAOuvrirExterne\)/);
  const devis = lire("../components/admin-agency-devis.tsx");
  assert.match(devis, /devisAOuvrir/);
  assert.match(devis, /setOuvert\(devisAOuvrir\)/);
});

test("preuves : les depots clients pour factures agence sont nommes dans la liste", () => {
  const preuves = lire("../components/admin-preuves-paiement.tsx");
  assert.match(preuves, /invoice_kind/);
  // Type prefixe au vocabulaire de la charte : facture de prestation, pas « agence ».
  assert.match(preuves, /Facture de prestation/);
  assert.match(preuves, /déposée par le client/);
  // Les textes qui promettaient l'absence de depot client ont disparu.
  assert.doesNotMatch(preuves, /Quand un client dépose un reçu \(ou que vous enregistrez un règlement en personne\)/);
  // Validation et rejet restent branches sur la route par identifiant.
  assert.equal((preuves.match(/fetchAvecReauthentification\(`\/api\/admin\/agency\/facturation\/preuves\/\$\{p\.id\}`/g) ?? []).length, 2);
});

test("comptoir : formulaire branche sur l'endpoint existant, avec step-up et garde billing.manage", () => {
  const preuves = lire("../components/admin-preuves-paiement.tsx");
  assert.match(preuves, /Enregistrer un règlement au comptoir/);
  // Le selecteur propose la page affichee ET les resultats de la recherche
  // serveur des impayees (meme lecture `factures_q` que la liste).
  assert.match(preuves, /facturesComptoir\.map/);
  assert.match(preuves, /construireParametresFactures\(\{ page: 1, taille: 50, recherche \}\)/);
  assert.match(preuves, /Rechercher une facture impayée pour le comptoir/);
  assert.match(preuves, /type="file"/);
  assert.match(preuves, /fetchAvecReauthentification\("\/api\/admin\/agency\/facturation\/preuves\/comptoir"/);
  assert.match(preuves, /construireCorpsComptoir\(/);
  assert.match(preuves, /titreComptoirLectureSeule/);
  assert.match(preuves, /Lecture seule : l’enregistrement au comptoir exige le droit de facturation\./);

  const route = lire("../app/api/admin/agency/facturation/preuves/comptoir/route.ts");
  assert.match(route, /requirePlatformPermission\(request, "billing\.manage"\)/);
  assert.match(route, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(route, /\/v1\/admin\/agency\/facturation\/preuves\/comptoir/);

  const facturation = lire("../components/admin-billing.tsx");
  assert.match(facturation, /<PanneauPreuvesPaiement peutGerer=\{peutGerer\} facturesImpayees=\{factures\} \/>/);
});

test("devis et factures : les panneaux lisent number/status par nom de champ choisi, sans rejeter les alias numero/statut", () => {
  const devis = lire("../components/admin-agency-devis.tsx");
  assert.match(devis, /setDevis\(resultat\.devis as Devis\[\]\)/);
  assert.match(devis, /l\.number/);
  assert.match(devis, /devis\.status/);
  assert.doesNotMatch(devis, /\.strict\(\)/);
  const preuves = lire("../components/admin-preuves-paiement.tsx");
  assert.match(preuves, /typeof facture\.number !== "string"/);
  assert.match(preuves, /number: facture\.number/);
  assert.doesNotMatch(preuves, /\.strict\(\)/);
});

test("depot client : la route console relaie vers l'endpoint preuve de mgs sans changer son interface", () => {
  const route = lire("../app/api/v1/billing/paiement-preuve/route.ts");
  assert.match(route, /proxySite\(request, "\/api\/v1\/billing\/preuve"\)/);
  assert.doesNotMatch(route, /PREUVE_PAIEMENT_NON_PORTEE/);
  assert.doesNotMatch(route, /status: 503/);
});
