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

test("notifications : chaque alerte reçue porte une cible validée avant usage", () => {
  // Les cibles (ticket, site, demande) sont posées par `mgs-vps` ; l'écran
  // relit la forme au lieu de faire confiance à un identifiant fabriqué.
  const cible = nom("components/admin/cible-alerte.ts");
  assert.match(cible, /FAMILLES_CIBLE_ALERTE = \["site", "ticket", "demande", "agency-request", "client", "facture"\]/);
  assert.match(panneau, /lireCibleAlerte\(alerte\.cible\)/);
  assert.match(notifications, /chemin: "\/v1\/admin\/notifications"/);
  assert.doesNotMatch(notifications, /cible: \{ famille:/);
});

test("notifications : une alerte de site ouvre sa fiche, pas seulement l'onglet", () => {
  assert.match(dashboard, /function ouvrirCibleAlerte/);
  assert.match(dashboard, /setSiteRechercheId\(cible\.id\)/);
  assert.match(dashboard, /cible\.famille === "ticket"/);
});

test("notifications : opérations et jetons sont dérivés par le service", () => {
  // `mgs-vps` lit `site_operations`, `admin_provider_accounts` et applique la
  // règle des 90 jours. La console ne joint plus ces tables et ne peut pas
  // inventer une alerte ou exposer un jeton.
  assert.match(notifications, /chemin: "\/v1\/admin\/notifications"/);
  assert.doesNotMatch(notifications, /site_operations|jetonsASurveiller|adminProviderAccounts|token/);
});

test("notifications : aucun jeton n'apparait dans le panneau", () => {
  assert.doesNotMatch(panneau, /token_chiffre|token_apercu|MGS_COMPTES_FOURNISSEURS_CLE/);
  // Le panneau ne rend que les champs du contrat de la cloche.
  assert.doesNotMatch(panneau, /\.token\b|access_token/);
});

test("cloche : chaque alerte offre un bouton cliquable vers sa cible, avec un repli sur l'onglet", () => {
  assert.match(panneau, /onOuvrirCible\?: \(cible: CibleAlerte\) => void/);
  assert.match(panneau, /Ouvrir l’élément/);
  // Le meme geste depuis la ligne et depuis le bouton : une seule fonction.
  assert.match(panneau, /function ouvrir\(notification: Notification\)/);
  // La cible du serveur est validee avant usage, jamais crue telle quelle.
  assert.match(panneau, /const cibleLue = lireCibleAlerte\(alerte\.cible\);/);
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

test("recherche : le chip Ctrl K est un kbd decoratif, jamais un bouton palette", () => {
  // Ctrl/Cmd+K focus la recherche globale ; la palette est Ctrl/Cmd+Maj+K.
  assert.match(dashboard, /<kbd className=\{styles\.raccourciPalette\} aria-hidden="true">Ctrl&nbsp;K<\/kbd>/);
  assert.doesNotMatch(dashboard, /raccourciPalette[\s\S]{0,200}setPaletteOuverte\(true\)/);
  const menuOptions = nom("components/admin/menu-options.tsx");
  assert.match(menuOptions, /<kbd>Ctrl\/Cmd\+Maj\+K<\/kbd>/);
  assert.doesNotMatch(menuOptions, /⌘⇧K/);
});

test("mesures : failed_operations vient du service et reste filtrée par sites.view", () => {
  // `mgs-vps` calcule la fenêtre d'opérations échouées ; la console relaie la
  // mesure et l'écran la masque aux rôles sans `sites.view`.
  assert.match(routeAdmin, /proxyAdmin/);
  assert.doesNotMatch(routeAdmin, /failed_operations|FENETRE_OPERATIONS_ECHOUEES_MS/);
  assert.match(permissions, /failed_operations: roleAutorisePermission\(role, "sites\.view"\) \? mesures\.failed_operations : null/);
  assert.match(contrat, /failed_operations: number \| null/);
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
