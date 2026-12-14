import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("guide : les XP des etapes et des scenarios sont credites par des drapeaux locaux", () => {
  const guide = lire("../components/admin/guide-centre-controle.tsx");
  assert.match(guide, /etapesFaites\.has\(etape\.titre\) \? etape\.xp/);
  assert.match(guide, /scenariosFaites\.has\(scenario\.titre\) \? scenario\.xp/);
  assert.match(guide, /Marquer comme accomplie \(\+\$\{etape\.xp\} XP\)/);
  assert.match(guide, /Marquer comme terminé \(\+\$\{scenario\.xp\} XP\)/);
  assert.match(guide, /CLE_ETAPES/);
  assert.match(guide, /CLE_SCENARIOS/);
});

test("guide : la note dit qu'elle reste sur cet appareil, sans promesse d'envoi", () => {
  const guide = lire("../components/admin/guide-centre-controle.tsx");
  assert.match(guide, /sur cet appareil uniquement/);
  assert.match(guide, /Note conservée sur cet appareil uniquement/);
  assert.doesNotMatch(guide, /pour que nous l'ayons prêt/);
  assert.doesNotMatch(guide, /fetch\(/);
});

test("guide : les rubriques resume et propositions existent", () => {
  const guide = lire("../components/admin/guide-centre-controle.tsx");
  assert.match(guide, /id: "resume", onglet: "resume"/);
  assert.match(guide, /id: "propositions", onglet: "propositions"/);
});

test("guide : F, M et Echap rejoignent la liste des raccourcis reels", () => {
  const guide = lire("../components/admin/guide-centre-controle.tsx");
  assert.match(guide, /\{ touche: "F",/);
  assert.match(guide, /\{ touche: "M",/);
  assert.match(guide, /\{ touche: "Échap",/);
});

test("guide : la question sur le bouton flottant decrit le comportement reel du contrat", () => {
  const guide = lire("../components/admin/guide-centre-controle.tsx");
  assert.doesNotMatch(guide, /est visible uniquement pour quel/);
  assert.match(guide, /Qui peut voir le bouton flottant/);
  assert.match(guide, /Toute personne visitant le site, si l'agence ne l'a pas désactivé/);
});

test("assistant personnel : les clients sont nommes dans leur fenetre, pas en ligne", () => {
  const assistant = lire("../components/admin/panneau-assistant-proprietaire.tsx");
  assert.match(assistant, /Clients connectés \(5 dernières min\)/);
  assert.doesNotMatch(assistant, /En ligne 5 min/);
});

test("sante : compteur sonde affiche et bouton fiche cable jusqu'au dashboard", () => {
  const route = lire("../app/api/health/route.ts");
  assert.match(route, /sondes: lignes\.length/);
  const sante = lire("../components/admin/sante-plateforme.tsx");
  assert.match(sante, /sites sondés/);
  assert.match(sante, /Ouvrir la fiche/);
  assert.match(sante, /onOuvrirFicheSite/);
  const accueil = lire("../components/admin/accueil.tsx");
  assert.match(accueil, /onOuvrirFicheSite=\{onOuvrirFicheSite\}/);
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /onOuvrirFicheSite=\{\(siteId, nom\) =>/);
  assert.match(dashboard, /ouvrirCibleAlerte\(\{ famille: "site", id: siteId, libelle: nom \}\)/);
});

test("recherche globale : factures, demandes d'agence et activite ont leur branche d'ouverture", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /resultat\.famille === "factures"/);
  // Atterrissage force sur la facturation, comme les demandes : le backend
  // peut renvoyer `agency` dans `onglet`, ignore ici.
  assert.match(dashboard, /naviguerVersOnglet\("billing"\);/);
  assert.match(dashboard, /patcherEspaces\(\{ saisie: resultat\.detail \|\| resultat\.titre/);
  assert.match(dashboard, /resultat\.famille === "demandes"/);
  assert.match(dashboard, /setDemandeAgenceRechercheId\(resultat\.id\)/);
  assert.match(dashboard, /resultat\.famille === "activite"/);
  assert.match(dashboard, /setTermeActiviteRecherche\(resultat\.terme/);
  const recherche = lire("../components/admin-recherche.tsx");
  assert.match(recherche, /terme: texte\(enveloppe\.q\)/);
  const demandes = lire("../components/admin-agency-requests.tsx");
  assert.match(demandes, /URL_DEMANDES\}\/\$\{encodeURIComponent\(idDemande\)\}/);
  assert.match(demandes, /setDemandeEpinglee\(ligne\)/);
});
