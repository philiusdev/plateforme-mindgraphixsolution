import assert from "node:assert/strict";
import test from "node:test";

import { lienOnglet } from "../components/admin/liens.ts";
import { TITRE_CONSOLE, titreConsole } from "../components/admin/titre.ts";

test("lien d'onglet : conserve le chemin et la requete, remplace le fragment", () => {
  assert.equal(
    lienOnglet("https://console.test/admin?filtre=actif#sites", "journal"),
    "https://console.test/admin?filtre=actif#journal",
  );
  assert.equal(
    lienOnglet("https://console.test/admin", "client_activity"),
    "https://console.test/admin#client_activity",
  );
});

test("lien d'onglet : une adresse deja fragmentee ne cumule pas les fragments", () => {
  assert.equal(
    lienOnglet("https://console.test/admin#/journal", "billing"),
    "https://console.test/admin#billing",
  );
});

test("titre : l'onglet et les alertes se lisent avant le nom de la console", () => {
  assert.equal(
    titreConsole("Sites", 2),
    `Sites · 2 notifications · ${TITRE_CONSOLE}`,
  );
  assert.equal(
    titreConsole("Journal", 1),
    `Journal · 1 notification · ${TITRE_CONSOLE}`,
  );
});

test("titre : sans alerte ou sans onglet, aucun separateur en trop", () => {
  assert.equal(titreConsole("Sites", 0), `Sites · ${TITRE_CONSOLE}`);
  assert.equal(titreConsole(null, 3), `3 notifications · ${TITRE_CONSOLE}`);
  assert.equal(titreConsole("", 0), TITRE_CONSOLE);
});
