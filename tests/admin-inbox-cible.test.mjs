import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { lireCibleAlerte } from "../components/admin/cible-alerte.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const dashboard = lire("../components/admin-dashboard.tsx");
const panneauClients = lire("../components/admin/panneau-clients.tsx");
const demandes = lire("../components/admin-agency-requests.tsx");
const messages = lire("../components/admin-agency-messages.tsx");

test("routage : agency-request et client sont des cibles validees, l'inconnue retombe sur l'onglet", () => {
  assert.equal(lireCibleAlerte({ famille: "agency-request", id: "abc123" }).famille, "agency-request");
  assert.equal(lireCibleAlerte({ famille: "client", id: "abc123" }).famille, "client");
  // Familles historiques inchangees.
  assert.equal(lireCibleAlerte({ famille: "ticket", id: "abc123" }).famille, "ticket");
  assert.equal(lireCibleAlerte({ famille: "demande", id: "abc123" }).famille, "demande");
  // Inconnue ou absente : undefined, donc le centre retombe sur onNavigate(tab).
  assert.equal(lireCibleAlerte({ famille: "facture", id: "abc123" }), undefined);
  assert.equal(lireCibleAlerte(undefined), undefined);
});

test("routage : agency-request ouvre Messages, canal agence, sur la demande epinglee", () => {
  assert.match(dashboard, /cible\.famille === "agency-request"/);
  assert.match(dashboard, /setDemandeAgenceRechercheId\(cible\.id\)/);
  assert.match(dashboard, /naviguerVersOnglet\("support", "agence"\)/);
  // Meme mecanisme que la recherche globale : aucune seconde voie. La
  // demande epinglee est passee a l'inbox, plus au panneau « Mon agence ».
  assert.match(dashboard, /demandeAgenceRechercheId=\{demandeAgenceRechercheId\}/);
  const panneauDemandes = lire("../components/admin/panneau-demandes.tsx");
  assert.match(panneauDemandes, /demandeRechercheId=\{demandeAgenceRechercheId\}/);
});

test("routage : client ouvre la fiche de l'utilisateur vise, pas un onglet vague", () => {
  assert.match(dashboard, /cible\.famille === "client"/);
  assert.match(dashboard, /setClientCible\(\{ userId: cible\.id, libelle: cible\.libelle \}\)/);
  assert.match(dashboard, /naviguerVersOnglet\("clients"\)/);
  assert.match(dashboard, /<PanneauClients clientCible=\{clientCible\} onOuvrirDossier=\{ouvrirDossier\} \/>/);
  assert.match(panneauClients, /setFicheClient\(\{ userId: clientCible\.userId, libelle: clientCible\.libelle \}\)/);
});

test("routage : la demande epinglee ouvre son fil de messages pret a repondre", () => {
  assert.match(demandes, /ouvertAuMontage=\{demandeRechercheId === demande\.id\}/);
  assert.match(messages, /ouvertAuMontage = false/);
  assert.match(messages, /if \(ouvertAuMontage && !ouvertAuMontagePrecedent\) \{\s*setOuvertAuMontagePrecedent\(true\);\s*setOuvert\(true\);/);
  assert.match(messages, /window\.setTimeout\(\(\) => void charger\(\), 0\)/);
});

test("file a repondre : le filtre part au serveur avec le parametre exact", () => {
  assert.match(demandes, /client_attend_reponse: saisies\.clientAttendReponse \? "true" : undefined/);
  assert.match(demandes, /if \(filtres\.client_attend_reponse\) parametres\.set\("client_attend_reponse", "true"\)/);
  assert.match(demandes, /Client en attente de réponse/);
  // Aucun nouvel endpoint : la liste reste lue sur URL_DEMANDES existante.
  assert.match(demandes, /const URL_DEMANDES = "\/api\/admin\/agency\/requests";/);
  assert.doesNotMatch(demandes, /client-attente|attente-reponse|en-attente-de-reponse/);
});

test("file a repondre : badge et compteur seulement quand le backend envoie le champ", () => {
  assert.match(demandes, /typeof ligne\.client_attend_reponse === "boolean" \? ligne\.client_attend_reponse : undefined/);
  assert.match(demandes, /demande\.client_attend_reponse === true \? <Badge ton="orange">En attente de votre réponse<\/Badge>/);
  assert.match(demandes, /demande\.client_attend_reponse === true/);
  assert.match(demandes, /enAttenteReponse\.length \?/);
});
