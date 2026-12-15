import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

// Lot restant apres 45649f7 : Abonnements, Config agence et Facturation
// avaient deja la phrase 401 dans leur notice, sans le lien « Se reconnecter ».
// Meme patron que admin-agency-requests : comparaison a la phrase locale exacte
// de l'ecran, lien button-secondary vers /connexion dans la zone d'action.
const ecransAvecLienRestant = [
  ["components/admin-agency-abonnements.tsx", "Session expirée. Reconnectez-vous, puis réessayez."],
  ["components/admin-agency-config.tsx", "Session expirée. Reconnectez-vous, puis réessayez."],
];

for (const [chemin, phrase] of ecransAvecLienRestant) {
  test(`${chemin} : notice de panne reliee a Se reconnecter`, () => {
    const source = lire(chemin);
    assert.match(source, /401/);
    assert.ok(source.includes(phrase), "la phrase 401 locale reste en place");
    assert.match(source, /panne === "/);
    assert.match(source, /href="\/connexion"/);
    assert.match(source, /Se reconnecter/);
  });
}

// Facturation : deux panneaux, deux phrases locales distinctes, deux notices.
test("components/admin-billing.tsx : les deux pannes 401 sont reliees a Se reconnecter", () => {
  const source = lire("components/admin-billing.tsx");
  assert.match(source, /panneFactures === "Session expirée\. Reconnectez-vous pour continuer à lire les factures\."/);
  assert.match(source, /panne === "Session expirée\. Reconnectez-vous, puis rouvrez cet onglet\."/);
  assert.match(source, /href="\/connexion"/);
  assert.match(source, /Se reconnecter/);
});

// Recherche globale : aucun panneau de notice, l'erreur part en bandeau
// (FileMessages, texte seul). La phrase 401 reste affichee, sans lien force.
test("components/admin-recherche.tsx : phrase 401 en bandeau, sans lien (toast)", () => {
  const source = lire("components/admin-recherche.tsx");
  assert.match(source, /401/);
  assert.match(source, /Session expirée\. Reconnectez-vous, puis réessayez\./);
  assert.match(source, /FileMessages/);
});

// Sous-lecture residuelle de panneau-demandes : les e-mails du registre
// charges en arriere-plan. Un 401 y distinguait jusqu'ici une panne muette
// (« Liste des administrateurs indisponible ») ; la session expiree y affiche
// la phrase centrale et le lien, au meme endroit ou la panne est montree.
test("components/admin/panneau-demandes.tsx : le 401 du registre est distingue et relie", () => {
  const source = lire("components/admin/panneau-demandes.tsx");
  assert.match(source, /registreSessionExpiree/);
  assert.match(source, /response\.status === 401|reponse\.status === 401/);
  assert.match(source, /MESSAGE_SESSION_EXPIREE/);
  assert.match(source, /Liste des administrateurs indisponible/);
  assert.match(source, /href="\/connexion"/);
  assert.match(source, /Se reconnecter/);
});
