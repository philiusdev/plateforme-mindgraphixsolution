import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  insererReponseRapide,
  REPONSES_RAPIDES,
  remplirReponseRapide,
} from "../components/admin/reponses-rapides.ts";

const messages = readFileSync(new URL("../components/admin-agency-messages.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/admin-agency-requests.module.css", import.meta.url), "utf8");

test("bibliotheque statique : 10 gabarits nommes, textes pleins non vides et courts", () => {
  assert.equal(REPONSES_RAPIDES.length, 10);
  const ids = new Set();
  for (const reponse of REPONSES_RAPIDES) {
    assert.ok(reponse.id && !ids.has(reponse.id), `id unique attendu : ${reponse.id}`);
    ids.add(reponse.id);
    assert.ok(reponse.libelle.trim(), `${reponse.id} : libelle vide`);
    assert.ok(reponse.texte.trim(), `${reponse.id} : texte vide`);
    assert.ok(reponse.texte.length <= 280, `${reponse.id} : texte trop long (${reponse.texte.length})`);
  }
});

test("les gabarits couvrent les gestes demandes (accuse, info, devis, relance, traitement, livraison, remerciement)", () => {
  const ids = REPONSES_RAPIDES.map((reponse) => reponse.id);
  for (const id of ["accuse-reception", "info-complementaire", "devis-envoye", "relance-devis", "en-cours", "livraison", "remerciement"]) {
    assert.ok(ids.includes(id), `gabarit manquant : ${id}`);
  }
  const relance = REPONSES_RAPIDES.find((reponse) => reponse.id === "relance-devis");
  assert.match(relance.texte, /\{reference\}/);
});

test("remplirReponseRapide substitue {reference} et laisse les variables inconnues intactes", () => {
  assert.equal(
    remplirReponseRapide("Merci pour {reference} !", { reference: "DEM-2026-001" }),
    "Merci pour DEM-2026-001 !",
  );
  // Reference absente ou vide : le gabarit reste tel quel, l'admin relit avant l'envoi.
  assert.equal(remplirReponseRapide("Merci pour {reference} !", {}), "Merci pour {reference} !");
  assert.equal(remplirReponseRapide("Merci pour {reference} !", { reference: "  " }), "Merci pour {reference} !");
  assert.equal(remplirReponseRapide("Bonjour {nom} !", { reference: "DEM-1" }), "Bonjour {nom} !");
});

test("insererReponseRapide : brouillon vide = le gabarit, brouillon existant = insertion apres, jamais ecrase", () => {
  assert.equal(insererReponseRapide("", "Texte type."), "Texte type.");
  assert.equal(insererReponseRapide("Phrase deja tapee.", "Texte type."), "Phrase deja tapee.\n\nTexte type.");
  assert.equal(insererReponseRapide("Phrase deja tapee.   ", "Texte type."), "Phrase deja tapee.\n\nTexte type.");
});

test("insererReponseRapide respecte le plafond du composer (2000 caracteres)", () => {
  const long = insererReponseRapide("x".repeat(1990), "Texte type.");
  assert.equal(long.length, 2000);
  assert.ok(long.startsWith("x".repeat(1990)));
});

test("composer : la zone reponses rapides insere dans le brouillon, n'envoie jamais", () => {
  assert.match(messages, /REPONSES_RAPIDES\.map\(/);
  assert.match(messages, /remplirReponseRapide\(reponse\.texte, \{ reference \}\)/);
  assert.match(messages, /setContenu\(\(brouillon\) => insererReponseRapide\(brouillon, remplie\)\)/);
  // Le bouton d'insertion est un bouton simple, hors soumission du formulaire.
  assert.match(messages, /type="button"[^>]*onClick=\{\(\) => inserer\(reponse\)\}/);
  // Lecture seule ou envoi en cours : l'insertion est desactivee comme l'envoi.
  assert.match(messages, /disabled=\{!peutGerer \|\| envoi\}/);
  // Aucun appel reseau dans le geste d'insertion : seul `envoyer` poste.
  const blocInserer = messages.slice(messages.indexOf("function inserer("), messages.indexOf("async function envoyer"));
  assert.doesNotMatch(blocInserer, /fetch/);
  // Apres insertion, le focus revient dans le champ pour relecture immediate.
  assert.match(blocInserer, /champRef\.current\?\.focus/);
});

test("composer : zone repliable (aria-expanded), puces 44px, au-dessus du textarea", () => {
  assert.match(messages, /aria-expanded=\{reponsesOuvertes\}/);
  assert.match(messages, />\s*Réponses rapides\s*</);
  assert.ok(
    messages.indexOf("reponsesRapides") < messages.indexOf("<textarea"),
    "la zone reponses rapides doit etre rendue avant le textarea",
  );
  const blocCss = css.slice(css.indexOf(".reponsesRapides"));
  assert.match(blocCss, /\.reponseRapidePuce \{[^}]*min-height: 44px;/s);
});
