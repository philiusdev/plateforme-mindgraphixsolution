import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const panneauClients = lire("components/admin/panneau-clients.tsx");
const ficheClient = lire("components/admin/fiche-client.tsx");
const tableauSites = lire("components/admin/tableau-sites.tsx");
const operationsSite = lire("components/admin/operations-site.tsx");
const ficheSite = lire("components/admin/fiche-site.tsx");
const vitrine = lire("components/admin-vitrine.tsx");
const agence = lire("components/admin-agency-config.tsx");
const registre = lire("components/admin-registre.tsx");
const securite = lire("components/admin-securite.tsx");
const sauvegardes = lire("components/admin/base-de-donnees-production.tsx");

test("clients : le repli « Aucun achat » passe par aucunAchatConnu, jamais un zero invente", () => {
  assert.match(panneauClients, /return aucunAchatConnu\(client\) \? "Aucun achat" : NON_RENSEIGNE;/);
});

test("clients : KPI « Sur cette page » en « — » pendant le chargement, KPI tautologique retire", () => {
  assert.match(panneauClients, /valeur=\{pagination \? nombre\(clientsActifs\.length\) : "—"\}/);
  assert.doesNotMatch(panneauClients, /libelle="Filtres actifs"/);
});

test("fiche client : lien de connexion absent rend la section desactivee avec motif", () => {
  assert.match(ficheClient, /motifLienIndisponible/);
  assert.match(ficheClient, /roleNominationPourLien\(espace\.role\)/);
  assert.match(ficheClient, /<Bouton variante="secondary" type="button" desactive title=\{motifLienIndisponible\}>/);
});

test("fiche client : timeline plafonnee a 10 avec mention « +N autres »", () => {
  assert.match(ficheClient, /activiteComplete\.slice\(0, 10\)/);
  assert.match(ficheClient, /\+\{activiteComplete\.length - activite\.length\} autres activités/);
});

test("sites : Vercel indisponible desactive les ecritures d'OperationsSite avant le step-up", () => {
  assert.match(operationsSite, /erreurVercel\?: string \| null;/);
  assert.match(operationsSite, /vercelIndisponible/);
  assert.match(operationsSite, /Connexions fournisseurs/);
  assert.match(operationsSite, /disabled=\{!permissions\.vercelDeploy \|\| redeploiementEnCours \|\| vercelIndisponible\}/);
  assert.match(operationsSite, /disabled=\{ajoutEnCours \|\| vercelIndisponible\}/);
  assert.match(operationsSite, /disabled=\{ajoutDomaineEnCours \|\| vercelIndisponible\}/);
  // La fiche passe l'erreur des integrations a OperationsSite.
  assert.match(ficheSite, /erreurVercel=\{erreurVercelFiche\}/);
});

test("sites : plus de clic mort entre cartes pendant une action", () => {
  assert.doesNotMatch(tableauSites, /disabled=\{actionEnCours === site\.id\}/);
  assert.match(tableauSites, /disabled=\{actionEnCours !== null\}/);
});

test("fiche site : nav desactivee tant que les permissions sont inconnues", () => {
  assert.match(ficheSite, /disabled=\{!permissions\}/);
  assert.match(ficheSite, /Chargement des droits d’accès…/);
});

test("vitrine : maintenance relue avant le toast, bouton sans changement desactive, carte au-dessus de l'editeur", () => {
  // La relecture precede le toast de succes dans enregistrerMaintenance.
  const enregistrement = vitrine.slice(vitrine.indexOf("async function enregistrerMaintenance"));
  const relecture = enregistrement.indexOf("const lue = await relireMaintenance();");
  const toastVert = enregistrement.indexOf('ajouter(\n          "vert"');
  assert.ok(relecture >= 0 && toastVert > relecture);
  assert.match(enregistrement, /lue\.actif !== maintenanceActif/);
  assert.match(enregistrement, /"orange"/);
  assert.match(vitrine, /actif === serveur\.actif && message\.trim\(\) === serveur\.message\.trim\(\)/);
  const carte = vitrine.indexOf("<CarteMaintenanceVitrine");
  const editeur = vitrine.indexOf("<EditeurVitrine");
  assert.ok(carte >= 0 && editeur > carte);
});

test("agence : Enregistrer desactive quand la saisie est inchangee", () => {
  assert.match(agence, /disabled=\{enTraitement \|\| identite\.name\.trim\(\)\.length < 2 \|\| !identiteModifiee\}/);
  assert.match(agence, /\|\| !boutonModifie\}/);
});

test("registre : KPI Proprietaires en « — » pendant chargement/erreur, boutons desactives pendant le chargement", () => {
  assert.match(registre, /ton=\{!registre \? "neutre" : proprietaires <= 1 \? "rouge" : "vert"\}/);
  assert.match(registre, /valeur=\{registre \? nombreFr\(proprietaires\) : "—"\}/);
  assert.match(registre, /disabled=\{bloque \|\| retraitEnCours \|\| chargement\}/);
  assert.match(registre, /disabled=\{roleBloque \|\| changementRoleEnCours \|\| chargement\}/);
});

test("securite : banniere 401 en erreur avec lien de reconnexion, sessions conservees apres les KPI", () => {
  assert.match(securite, /statutErreur === 401/);
  assert.match(securite, /notice error/);
  assert.match(securite, /href="\/connexion"/);
  // Pas d'effacement des donnees a chaque relecture.
  assert.doesNotMatch(securite, /setDonnees\(null\)/);
  const kpi = securite.indexOf("</GrilleKpi>");
  const sessions = securite.indexOf("<VueSessions");
  assert.ok(kpi >= 0 && sessions > kpi);
});

test("securite : renvoi vers les sauvegardes de l'onglet developpement", () => {
  assert.match(securite, /href="#development"/);
  assert.match(securite, /Voir les sauvegardes/);
});

test("sauvegardes : retry par carte, tri par date, total et badges SHA-256 / age", () => {
  assert.match(sauvegardes, /sauvegardesTriees/);
  assert.match(sauvegardes, /sauvegardes au total/);
  assert.match(sauvegardes, /Empreinte SHA-256 absente/);
  assert.match(sauvegardes, /plus de 48 h/);
  assert.match(sauvegardes, /Réessayer/);
});
