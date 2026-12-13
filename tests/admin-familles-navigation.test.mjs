import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  FAMILLES_NAVIGATION,
  TABS,
  famillesVisibles,
  ongletDepuisFragment,
  ongletsPrimaires,
} from "../components/admin/contrat.ts";
import { positionRaccourciOnglet } from "../components/admin/clavier.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("familles : les six entrees visibles couvrent chaque onglet une seule fois", () => {
  assert.deepEqual(
    FAMILLES_NAVIGATION.map((famille) => famille.label),
    ["Aujourd’hui", "Sites", "Clients", "Messages", "Argent", "Réglages"],
  );
  const membres = FAMILLES_NAVIGATION.flatMap((famille) => famille.membres);
  assert.equal(membres.length, TABS.length);
  assert.deepEqual(new Set(membres), new Set(TABS.map((item) => item.id)));
  for (const famille of FAMILLES_NAVIGATION) {
    assert.ok(famille.membres.includes(famille.defaut), `${famille.label} : defaut hors membres`);
  }
});

test("familles : les cibles backend restent ouvrables par fragment", () => {
  for (const id of ["support", "billing", "sites", "development", "registre", "agency"]) {
    assert.equal(ongletDepuisFragment(`#${id}`), id);
  }
});

test("familles : un role restreint ne voit que ses familles, avec un defaut ouvrable", () => {
  const visibles = [{ id: "home" }, { id: "journal" }, { id: "guide" }];
  const familles = famillesVisibles(visibles);
  assert.deepEqual(familles.map((famille) => famille.label), ["Aujourd’hui", "Réglages"]);
  // « Clés et sécurité » est le defaut de Réglages mais invisible pour ce role :
  // le repli suit les membres dans leur ordre, donc le journal.
  assert.equal(familles[1].defaut, "journal");
  assert.deepEqual(ongletsPrimaires(visibles).map((item) => item.id), ["home", "journal"]);
});

test("familles : Alt+chiffre vise les entrees visibles dans l'ordre relatif de TABS", () => {
  const primaires = ongletsPrimaires(TABS).map((item) => item.id);
  assert.deepEqual(primaires, ["home", "sites", "clients", "support", "billing", "security"]);
  const ordreTabs = TABS.map((item) => item.id);
  const positions = primaires.map((id) => ordreTabs.indexOf(id));
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
  for (const [code, attendu] of [
    ["Digit1", "home"],
    ["Digit2", "sites"],
    ["Digit3", "clients"],
    ["Digit4", "support"],
    ["Digit5", "billing"],
    ["Digit6", "security"],
  ]) {
    assert.equal(primaires[positionRaccourciOnglet(code)], attendu);
  }
  assert.equal(primaires[positionRaccourciOnglet("Digit7")], undefined);
});

test("navigation : les sous-entrees de la famille ouverte gardent le contrat onglet/panneau", () => {
  const navigation = lire("../components/admin/navigation-onglets.tsx");
  assert.match(navigation, /famillesVisibles\(visibles\)/);
  assert.match(navigation, /id=\{`onglet-\$\{id\}`\}/);
  assert.match(navigation, /aria-controls=\{`panneau-\$\{id\}`\}/);
  assert.match(navigation, /sousOngletsOnglets/);
  // Le compteur d'une entree est la somme des compteurs de ses membres :
  // meme source que les sous-entrees affichees.
  assert.match(navigation, /presents\.reduce\(\(total, compteur\) => total \+ compteur\.valeur, 0\)/);
  assert.doesNotMatch(navigation, /libelleGroupeOnglets/);

  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /ongletsPrimaires\(visibles\)/);
  assert.match(dashboard, /useRaccourcisOnglets\(entreesVisibles, naviguerVersOnglet\)/);
});

test("accueil : A traiter vient avant la synthese et les acces rapides, sans titre concurrent", () => {
  const accueil = lire("../components/admin/accueil.tsx");
  const aTraiter = accueil.indexOf('id="titre-priorites"');
  const kpi = accueil.indexOf("<GrilleKpi auto>");
  const raccourcis = accueil.indexOf('id="titre-raccourcis"');
  assert.ok(aTraiter > 0 && aTraiter < kpi && kpi < raccourcis, "ordre A traiter, synthese, acces rapides");
  assert.match(accueil, /<h2>Aujourd’hui<\/h2>/);
  assert.doesNotMatch(accueil, /surtitrePanneau|Vue d’ensemble|boutonPrimaire/);
  // La meme source que les onglets : aucune mesure nouvelle inventee pour l'accueil.
  assert.match(accueil, /mesures\?\.unreachable_sites/);
  assert.match(accueil, /mesures\?\.open_tickets/);
  assert.match(accueil, /mesures\?\.open_leads/);
  assert.match(accueil, /factures_impayees_pagination\.total/);
});

test("libelles : les entrees et sous-entrees disent le metier du proprietaire", () => {
  const parId = new Map(TABS.map((item) => [item.id, item.label]));
  assert.equal(parId.get("home"), "Aujourd’hui");
  assert.equal(parId.get("support"), "Messages et demandes");
  assert.equal(parId.get("billing"), "Argent et factures");
  assert.equal(parId.get("agency"), "Offres et prix");
  assert.equal(parId.get("development"), "Code et mise en ligne");
  assert.equal(parId.get("security"), "Clés et sécurité");
  assert.equal(parId.get("registre"), "Comptes de l’équipe");
  for (const item of TABS) {
    assert.equal(item.group, FAMILLES_NAVIGATION.find((f) => f.membres.includes(item.id)).label);
  }
});
