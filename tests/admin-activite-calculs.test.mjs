import assert from "node:assert/strict";
import test from "node:test";

import {
  AGREGAT_LIMITE,
  AGREGAT_LIMITE_MAX,
  PERIODE_MAX_JOURS,
  PERIODE_PAR_DEFAUT_JOURS,
  PAGE_MAX,
  TAILLE_PAGE_MAX,
  bornerAgregats,
  calculerPanierMoyen,
  echapperRecherche,
  entierCompte,
  entierMontant,
  enrichirStatistiques,
  estFonctionAbsente,
  ligneAgregatDepuis,
  normaliserPeriodeJours,
  roleAutoriseAgregat,
  totaliserAgregats,
  trierAgregats,
} from "../lib/activite-clients.ts";

test("les bornes de periode et de pagination sont celles de la mission", () => {
  assert.equal(PERIODE_PAR_DEFAUT_JOURS, 30);
  assert.equal(PERIODE_MAX_JOURS, 90);
  assert.equal(PAGE_MAX, 10_000);
  assert.equal(TAILLE_PAGE_MAX, 100);
  assert.equal(AGREGAT_LIMITE_MAX, 500);
  assert.ok(AGREGAT_LIMITE >= 1 && AGREGAT_LIMITE <= AGREGAT_LIMITE_MAX);
});

test("normaliserPeriodeJours borne la periode entre 1 et 90 jours entiers", () => {
  assert.equal(normaliserPeriodeJours("7"), 7);
  assert.equal(normaliserPeriodeJours("30"), 30);
  assert.equal(normaliserPeriodeJours(90), 90);
  assert.equal(normaliserPeriodeJours("0"), null);
  assert.equal(normaliserPeriodeJours("91"), null);
  assert.equal(normaliserPeriodeJours("-5"), null);
  assert.equal(normaliserPeriodeJours("2.5"), null);
  assert.equal(normaliserPeriodeJours("abc"), null);
  assert.equal(normaliserPeriodeJours(""), null);
  assert.equal(normaliserPeriodeJours(null), null);
  assert.equal(normaliserPeriodeJours(undefined), null);
});

test("entierMontant arrondit au franc le plus proche et neutralise les valeurs illegales", () => {
  assert.equal(entierMontant(1234.4), 1234);
  assert.equal(entierMontant("1234.5"), 1235);
  assert.equal(entierMontant("1500.75"), 1501);
  assert.equal(entierMontant(0), 0);
  assert.equal(entierMontant("abc"), 0);
  assert.equal(entierMontant(NaN), 0);
  assert.equal(entierMontant(Number.POSITIVE_INFINITY), 0);
  assert.equal(entierMontant(null), 0);
  assert.equal(entierMontant(undefined), 0);
});

test("entierCompte refuse les compteurs negatifs ou illisibles", () => {
  assert.equal(entierCompte(12), 12);
  assert.equal(entierCompte("7"), 7);
  assert.equal(entierCompte(7.9), 7);
  assert.equal(entierCompte(-3), 0);
  assert.equal(entierCompte("nope"), 0);
  assert.equal(entierCompte(Number.POSITIVE_INFINITY), 0);
});

test("enrichirStatistiques : achats = commandes, montants entiers, panier moyen entier", () => {
  const brut = {
    periode_jours: 30,
    actions: 41,
    clients: 12,
    commandes: 7,
    montant: 15234.6, // numeric PostgreSQL avec decimales
    boutiques_actives: 3,
  };
  const frais = enrichirStatistiques(brut);
  assert.deepEqual(frais, {
    periode_jours: 30,
    actions: 41,
    clients: 12,
    achats: 7,
    commandes: 7,
    montant: 15235,
    panier_moyen: 2176, // 15235 / 7 = 2176.43 -> 2176
    boutiques_actives: 3,
  });
});

test("enrichirStatistiques : aucune commande, aucun achat, panier moyen nul", () => {
  const frais = enrichirStatistiques({
    periode_jours: 90,
    actions: 0,
    clients: 0,
    commandes: 0,
    montant: 0,
    boutiques_actives: 0,
  });
  assert.equal(frais.achats, 0);
  assert.equal(frais.panier_moyen, 0);
  assert.equal(frais.montant, 0);
  assert.equal(frais.periode_jours, 90);
});

test("calculerPanierMoyen arrondit au franc le plus proche", () => {
  assert.equal(calculerPanierMoyen(1000, 3), 333); // 333.33 -> 333
  assert.equal(calculerPanierMoyen(1000, 1), 1000);
  assert.equal(calculerPanierMoyen(0, 5), 0);
  assert.equal(calculerPanierMoyen(5000, 0), 0);
  assert.equal(calculerPanierMoyen(Number.NaN, 4), 0);
});

// Jeu d'essai injecte : trois espaces, montants decimaliaux volontaires, un
// espace sans commande. Les totaux sont verifies contre un calcul fait a la main.
const JEU_D_ESSAI = [
  {
    tenant_id: "11111111-1111-4111-8111-111111111111",
    slug: "faso-mode",
    name: "Faso Mode",
    actions: 40,
    achats: 5,
    montant: "12500.40",
    derniere_activite: "2026-11-15T10:00:00.000Z",
  },
  {
    tenant_id: "22222222-2222-4222-8222-222222222222",
    slug: "royal-shop",
    name: "Royal Shop",
    actions: 25,
    achats: 3,
    montant: "8999.60",
    derniere_activite: "2026-11-10T08:30:00.000Z",
  },
  {
    tenant_id: "33333333-3333-4333-8333-333333333333",
    slug: "boutique-vide",
    name: "Boutique Vide",
    actions: 2,
    achats: 0,
    montant: "0",
    derniere_activite: null,
  },
];

test("jeu d'essai injecte : le pipeline agregat concorde avec le calcul manuel", () => {
  const lignes = JEU_D_ESSAI.map((brut) => {
    const ligne = ligneAgregatDepuis(brut);
    assert.ok(ligne, `ligne illisible : ${JSON.stringify(brut)}`);
    return ligne;
  });
  // Montants arrondis une fois pour toutes, jamais de float ensuite.
  assert.deepEqual(lignes.map((ligne) => ligne.montant), [12500, 9000, 0]);

  const triees = trierAgregats(lignes);
  assert.deepEqual(triees.map((ligne) => ligne.slug), ["faso-mode", "royal-shop", "boutique-vide"]);

  const totaux = totaliserAgregats(triees);
  // Calcul manuel : 5 + 3 achats, montants 12500 + 9000.
  assert.equal(totaux.achats, 8);
  assert.equal(totaux.montant, 21500);
  assert.equal(totaux.actions, 67);
  assert.equal(calculerPanierMoyen(totaux.montant, totaux.achats), 2688); // 2687.5 -> 2688
});

test("bornerAgregats plafonne, annonce la troncature et compte l'ensemble", () => {
  const nombreuses = [];
  for (let index = 0; index < AGREGAT_LIMITE + 25; index += 1) {
    const identifiant = String(index + 100).padStart(1, "0");
    nombreuses.push({
      tenant_id: `44444444-4444-4444-8444-${identifiant.padStart(12, "0")}`,
      slug: `espace-${index}`,
      name: `Espace ${index}`,
      actions: 1,
      achats: index % 7,
      montant: index * 100,
      derniere_activite: null,
    });
  }
  const bornees = bornerAgregats(nombreuses);
  assert.equal(bornees.lignes.length, AGREGAT_LIMITE);
  assert.equal(bornees.total_espaces, AGREGAT_LIMITE + 25);
  assert.equal(bornees.tronquee, true);
  assert.equal(bornees.lignes[0].montant >= bornees.lignes.at(-1).montant, true);

  const borneesSurMesure = bornerAgregats(nombreuses, 10);
  assert.equal(borneesSurMesure.lignes.length, 10);
  assert.equal(borneesSurMesure.tronquee, true);

  const sansTroncature = bornerAgregats(JEU_D_ESSAI.map((brut) => ligneAgregatDepuis(brut)).filter(Boolean), 100);
  assert.equal(sansTroncature.tronquee, false);
  assert.equal(sansTroncature.total_espaces, 3);
});

test("ligneAgregatDepuis refuse une forme invalide plutot que d'afficher du faux", () => {
  assert.equal(ligneAgregatDepuis(null), null);
  assert.equal(ligneAgregatDepuis([]), null);
  assert.equal(ligneAgregatDepuis({ tenant_id: "pas-un-uuid", slug: "s", name: "n", actions: 1, achats: 1, montant: 1 }), null);
  assert.equal(ligneAgregatDepuis({
    tenant_id: "11111111-1111-4111-8111-111111111111",
    slug: "s",
    name: "n",
    actions: 1,
    achats: 1,
    montant: 1,
    derniere_activite: "pas une date",
  }), null);
});

test("echapperRecherche neutralise les jokers et les caracteres PostgREST", () => {
  assert.equal(echapperRecherche("100%"), "100\\%");
  assert.equal(echapperRecherche("a_b"), "a\\_b");
  assert.equal(echapperRecherche('x,(produit:`y`)'), "x  produit: y  ");
});

test("estFonctionAbsente reconnait l'absence de la migration, pas une panne", () => {
  assert.equal(estFonctionAbsente({ code: "PGRST202" }), true);
  assert.equal(estFonctionAbsente({ code: "42883" }), true);
  assert.equal(estFonctionAbsente({ message: "Could not find the function public.agreger_activite_par_espace_admin in the schema cache" }), true);
  assert.equal(estFonctionAbsente({ message: "function public.statistiques_activite_clients_admin(uuid, integer) does not exist" }), true);
  assert.equal(estFonctionAbsente({ code: "23505", message: "duplicate key" }), false);
  assert.equal(estFonctionAbsente({ message: "connection reset" }), false);
  assert.equal(estFonctionAbsente(null), false);
  assert.equal(estFonctionAbsente(undefined), false);
});

test("roleAutoriseAgregat : le rang support ou superieur et la permission clients.view", () => {
  assert.equal(roleAutoriseAgregat("read_only"), false);
  assert.equal(roleAutoriseAgregat("support"), true);
  assert.equal(roleAutoriseAgregat("developer"), true);
  assert.equal(roleAutoriseAgregat("accounting"), true);
  assert.equal(roleAutoriseAgregat("administrator"), true);
  assert.equal(roleAutoriseAgregat("owner"), true);
});
