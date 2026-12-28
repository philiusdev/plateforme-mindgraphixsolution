import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const dashboard = lire("../components/admin-dashboard.tsx");
const panneauClients = lire("../components/admin/panneau-clients.tsx");
const vitrine = lire("../components/admin-vitrine.tsx");
const journal = lire("../components/admin-journal.tsx");
const activite = lire("../components/admin-activite-clients.tsx");
const propositions = lire("../components/admin/panneau-propositions.tsx");
const realisations = lire("../components/admin/panneau-realisations.tsx");
const registre = lire("../components/admin-registre.tsx");
const ongletsPlateforme = lire("../components/admin/onglets-plateforme.tsx");
const comptesFournisseurs = lire("../components/admin/comptes-fournisseurs.tsx");

test("le bouton Actualiser incremente le compteur des panneaux a route propre, Securite garde le sien", () => {
  // Les six panneaux dont les donnees viennent de leur propre route, pas des
  // sections de `/api/admin` relues par `lire` : sans le compteur, « Actualiser »
  // ne changeait que metrics et laissait le panneau affiche intact.
  assert.match(
    dashboard,
    /const ONGLETS_ROUTE_PROPRE[^;]*"clients"[^;]*"vitrine"[^;]*"journal"[^;]*"client_activity"[^;]*"propositions"[^;]*"registre"/,
  );
  assert.match(dashboard, /if \(onglet === "security"\) \{\s*setRelectureSecurite\(\(numero\) => numero \+ 1\);/);
  assert.match(dashboard, /ONGLETS_ROUTE_PROPRE\.includes\(onglet\)/);
  assert.match(dashboard, /setRelecturePanneau\(\(numero\) => numero \+ 1\)/);
  // La relecture metrics + sections existante reste faite pour ces onglets.
  assert.match(dashboard, /void lire\(\[\.\.\.sectionsOnglet\(onglet, role\), "metrics"\]\);/);
});

test("le tableau de bord passe le compteur aux six panneaux concernes", () => {
  assert.match(dashboard, /<PanneauClients clientCible=\{clientCible\} onOuvrirDossier=\{ouvrirDossier\} relecture=\{relecturePanneau\} \/>/);
  assert.match(dashboard, /<AdminVitrine\s+confirmer=\{demander\}\s+peutGerer=\{[^}]+\}\s+relecture=\{relecturePanneau\}\s+\/>/);
  assert.match(dashboard, /<AdminJournal relecture=\{relecturePanneau\} \/>/);
  assert.match(dashboard, /<AdminActiviteClients termeRecherche=\{termeActiviteRecherche\} relecture=\{relecturePanneau\} \/>/);
  assert.match(dashboard, /<PanneauPropositions relecture=\{relecturePanneau\} \/>/);
  assert.match(dashboard, /<PanneauRealisations relecture=\{relecturePanneau\} onNavigate=\{naviguerVersOnglet\} \/>/);
  assert.match(dashboard, /<OngletsPlateforme relecture=\{relecturePanneau\} \/>/);
});

test("Réalisations relit par relecture, comme les autres panneaux à route propre", () => {
  assert.match(realisations, /export function PanneauRealisations\(\{\s*relecture = 0,/);
  assert.match(realisations, /\}, \[relecture, tentative\]\);/);
});

test("Clients et Activite incluent le compteur dans leur cle de requete, comme leurs boutons internes", () => {
  assert.match(panneauClients, /relecture = 0,/);
  assert.match(panneauClients, /const cleRequete = `\$\{page\}:\$\{taille\}:\$\{actualisation\}:\$\{relecture\}:/);
  assert.match(activite, /relecture = 0,/);
  assert.match(activite, /\$\{pageBoutiques\}\|\$\{revision\}\|\$\{relecture\}`/);
  assert.match(activite, /pageBoutiques, revision, relecture\]/);
});

test("Journal relit par les dependances de son effet, comme son bouton interne (tentative)", () => {
  assert.match(journal, /export function AdminJournal\(\{\s*relecture = 0,/);
  assert.match(journal, /\[cleJournal, filtres, pageLue, taille, tentative, relecture\]/);
});

test("Propositions et Registre relisent par les dependances de leur effet de montage", () => {
  assert.match(propositions, /export function PanneauPropositions\(\{\s*relecture = 0/);
  assert.match(propositions, /return \(\) => controleur\.abort\(\);\s*\}, \[relecture\]\);/);
  assert.match(registre, /export function AdminRegistre\(\{\s*relecture = 0/);
  assert.match(registre, /\}, \[recharger, relecture\]\);/);
});

test("Vitrine : le compteur declenche son recharger() interne, confirmation comprise si brouillon modifie", () => {
  assert.match(vitrine, /relecture = 0,/);
  assert.match(vitrine, /if \(relecturePrecedente\.current === relecture\) return;/);
  assert.match(vitrine, /relecturePrecedente\.current = relecture;\s*recharger\(\);/);
});

test("Equipe : le compteur traverse OngletsPlateforme vers le registre et les parametres", () => {
  assert.match(ongletsPlateforme, /export function OngletsPlateforme\(\{\s*relecture = 0/);
  assert.match(ongletsPlateforme, /<AdminRegistre relecture=\{relecture\} \/>/);
  assert.match(ongletsPlateforme, /<ConfigurationPublication relecture=\{relecture\} \/>/);
  assert.match(comptesFournisseurs, /export function ConfigurationPublication\(\{\s*relecture = 0/);
  assert.match(comptesFournisseurs, /\}, \[revision, relecture\]\);/);
});
