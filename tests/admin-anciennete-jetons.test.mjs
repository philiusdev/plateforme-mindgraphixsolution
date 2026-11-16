import assert from "node:assert/strict";
import test from "node:test";

import {
  AGE_ROTATION_JETON_FOURNISSEUR_JOURS,
  PREAVIS_RENOUVELLEMENT_JETON_JOURS,
  evaluerAncienneteJeton,
  jetonsASurveiller,
  nomFournisseur,
} from "../lib/anciennete-jetons.ts";

const maintenant = Date.parse("2026-11-16T12:00:00.000Z");

test("jetons : la politique est de 90 jours avec 7 jours d'avertissement", () => {
  assert.equal(AGE_ROTATION_JETON_FOURNISSEUR_JOURS, 90);
  assert.equal(PREAVIS_RENOUVELLEMENT_JETON_JOURS, 7);
});

test("jetons : un jeton verifie recemment est valide", () => {
  const resultat = evaluerAncienneteJeton("2026-11-10T00:00:00.000Z", maintenant);
  assert.deepEqual(resultat, { statut: "valide", joursDepuisVerification: 6, joursAvantEcheance: 84 });
});

test("jetons : l'avertissement commence dans les 7 derniers jours, borne incluse", () => {
  const avertissement = evaluerAncienneteJeton("2026-08-24T12:00:00.000Z", maintenant);
  assert.equal(avertissement.statut, "proche");
  assert.equal(avertissement.joursAvantEcheance, 6);

  const borne = evaluerAncienneteJeton("2026-08-25T12:00:00.000Z", maintenant);
  assert.equal(borne.statut, "proche");
  assert.equal(borne.joursAvantEcheance, 7);

  const horsFenetre = evaluerAncienneteJeton("2026-08-26T12:00:00.000Z", maintenant);
  assert.equal(horsFenetre.statut, "valide");
  assert.equal(horsFenetre.joursAvantEcheance, 8);
});

test("jetons : a 90 jours l'echeance est depassee et le decompte atteint zero", () => {
  const resultat = evaluerAncienneteJeton("2026-08-18T12:00:00.000Z", maintenant);
  assert.equal(resultat.statut, "depassee");
  assert.equal(resultat.joursDepuisVerification, 90);
  assert.equal(resultat.joursAvantEcheance, 0);
});

test("jetons : une date absente ou illisible rend inconnue, jamais zero", () => {
  const attendu = { statut: "inconnue", joursDepuisVerification: null, joursAvantEcheance: null };
  assert.deepEqual(evaluerAncienneteJeton(null, maintenant), attendu);
  assert.deepEqual(evaluerAncienneteJeton(undefined, maintenant), attendu);
  assert.deepEqual(evaluerAncienneteJeton("", maintenant), attendu);
  assert.deepEqual(evaluerAncienneteJeton("   ", maintenant), attendu);
  assert.deepEqual(evaluerAncienneteJeton("pas-une-date", maintenant), attendu);
});

test("jetons : une date dans le futur ne produit pas un age negatif", () => {
  const resultat = evaluerAncienneteJeton("2027-01-01T00:00:00.000Z", maintenant);
  assert.deepEqual(resultat, { statut: "valide", joursDepuisVerification: 0, joursAvantEcheance: 90 });
});

test("jetonsASurveiller : ne retient que les comptes qui demandent une action, dans l'ordre d'origine", () => {
  const comptes = [
    { provider: "github", account_login: "recent", verified_at: "2026-11-10T00:00:00.000Z" },
    { provider: "vercel", account_login: "proche", verified_at: "2026-08-24T12:00:00.000Z" },
    { provider: "github", account_login: "depasse", verified_at: "2026-01-01T00:00:00.000Z" },
    { provider: "vercel", account_login: "inconnu", verified_at: null },
  ];
  const surveillance = jetonsASurveiller(comptes, maintenant);
  assert.deepEqual(surveillance.map((compte) => compte.account_login), ["proche", "depasse", "inconnu"]);
  assert.equal(surveillance[0].anciennete.statut, "proche");
  assert.equal(surveillance[1].anciennete.statut, "depassee");
  assert.equal(surveillance[2].anciennete.statut, "inconnue");
});

test("jetonsASurveiller : une liste vide rend une liste vide, jamais une erreur", () => {
  assert.deepEqual(jetonsASurveiller([], maintenant), []);
});

test("nomFournisseur : les fournisseurs connus portent un nom affiche", () => {
  assert.equal(nomFournisseur("github"), "GitHub");
  assert.equal(nomFournisseur("vercel"), "Vercel");
  assert.equal(nomFournisseur("autre"), "autre");
});
