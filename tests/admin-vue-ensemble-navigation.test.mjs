import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const nom = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const notifications = nom("app/api/admin/notifications/route.ts");
const panneau = nom("components/admin/centre-notifications.tsx");
const dashboard = nom("components/admin-dashboard.tsx");
const routeAdmin = nom("app/api/admin/route.ts");
const permissions = nom("lib/permissions-administration.ts");
const contrat = nom("components/admin/contrat.ts");
const bandeau = nom("components/admin/bandeau-mesures.tsx");

test("notifications : chaque alerte designant un element porte sa cible", () => {
  // Tickets, sites (deploiements, injoignables, domaines) menent a leur ligne.
  assert.match(notifications, /cible: \{ famille: "ticket", id: String\(ticket\.id\) \}/);
  assert.match(notifications, /cible: \{ famille: "site", id: site\.id, libelle: site\.name \}/);
  // Les demandes en attente aussi — c'est l'exemple du cahier des charges.
  assert.match(notifications, /cible: \{ famille: "demande", id: String\(demande\.id\), libelle: demande\.name \}/);
  // La pull request ajoute la fiche du site en plus du lien GitHub.
  assert.match(notifications, /cible: \{ famille: "site", id: site\.id, libelle: site\.name \},\s*\n\s*\}\);/);
});

test("notifications : les operations de sites en echec produisent une alerte liee a la fiche", () => {
  assert.match(notifications, /\.from\("site_operations"\)/);
  assert.match(notifications, /\.in\("status", \["failed", "partial"\]\)/);
  assert.match(notifications, /Opération de site échouée/);
  assert.match(notifications, /Opération de site partiellement réussie/);
});

test("notifications : les jetons GitHub et Vercel sont suivis a 90 jours avec avertissement a 7 jours", () => {
  // La meme regle que le reste du depot, importee d'un module unique.
  assert.match(notifications, /jetonsASurveiller\(comptes\)/);
  assert.match(notifications, /lireComptesVisibles\(email, mode\)/);
  assert.match(notifications, /token:\$\{compte\.id\}/);
  assert.match(notifications, /category: "development"/);
});

test("notifications : aucun jeton n'apparait dans le detail d'une alerte", () => {
  const lignesDetail = notifications.match(/detail:[^\n]+/g) ?? [];
  for (const ligne of lignesDetail) {
    assert.doesNotMatch(ligne, /token_chiffre|token_apercu|MGS_COMPTES_FOURNISSEURS_CLE/);
  }
});

test("cloche : chaque alerte offre un bouton cliquable vers sa cible, avec un repli sur l'onglet", () => {
  assert.match(panneau, /onOuvrirCible\?: \(cible: CibleAlerte\) => void/);
  assert.match(panneau, /Ouvrir l’élément/);
  // Le meme geste depuis la ligne et depuis le bouton : une seule fonction.
  assert.match(panneau, /function ouvrir\(notification: Notification\)/);
  // La cible du serveur est validee avant usage, jamais crue telle quelle.
  assert.match(panneau, /cible: lireCibleAlerte\(alerte\.cible\)/);
});

test("cloche : le parent cable onOuvrirCible sur la profondeur de chaque dossier", () => {
  assert.match(dashboard, /onOuvrirCible=\{ouvrirCibleAlerte\}/);
  assert.match(dashboard, /function ouvrirCibleAlerte/);
  // Un site ouvre sa fiche filtree sur son nom ; une demande ou un ticket ouvre le dossier.
  assert.match(dashboard, /setSiteRechercheId\(cible\.id\)/);
  assert.match(dashboard, /ouvrirDossier\(cible\.famille === "ticket" \? "tickets" : "devis", cible\.id\)/);
});

test("cloche : le raccourci Ctrl/Cmd+Maj+K bascule la palette et rien d'autre", () => {
  assert.match(dashboard, /estTouchePalette\(e\)/);
  assert.match(dashboard, /dialogueModalOuvert\(\)/);
});

test("mesures : failed_operations est lue a part du RPC et filtree par sites.view", () => {
  assert.match(routeAdmin, /failed_operations/);
  assert.match(routeAdmin, /FENETRE_OPERATIONS_ECHOUEES_MS/);
  assert.match(permissions, /failed_operations: roleAutorisePermission\(role, "sites\.view"\) \? mesures\.failed_operations : null/);
  assert.match(contrat, /failed_operations: number \| null/);
  assert.match(bandeau, /failed_operations: null,/);
});

test("actualisation automatique : le reseau coupe la relecture, pas le bouton", () => {
  assert.match(dashboard, /autoActif && enLigne/);
  assert.match(dashboard, /useActualisationAutomatique\(/);
  assert.match(dashboard, /Auto · en pause/);
});

test("vues enregistrees : le filtre des sites survit au rechargement, prefixe mgs:view:", () => {
  assert.match(dashboard, /lireEtatVueSites\(\)/);
  assert.match(dashboard, /ecrireEtatVueSites\(filtres\)/);
  // Jamais cote serveur : la vue est relue dans un useState initialise cote client.
  assert.match(dashboard, /typeof window === "undefined"/);
});

test("palette : la liste des commandes est construite depuis le role affiche, pas en dur", () => {
  assert.match(dashboard, /const commandesPalette = useMemo/);
  assert.match(dashboard, /\.\.\.visibles\.map/);
  assert.match(dashboard, /ongletsVisibles\(/);
});

test("jetons : la fenetre d'echeance est celle de la politique de securite (90 jours)", () => {
  const anciennete = nom("lib/anciennete-jetons.ts");
  assert.match(anciennete, /AGE_ROTATION_JETON_FOURNISSEUR_JOURS = 90/);
  assert.match(anciennete, /PREAVIS_RENOUVELLEMENT_JETON_JOURS = 7/);
});
