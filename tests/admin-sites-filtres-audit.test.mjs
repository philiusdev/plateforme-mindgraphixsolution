import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { libelleCompteurOnglet } from "../components/admin/contrat.ts";
import { construireParametres } from "../components/admin/donnees.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const tableau = lire("../components/admin/tableau-sites.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const panneauPaiements = lire("../components/admin/panneau-site-paiements.tsx");
const routePaiements = lire("../app/api/admin/sites/[siteId]/paiements/route.ts");
const routeSonde = lire("../app/api/admin/sites/[siteId]/sonde/route.ts");
const billing = lire("../components/admin-billing.tsx");

const ecran = (sites) => ({
  sites: {
    saisie: "",
    etat: "",
    archive: "actifs",
    type: "",
    liaison: "",
    page: 1,
    taille: 20,
    tri: "name",
    sens: "asc",
    ...sites,
  },
  espaces: { saisie: "", etat: "", page: 1, taille: 20, tri: "name", sens: "asc" },
  leads: { page: 1, taille: 20, archive: "actifs" },
  tickets: { page: 1, taille: 20, archive: "actifs" },
});

/* ------------------------------------------------------------------ *
 * Filtres Type et Liaison : parametres envoyes au serveur.           *
 * ------------------------------------------------------------------ */

test("filtres sites : type et liaison partent en parametres serveur (prefixe section et nom court)", () => {
  const parametres = construireParametres(ecran({ type: "boutique", liaison: "lie" }));
  assert.equal(parametres.get("sites_type"), "boutique");
  assert.equal(parametres.get("type"), "boutique");
  assert.equal(parametres.get("sites_liaison"), "lie");
  assert.equal(parametres.get("liaison"), "lie");
});

test("filtres sites : sans type ni liaison, aucun parametre parasite", () => {
  const parametres = construireParametres(ecran({ type: "custom", liaison: "non-lie" }));
  assert.equal(parametres.get("sites_type"), "custom");
  assert.equal(parametres.get("sites_liaison"), "non-lie");
  const vides = construireParametres(ecran({}));
  assert.equal(vides.get("sites_type"), null);
  assert.equal(vides.get("type"), null);
  assert.equal(vides.get("sites_liaison"), null);
  assert.equal(vides.get("liaison"), null);
});

test("filtres sites : groupes Type et Liaison presents, recherche honnete, aucun filtre local", () => {
  assert.match(tableau, /placeholder="Nom, URL ou espace…"/);
  assert.match(tableau, /\{ valeur: "boutique", libelle: "Boutique" \}/);
  assert.match(tableau, /\{ valeur: "vitrine", libelle: "Vitrine" \}/);
  assert.match(tableau, /\{ valeur: "application", libelle: "Application" \}/);
  assert.match(tableau, /\{ valeur: "custom", libelle: "Sur mesure" \}/);
  assert.match(tableau, /\{ valeur: "lie", libelle: "Lié" \}/);
  assert.match(tableau, /\{ valeur: "non-lie", libelle: "Non lié" \}/);
  assert.match(tableau, /onFiltres\(\{ type: evenement\.target\.value as FiltreTypeSite, page: 1 \}\)/);
  assert.match(tableau, /onFiltres\(\{ liaison: evenement\.target\.value as FiltreLiaisonSite, page: 1 \}\)/);
  // Aide Liaison visible dans la page, plus seulement en title.
  assert.match(tableau, /<p id="aide-liaison-sites" className=\{styles\.aideFiltre\}>/);
  assert.match(tableau, /Lié : dépôt GitHub et projet Vercel présents\. Non lié : au moins l’un des deux absent\./);
  assert.doesNotMatch(tableau, /title="Lié : dépôt GitHub/);
});

/* ------------------------------------------------------------------ *
 * Compteurs et export de la liste : marques « sur cette page ».      *
 * ------------------------------------------------------------------ */

test("liste des sites : KPI et export disent qu'ils ne couvrent que la page", () => {
  // Le compteur ne compte que `joignable === "joignable"` (jamais l'activite) :
  // le libelle honnete est « Joignables au dernier test », pas « En service ».
  assert.match(tableau, /"Joignables au dernier test · sur cette page"/);
  assert.doesNotMatch(tableau, /"En service · sur cette page"/);
  assert.match(tableau, />Automatisés · sur cette page</);
  assert.match(tableau, /Exporter cette page en CSV \(\{sites\.length\}\)/);
});

/* ------------------------------------------------------------------ *
 * Menu Options : l'entree inerte est une note, pas un bouton.        *
 * ------------------------------------------------------------------ */

test("menu options : « Adresse existante à conserver » est une note texte non interactive", () => {
  assert.doesNotMatch(tableau, /role="menuitem"[\s\S]{0,300}Adresse existante à conserver/);
  assert.match(
    tableau,
    /<p className=\{styles\.menuSuggestionNote\}>[\s\S]{0,200}Adresse existante à conserver — elle ne sera jamais remplacée automatiquement\./,
  );
});

/* ------------------------------------------------------------------ *
 * Retester : sonde dediee, aucun PATCH adresse detourne.             *
 * ------------------------------------------------------------------ */

test("retester : la route console sonde relaie en sites.view sans code personnel", () => {
  assert.match(routeSonde, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeSonde, /method: "POST"/);
  assert.match(routeSonde, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/sonde/);
  assert.doesNotMatch(routeSonde, /exigerReauthentification/);
});

test("retester : appel direct au clic, busy par ligne, resultat reel, aucun onAdresse", () => {
  const debut = tableau.indexOf("async function retesterSite");
  const fin = tableau.indexOf("function ouvrirEditionExpiration", debut);
  const handler = tableau.slice(debut, fin);
  assert.ok(debut > 0 && fin > debut, "handler Retester introuvable");
  assert.match(handler, /method: "POST"/);
  assert.match(handler, /setCorrectionResultat\(\{[\s\S]{0,120}joignable — vérifié à l’instant/);
  assert.match(handler, /setCorrectionErreur\(/);
  assert.doesNotMatch(handler, /onAdresse/);
  assert.match(tableau, /actionEnCours === site\.id \? "Sondage…" : "Retester"/);
});

/* ------------------------------------------------------------------ *
 * Fiche site : domaine reel, gardes, compteurs d'onglets.            *
 * ------------------------------------------------------------------ */

test("fiche : la section Domaine affiche URL, echeance reelle et renvoi Developpement", () => {
  const debut = fiche.indexOf('section === "domain"');
  const fin = fiche.indexOf('section === "billing"', debut);
  const sectionDomaine = fiche.slice(debut, fin);
  assert.ok(debut > 0 && fin > debut, "section Domaine introuvable");
  assert.match(sectionDomaine, /Adresse publique/);
  assert.match(sectionDomaine, /domain_expires_at/);
  assert.match(sectionDomaine, /expiration_tracked/);
  assert.match(sectionDomaine, /displayDateSeule\(echeanceDomaine\)/);
  // Echeance absente : le helper unique accorde (« Non renseignée »).
  assert.match(sectionDomaine, /nonRenseigneAccorde\("Échéance"\)/);
  assert.match(sectionDomaine, /Modifier l’échéance depuis la liste/);
  assert.match(sectionDomaine, /Ouvrir Déploiements — domaines Vercel réels/);
  assert.match(sectionDomaine, /setSection\("development"\)/);
});

test("fiche : le bouton Archiver est garde par permissions.sites_manage avec raison visible", () => {
  assert.match(fiche, /const peutArchiverSite = permissions\?\.sites_manage === true;/);
  assert.match(fiche, /disabled=\{!peutArchiverSite \|\| blocageVercelArchive\}/);
  assert.match(fiche, /Lecture seule : l’archivage, la restauration et la reprise de suspension exigent le droit de gestion des sites/);
});

test("fiche : les compteurs d'onglets lisent compteurs de l'overview avant la liste tronquee", () => {
  assert.match(fiche, /libelleCompteurOnglet\(\s*donnees\?\.compteurs,/);
  assert.equal(libelleCompteurOnglet({ factures: 42, tickets: 3 }, "factures", 20), "42");
  assert.equal(libelleCompteurOnglet({ factures: 42, tickets: 3 }, "tickets", 20), "3");
  assert.equal(libelleCompteurOnglet(null, "factures", 20), "20+");
  assert.equal(libelleCompteurOnglet(undefined, "tickets", 7), "7");
  assert.equal(libelleCompteurOnglet(null, "tickets", 0), null);
  assert.equal(libelleCompteurOnglet({ factures: 0, tickets: 0 }, "factures", 0), null);
});

/* ------------------------------------------------------------------ *
 * Paiements du site : site.id, step-up, creation atteignable, textes. *
 * ------------------------------------------------------------------ */

test("paiements : la fiche passe site.id, jamais le slug du tenant", () => {
  assert.match(fiche, /<PanneauSitePaiements siteId=\{site\.id\}/);
  assert.doesNotMatch(fiche, /PanneauSitePaiements siteId=\{detail\.tenant\?\.slug/);
});

test("paiements : la route console PATCH exige le code personnel comme code/env", () => {
  assert.match(routePaiements, /import \{ exigerReauthentification \} from "@\/lib\/admin-step-up-http";/);
  const patch = routePaiements.slice(routePaiements.indexOf("export async function PATCH"));
  assert.match(patch, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(patch, /exigerReauthentification\(request, authorization\.email\)/);
  assert.ok(
    patch.indexOf("sites.manage") < patch.indexOf("exigerReauthentification"),
    "le code personnel doit suivre la permission",
  );
});

test("paiements : sans descripteur, le formulaire de creation est atteignable", () => {
  assert.doesNotMatch(panneauPaiements, /Contacter l’administrateur/);
  assert.match(panneauPaiements, /editeurCreation/);
  assert.match(panneauPaiements, /config\.config\.editeur \?\? editeurCreation/);
  assert.match(panneauPaiements, /Créer la configuration/);
  assert.match(panneauPaiements, /Format de la configuration à créer/);
});

test("paiements : les textes disent la configuration centrale, jamais le schema du tenant", () => {
  assert.doesNotMatch(panneauPaiements, /payment_methods/);
  assert.doesNotMatch(panneauPaiements, /faso_mode\.site_settings/);
  assert.match(panneauPaiements, /Configuration de paiement enregistrée par la plateforme pour ce site/);
});

/* ------------------------------------------------------------------ *
 * Factures impayees : plus de promesse de relance sans objet.        *
 * ------------------------------------------------------------------ */

test("factures impayees : le texte ne promet qu consultation, export et encaissement existants", () => {
  assert.doesNotMatch(billing, /qu’on relance/);
  assert.match(billing, /exportez cette page en CSV et, avec le droit de gestion, marquez une facture comme payée/);
});
