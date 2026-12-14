import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  TABS,
  lireCompteurMessagesEnAttente,
  ongletDepuisFragment,
} from "../components/admin/contrat.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const dashboard = lire("../components/admin-dashboard.tsx");
const inbox = lire("../components/admin/panneau-demandes.tsx");
const agence = lire("../components/admin-agency.tsx");
const accueil = lire("../components/admin/accueil.tsx");
const navigation = lire("../components/admin/navigation-onglets.tsx");
const billing = lire("../components/admin-billing.tsx");
const preuves = lire("../components/admin-preuves-paiement.tsx");

test("compteur unifie : tickets, devis et attente agence, parties illisibles exclues", () => {
  assert.equal(lireCompteurMessagesEnAttente(null), null);
  assert.equal(lireCompteurMessagesEnAttente({}), null);
  assert.equal(
    lireCompteurMessagesEnAttente({ open_tickets: null, open_leads: null, agency_waiting_replies: null }),
    null,
  );
  assert.equal(
    lireCompteurMessagesEnAttente({ open_tickets: 2, open_leads: 3, agency_waiting_replies: 4 }),
    9,
  );
  // Une partie absente ne vaut pas zero invente dans le total affiche par
  // l'appelant quand les autres manquent toutes : ici l'agence seule compte.
  assert.equal(
    lireCompteurMessagesEnAttente({ open_tickets: null, open_leads: null, agency_waiting_replies: 5 }),
    5,
  );
  assert.equal(
    lireCompteurMessagesEnAttente({ open_tickets: 1.9, open_leads: "2", agency_waiting_replies: undefined }),
    1,
  );
  assert.equal(
    lireCompteurMessagesEnAttente({ open_tickets: 0, open_leads: 0, agency_waiting_replies: 0 }),
    0,
  );
});

test("inbox unifiee : le canal agence vit dans Messages, charge en dynamique", () => {
  assert.match(inbox, /const AdminAgencyRequests = dynamic\(/);
  assert.match(inbox, /import\("\.\.\/admin-agency-requests"\)/);
  assert.doesNotMatch(agence, /AdminAgencyRequests/);
  assert.match(inbox, /"Demandes"/);
  assert.match(inbox, /"Devis du site"/);
  assert.match(inbox, /"Tickets"/);
  assert.doesNotMatch(inbox, /\["tout", "Tout"/);
  assert.match(inbox, /vueInitiale = "agence"/);
  assert.match(inbox, /titre=\{libelleOnglet\("support"\)\}/);
});

test("inbox unifiee : droits par canal, jamais le canal de l'autre droit", () => {
  assert.match(inbox, /const peutVoirAgence = roleAutorisePermission\(role, "agency\.view"\);/);
  assert.match(inbox, /const peutVoirSupport = roleAutorisePermission\(role, "support\.view"\);/);
  assert.match(inbox, /\{peutVoirAgence \? \(\s*<div hidden=/);
  // Sans support.view, aucune section leads/tickets n'est demandee.
  assert.match(dashboard, /onglet === "support" && !roleAutorisePermission\(role, "support\.view"\)/);
  // L'onglet Messages s'ouvre aussi par agency.view (comptable), le panneau
  // filtrant ensuite par canal.
  assert.match(navigation, /roleAutorisePermission\(role, "support\.view"\) \|\| roleAutorisePermission\(role, "agency\.view"\)/);
});

test("reponse externe assumee : bouton visible avec l'adresse, plus de mailto nu sur le nom", () => {
  assert.equal((inbox.match(/Écrire au client :/g) ?? []).length, 2);
  assert.match(inbox, /Écrire au client : \{devis\.email\}/);
  assert.match(inbox, /Écrire au client : \{ticket\.requester_email\}/);
  assert.doesNotMatch(inbox, /mailto:\$\{ticket\.requester_email\}`\}>\{ticket\.requester_name\}/);
  assert.doesNotMatch(inbox, /<a href=\{`mailto:\$\{devis\.email\}`\}>\{devis\.email\}<\/a>/);
});

test("routage : alerte et recherche agence atterrissent dans Messages, fragments intacts", () => {
  assert.match(dashboard, /naviguerVersOnglet\("support", "agence"\)/);
  // Les fragments des cibles backend restent ouvrables tels quels.
  for (const id of ["support", "billing", "sites", "development", "registre", "agency"]) {
    assert.equal(ongletDepuisFragment(`#${id}`), id);
  }
});

test("compteurs : accueil, badges et raccourcis lisent la meme source libellee", () => {
  assert.match(accueil, /lireCompteurMessagesEnAttente\(/);
  assert.match(accueil, /compter\(messagesEnAttente, "message client en attente", "messages clients en attente"\)/);
  assert.match(navigation, /"message client en attente", "messages clients en attente"/);
  assert.match(accueil, /"facture d’abonnement impayée", "factures d’abonnement impayées"/);
  assert.match(navigation, /"facture d’abonnement impayée", "factures d’abonnement impayées"/);
});

test("accueil : les mesures indisponibles ne comptent plus comme des taches", () => {
  assert.match(accueil, /const lignesIndisponibles: LigneTraitement\[\] = \[\];/);
  assert.match(accueil, /<span className=\{styles\.compteurPanneau\}>\{lignesTraitement\.length\}<\/span>/);
  assert.match(accueil, /Mesures indisponibles/);
  assert.match(accueil, /elles ne sont pas comptées comme des tâches/);
  // Les etats indisponibles partent dans l'autre liste.
  for (const id of ["sites-indisponibles", "operations-indisponibles", "tickets-indisponibles", "demandes-indisponibles"]) {
    const bloc = accueil.slice(accueil.indexOf(`id: "${id}"`) - 200, accueil.indexOf(`id: "${id}"`));
    assert.match(bloc, /lignesIndisponibles\.push\(/, id);
  }
});

test("vocabulaire : un libelle par entree, nav = panneau = acces rapide", () => {
  const parId = new Map(TABS.map((item) => [item.id, item.label]));
  assert.equal(parId.get("support"), "Messages");
  assert.equal(parId.get("billing"), "Factures d'abonnement");
  assert.equal(parId.get("agency"), "Devis et prestations");
  assert.match(inbox, /titre=\{libelleOnglet\("support"\)\}/);
  assert.match(lire("../components/admin/panneau-facturation.tsx"), /titre=\{libelleOnglet\("billing"\)\}/);
  assert.match(agence, /titre=\{libelleOnglet\("agency"\)\}/);
  assert.match(accueil, /<strong>Messages<\/strong>/);
  assert.match(accueil, /<strong>\{libelleOnglet\("billing"\)\}<\/strong>/);
  const guide = lire("../components/admin/guide-centre-controle.tsx");
  for (const titre of ['titre: "Messages"', 'titre: "Factures d\'abonnement"', 'titre: "Devis et prestations"']) {
    assert.ok(guide.includes(titre), titre);
  }
  assert.doesNotMatch(guide, /Messages et demandes|Offres et prix|Argent et factures/);
});

test("Argent par tache : impayees, encaissement, abonnements/forfaits, emettre/souscrire", () => {
  const impayees = billing.indexOf('id="factures-impayees"');
  const preuvesIdx = billing.indexOf("<PanneauPreuvesPaiement");
  const abonnements = billing.indexOf("titre={rechercheEspace");
  const formules = billing.indexOf("<AdminBillingFormules");
  const souscrire = billing.indexOf('titre="Souscrire un espace"');
  assert.ok(impayees > 0 && impayees < preuvesIdx && preuvesIdx < abonnements, "impayees puis encaissement");
  assert.ok(abonnements < formules && formules < souscrire, "abonnements/forfaits puis souscrire");
  // La relance passe toujours par la confirmation existante.
  assert.match(billing, /onClick=\{\(\) => setOperation\(\{ genre: "relancer", facture: f \}\)\}/);
  assert.match(billing, /genre === "relancer"/);
  // Le comptoir cherche dans toute la base, meme lecture que la liste.
  assert.match(preuves, /construireParametresFactures\(\{ page: 1, taille: 50, recherche \}\)/);
});

test("cloche : source assumee et dite, distincte des messages en attente", () => {
  const cloche = lire("../components/admin/centre-notifications.tsx");
  assert.match(cloche, /Alertes non lues/);
  assert.match(cloche, /Il ne compte pas les messages clients en attente/);
});

test("fragments et familles backend : aucun id d'onglet renomme", () => {
  assert.deepEqual(
    TABS.map((item) => item.id).filter((id) => ["support", "billing", "agency", "sites", "development", "registre"].includes(id)),
    ["sites", "development", "support", "billing", "agency", "registre"],
  );
});
