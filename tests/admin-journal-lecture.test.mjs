import assert from "node:assert/strict";
import test from "node:test";

import {
  PAGE_MAX_JOURNAL,
  TAILLE_PAGE_MAX,
  TAILLE_PAGE_PAR_DEFAUT,
  assainirFuitesAudit,
  borneBasseJour,
  dateIsoStricte,
  echapperRechercheLike,
  lendemainDe,
  schemaFiltresJournal,
  trouverFuitesAudit,
} from "../lib/admin-journal-lecture.ts";

test("borne de pages : au-delà de 1 000 la page est refusée, pas plafonnée", () => {
  assert.equal(PAGE_MAX_JOURNAL, 1_000);
  assert.equal(TAILLE_PAGE_MAX, 100);
  assert.equal(TAILLE_PAGE_PAR_DEFAUT, 20);

  const pageOk = schemaFiltresJournal.safeParse({ page: "1000" });
  assert.equal(pageOk.success, true);
  assert.equal(pageOk.data?.page, 1000);

  // « Pagination non bornée refusée » : 1 001 est une erreur 400, pas une
  // page silencieusement ramenée à 1 000 ni un journal tronqué.
  assert.equal(schemaFiltresJournal.safeParse({ page: "1001" }).success, false);
  assert.equal(schemaFiltresJournal.safeParse({ page: "10000" }).success, false);
  assert.equal(schemaFiltresJournal.safeParse({ page: "0" }).success, false);
  assert.equal(schemaFiltresJournal.safeParse({ page: "-1" }).success, false);
  assert.equal(schemaFiltresJournal.safeParse({ page: "abc" }).success, false);
  assert.equal(schemaFiltresJournal.safeParse({ page: "1.5" }).success, false);

  // La taille, elle, est plafonnée à 100 : 101 est refusé aussi.
  assert.equal(schemaFiltresJournal.safeParse({ taille: "100" }).success, true);
  assert.equal(schemaFiltresJournal.safeParse({ taille: "101" }).success, false);

  // Sans paramètre : page 1, taille par défaut.
  const defaut = schemaFiltresJournal.safeParse({});
  assert.equal(defaut.success, true);
  assert.equal(defaut.data?.page, 1);
  assert.equal(defaut.data?.taille, 20);
});

test("les dates sont strictement validées : le 2026-02-31 n'existe pas", () => {
  for (const invalide of [
    "2026-02-31",
    "2026-02-29", // 2026 n'est pas bissextile
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2026-1-05", // format non canonique
    "2026-01-32",
    "0000-01-01", // année absente de l'année 0000 strictement testée par la regex mais rejetée implicitement par l'aller-retour
    "hier",
    "2026/01/01",
    "",
  ]) {
    assert.equal(dateIsoStricte(invalide), false, `date acceptée à tort : ${invalide}`);
  }
  for (const valide of ["2026-02-28", "2024-02-29", "2000-02-29", "2026-12-31", "2026-01-01"]) {
    assert.equal(dateIsoStricte(valide), true, `date refusée à tort : ${valide}`);
  }

  // Cote schema : la date invalide est un 400, la plage inversée aussi.
  assert.equal(schemaFiltresJournal.safeParse({ depuis: "2026-02-31" }).success, false);
  assert.equal(schemaFiltresJournal.safeParse({ jusqua: "2026-13-01" }).success, false);
  assert.equal(
    schemaFiltresJournal.safeParse({ depuis: "2026-03-01", jusqua: "2026-02-01" }).success,
    false,
  );
  assert.equal(
    schemaFiltresJournal.safeParse({ depuis: "2026-02-01", jusqua: "2026-03-01" }).success,
    true,
  );
});

test("les bornes de période sont en UTC et la borne haute est exclusive", () => {
  assert.equal(borneBasseJour("2026-03-05"), "2026-03-05T00:00:00.000Z");
  assert.equal(lendemainDe("2026-12-31"), "2027-01-01");
  assert.equal(lendemainDe("2024-02-28"), "2024-02-29");
  assert.equal(lendemainDe("2026-02-28"), "2026-03-01");
});

test("la recherche libre est neutre : jokers LIKE et caractères d'un or= neutralisés", () => {
  assert.equal(echapperRechercheLike("50%"), "50\\%");
  assert.equal(echapperRechercheLike("a_b"), "a\\_b");
  assert.equal(echapperRechercheLike("100\\"), "100 ");
  assert.equal(echapperRechercheLike("a,b(c)"), "a b c ");
  assert.equal(echapperRechercheLike('guillemet"apostrophe\'backtick`'), "guillemet apostrophe backtick ");
  // Une phrase ordinaire n'est pas altérée.
  assert.equal(echapperRechercheLike("facture payée"), "facture payée");
});

test("la détection de secrets à la lecture masque ce que le masquage par clé a raté", () => {
  const jwt =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6InBheSIsImlhdCI6MTUxNjIzOTAyMn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQss5c";
  const { valeur, fuites } = assainirFuitesAudit({
    entrees: [
      {
        id: 1,
        at: "2026-11-16T08:00:00.000Z",
        avant: { password: "mot-de-passe-clair", note: "rien à signaler", autorisation: "Bearer abc123def456" },
        apres: { cle: "sk_live_abC123def456ghi", compteur: 3 },
        detail: { texte: jwt, profondeur: [{ liste: ["x", "sk_test_1234567890abcd"] }] },
      },
    ],
  });
  assert.equal(valeur.entrees[0].avant.password, "[valeur masquée]");
  assert.equal(valeur.entrees[0].avant.note, "rien à signaler");
  assert.equal(valeur.entrees[0].avant.autorisation, "[valeur masquée]");
  assert.equal(valeur.entrees[0].apres.cle, "[valeur masquée]");
  assert.equal(valeur.entrees[0].apres.compteur, 3);
  assert.equal(valeur.entrees[0].detail.texte, "[valeur masquée]");
  assert.equal(valeur.entrees[0].detail.profondeur[0].liste[1], "[valeur masquée]");
  // Les chemins des fuites sont remontés pour le journal serveur, jamais
  // sérialisés dans la réponse elle-même.
  assert.ok(fuites.length >= 5, `fuites attendues >= 5, obtenu ${fuites.length}`);
  assert.ok(fuites.every((chemin) => chemin.startsWith("$.")));
});

test("une charge déjà strictement masquée passe telle quelle", () => {
  const propre = {
    entrees: [
      {
        id: 7,
        acteur: "admin@example.com",
        cible: "tenants",
        cible_id: "3f6b1c2a-0000-4000-8000-000000000001",
        avant: { password: "[valeur masquée]", status: "paid", montant_cents: 150000 },
        apres: null,
        detail: { periode: "2026-11", ok: true },
      },
    ],
    pagination: { page: 1, pages: 42, total: 1234, total_exact: false, tri: "at_desc,id_desc" },
  };
  const { valeur, fuites } = assainirFuitesAudit(propre);
  assert.deepEqual(valeur, propre);
  assert.deepEqual(fuites, []);
  assert.deepEqual(trouverFuitesAudit(propre), []);
});

test("trouverFuitesAudit signale les mêmes chemins sans modifier la source", () => {
  const corps = { a: { token: "clair" }, b: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop" };
  const fuites = trouverFuitesAudit(corps);
  assert.deepEqual(fuites.sort(), ["$.a.token", "$.b"]);
});
