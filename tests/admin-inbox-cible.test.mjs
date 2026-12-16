import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { lireCibleAlerte } from "../components/admin/cible-alerte.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const dashboard = lire("../components/admin-dashboard.tsx");
const panneauClients = lire("../components/admin/panneau-clients.tsx");
const demandes = lire("../components/admin-agency-requests.tsx");
const messages = lire("../components/admin-agency-messages.tsx");

test("routage : agency-request, client et facture sont des cibles validees, l'inconnue retombe sur l'onglet", () => {
  assert.equal(lireCibleAlerte({ famille: "agency-request", id: "abc123" }).famille, "agency-request");
  assert.equal(lireCibleAlerte({ famille: "client", id: "abc123" }).famille, "client");
  // Familles historiques inchangees.
  assert.equal(lireCibleAlerte({ famille: "ticket", id: "abc123" }).famille, "ticket");
  assert.equal(lireCibleAlerte({ famille: "demande", id: "abc123" }).famille, "demande");
  assert.equal(lireCibleAlerte({ famille: "facture", id: "abc123" }).famille, "facture");
  // Inconnue ou absente : undefined, donc le centre retombe sur onNavigate(tab).
  assert.equal(lireCibleAlerte({ famille: "inconnue", id: "abc123" }), undefined);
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
  assert.match(dashboard, /<PanneauClients clientCible=\{clientCible\} onOuvrirDossier=\{ouvrirDossier\} relecture=\{relecturePanneau\} \/>/);
  assert.match(panneauClients, /setFicheClient\(\{ userId: clientCible\.userId, libelle: clientCible\.libelle \}\)/);
});

test("routage : facture ouvre Argent ancre sur les impayees, facture epinglee par id", () => {
  assert.match(dashboard, /cible\.famille === "facture"/);
  assert.match(dashboard, /setFactureRechercheEpinglee\(\{ id: cible\.id, numero: cible\.libelle \}\)/);
  assert.match(dashboard, /allerSection\("billing", "factures-impayees"\)/);
  // Meme epinglage que la recherche globale : l'id signale la ligne dans la
  // page, le numero eventuel amorce la recherche serveur des impayees.
  assert.match(dashboard, /factureEpinglee=\{factureRechercheEpinglee\}/);
  const panneauFacturation = lire("../components/admin/panneau-facturation.tsx");
  assert.match(panneauFacturation, /factureEpingleeId=\{factureEpinglee\?\.id \?\? null\}/);
  assert.match(panneauFacturation, /rechercheFacturesEpinglee=\{factureEpinglee\?\.numero \?\? null\}/);
  // Sans numero (contrat alerte = id seul) : la recherche vide est dite, rien
  // n'est amorce sur un numero invente.
  assert.match(panneauFacturation, /l’alerte ne porte pas son numéro/);
  // Aucun nouvel endpoint dans la branche : ni fetch, ni route de resolution.
  const branche = dashboard.slice(
    dashboard.indexOf('cible.famille === "facture"'),
    dashboard.indexOf("ouvrirDossier(cible.famille"),
  );
  assert.doesNotMatch(branche, /fetch\(|facturation\/factures\/|factures_q/);
});

test("routage : la demande epinglee ouvre son fil de messages pret a repondre", () => {
  assert.match(demandes, /ouvertAuMontage=\{demandeRechercheId === demande\.id \|\| \(demande\.client_attend_reponse === true && demande\.id === selectionIdEffective\)\}/);
  assert.match(messages, /ouvertAuMontage = false/);
  // Refonte inline : plus d'etat de tiroir. Le fil se charge quand la
  // conversation devient active OU quand elle arrive epinglee — meme
  // condition d'ouverture qu'avant, exprimee sur `actif || ouvertAuMontage`,
  // toujours hors de la passe de rendu.
  assert.match(messages, /const doitCharger = actif \|\| ouvertAuMontage;/);
  assert.match(messages, /if \(!doitCharger \|\| chargeFaite\.current\) return;/);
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
  // Refonte : l'attente de reponse ne se repete plus en badge dans l'en-tete
  // du fil (un seul statut y figure) ; elle reste portee par le badge de la
  // ligne de conversation, sous la meme condition backend, sans chiffre.
  assert.match(demandes, /stylesChat\.badgeNonLu[\s\S]*?En attente de votre réponse/);
  // Meme badge sur les canaux devis/tickets, sur leurs statuts existants
  // (devis nouveau, ticket ouvert, hors archives) : aucun compteur nouveau.
  const panneau = lire("../components/admin/panneau-demandes.tsx");
  assert.match(panneau, /stylesMessagerie\.badgeNonLu/);
  assert.match(panneau, /enAttenteReponse=\{devis\.status === "nouveau" && !devis\.archived_at\}/);
  assert.match(panneau, /enAttenteReponse=\{ticket\.status === "ouvert" && !ticket\.archived_at\}/);
  assert.doesNotMatch(demandes, /demande\.client_attend_reponse === true \? <Badge ton="orange">En attente de votre réponse<\/Badge>/);
  assert.match(demandes, /demande\.client_attend_reponse === true/);
  assert.match(demandes, /enAttenteReponse\.length \?/);
});
