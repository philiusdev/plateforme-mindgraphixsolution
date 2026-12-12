import assert from "node:assert/strict";
import test from "node:test";

import {
  CLE_VUE_SITES,
  PREFIXE_CLE_VUE,
  deserialiserEtatVueSites,
  ecrireEtatVueSites,
  lireEtatVueSites,
  serialiserEtatVueSites,
} from "../components/admin/etat-vue.ts";

const vueValide = {
  saisie: "boutique",
  etat: "injoignable",
  archive: "actifs",
  type: "boutique",
  liaison: "lie",
  tri: "name",
  sens: "asc",
  taille: 20,
};

test("vues : la cle locale est prefixee mgs:view: et reste une vue de sites", () => {
  assert.ok(CLE_VUE_SITES.startsWith(PREFIXE_CLE_VUE));
  assert.equal(PREFIXE_CLE_VUE, "mgs:view:");
});

test("vues : la serialisation porte le filtre, jamais la pagination", () => {
  const brut = JSON.parse(serialiserEtatVueSites({ ...vueValide, page: 87 }));
  assert.deepEqual(brut, vueValide);
  assert.equal("page" in brut, false);
});

test("vues : aller-retour serialize/deserialize rend la meme vue", () => {
  assert.deepEqual(deserialiserEtatVueSites(serialiserEtatVueSites(vueValide)), vueValide);
});

test("vues : une entree corrompue rend la vue par defaut, jamais un ecran casse", () => {
  assert.equal(deserialiserEtatVueSites(null), null);
  assert.equal(deserialiserEtatVueSites(undefined), null);
  assert.equal(deserialiserEtatVueSites(""), null);
  assert.equal(deserialiserEtatVueSites("{pas du json"), null);
  assert.equal(deserialiserEtatVueSites("[]"), null);
  assert.equal(deserialiserEtatVueSites('"texte"'), null);
  assert.equal(deserialiserEtatVueSites("42"), null);
});

test("vues : un champ hors domaine invalide la vue entiere", () => {
  const invalide = (cle, valeur) => {
    assert.equal(deserialiserEtatVueSites(JSON.stringify({ ...vueValide, [cle]: valeur })), null);
  };
  invalide("etat", "horsligne");
  invalide("etat", "INJOIGNABLE");
  invalide("type", "vitrine-pro");
  invalide("type", 42);
  invalide("liaison", "connecte");
  invalide("liaison", null);
  invalide("archive", "archivees");
  invalide("tri", "reachable");
  invalide("sens", "up");
  invalide("taille", 7);
  invalide("taille", "vingt");
  invalide("saisie", 42);
});

test("vues : type et liaison sont persistes, et une vue anterieure sans ces cles garde les defauts", () => {
  for (const type of ["", "boutique", "vitrine", "application", "custom"]) {
    assert.deepEqual(
      deserialiserEtatVueSites(serialiserEtatVueSites({ ...vueValide, type })),
      { ...vueValide, type },
    );
  }
  for (const liaison of ["", "lie", "non-lie"]) {
    assert.deepEqual(
      deserialiserEtatVueSites(serialiserEtatVueSites({ ...vueValide, liaison })),
      { ...vueValide, liaison },
    );
  }
  // Vue ecrite avant l'ajout de type/liaison : relue avec les valeurs par defaut.
  const ancienne = { saisie: "x", etat: "", archive: "tous", tri: "name", sens: "desc", taille: 50 };
  assert.deepEqual(deserialiserEtatVueSites(JSON.stringify(ancienne)), { ...ancienne, type: "", liaison: "" });
});

test("vues : les etats connus du filtre sites sont acceptes, dont la vue complete", () => {
  for (const etat of ["", "joignable", "injoignable", "inconnu", "actif", "sans-visite"]) {
    assert.deepEqual(deserialiserEtatVueSites(serialiserEtatVueSites({ ...vueValide, etat })), { ...vueValide, etat });
  }
});

test("vues : la saisie est bornee a la longueur acceptee par l'API", () => {
  const longue = "a".repeat(400);
  const relue = deserialiserEtatVueSites(JSON.stringify({ ...vueValide, saisie: longue }));
  assert.equal(relue.saisie.length, 120);
});

test("vues : les cles inconnues sont ignorees, pas rejetees", () => {
  const relue = deserialiserEtatVueSites(JSON.stringify({ ...vueValide, page: 87, secret: "ne-part-jamais" }));
  assert.deepEqual(relue, vueValide);
  assert.equal("secret" in relue, false);
  assert.equal("page" in relue, false);
});

test("vues : la lecture sans navigateur rend la vue par defaut", () => {
  // Dans le runner node, `window` n'existe pas : la valeur est null.
  assert.equal(lireEtatVueSites(), null);
});

test("vues : ecriture puis lecture sur un stockage simule restaurent la vue", () => {
  const stock = new Map();
  const fauxStockage = {
    getItem: (cle) => (stock.has(cle) ? stock.get(cle) : null),
    setItem: (cle, valeur) => stock.set(cle, String(valeur)),
    removeItem: (cle) => stock.delete(cle),
  };
  const precedent = globalThis.window;
  globalThis.window = { localStorage: fauxStockage };
  try {
    ecrireEtatVueSites(vueValide);
    assert.equal(stock.get(CLE_VUE_SITES), serialiserEtatVueSites(vueValide));
    assert.deepEqual(lireEtatVueSites(), vueValide);
    // Un stockage plein qui refuse d'ecrire ne leve pas d'erreur.
    globalThis.window = { localStorage: { ...fauxStockage, setItem: () => { throw new Error("quota"); } } };
    assert.doesNotThrow(() => ecrireEtatVueSites(vueValide));
    // Une valeur corrompue relue rend null.
    stock.set(CLE_VUE_SITES, "{corrompu");
    globalThis.window = { localStorage: fauxStockage };
    assert.equal(lireEtatVueSites(), null);
  } finally {
    if (precedent === undefined) delete globalThis.window;
    else globalThis.window = precedent;
  }
});

test("vues : aucun secret dans la cle ni dans la valeur", () => {
  // La vue ne contient que les cles affichables ; rien sur les jetons,
  // la session ou les cles API.
  const brut = serialiserEtatVueSites(vueValide);
  for (const terme of ["token", "secret", "password", "service_role", "cookie", "edge"]) {
    assert.equal(brut.includes(terme), false);
  }
});
