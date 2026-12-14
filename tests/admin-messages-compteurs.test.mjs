import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const panneau = lire("../components/admin/panneau-demandes.tsx");
const accueil = lire("../components/admin/accueil.tsx");
const messages = lire("../components/admin-agency-messages.tsx");
const demandes = lire("../components/admin-agency-requests.tsx");
const dashboard = lire("../components/admin-dashboard.tsx");

test("L1 : les pastilles devis/tickets affichent les mesures en attente non filtrees, pas les totaux filtres", () => {
  assert.match(panneau, /`Devis vitrine \(\$\{openLeads\} en attente\)`/);
  assert.match(panneau, /`Tickets \(\$\{openTickets\} en attente\)`/);
  assert.doesNotMatch(panneau, /\["demandes", "Devis vitrine", chargement \? undefined : devisPagination\.total\]/);
  assert.doesNotMatch(panneau, /\["tickets", "Tickets", chargement \? undefined : ticketsPagination\.total\]/);
  // Le total filtre reste dans ResumeFile seul, pour chaque file support.
  assert.match(panneau, /total=\{devisPagination\.total\}/);
  assert.match(panneau, /total=\{ticketsPagination\.total\}/);
  assert.match(panneau, /<ResumeFile/);
});

test("L6 : l'accueil filtre open_leads/open_tickets par support.view comme la navigation (mesuresDuRole)", () => {
  assert.match(accueil, /const mesuresDuRole = mesures\s*\n?\s*\? \{/);
  assert.match(accueil, /open_tickets: voirSupport \? mesures\.open_tickets : null,/);
  assert.match(accueil, /open_leads: voirSupport \? mesures\.open_leads : null,/);
  assert.match(accueil, /agency_waiting_replies: voirAgence \? mesures\.agency_waiting_replies : null,/);
  // Source unique du badge, mesures filtrees par role : meme appel que la navigation.
  assert.match(accueil, /lireCompteurMessagesEnAttente\(mesuresDuRole\)/);
  assert.doesNotMatch(accueil, /mesures && !voirAgence \? \{ \.\.\.mesures, agency_waiting_replies: null \} : mesures/);
});

test("L3 : devis/tickets non traites sur l'accueil et le panneau, plus de promesse de reponse sur les compteurs ouverts", () => {
  assert.match(accueil, /"ticket non traité", "tickets non traités"/);
  assert.match(accueil, /"demande non traitée", "demandes non traitées"/);
  assert.doesNotMatch(accueil, /Des personnes attendent une réponse\./);
  assert.doesNotMatch(accueil, /Des personnes attendent une première réponse\./);
  assert.match(panneau, /compter\(openLeads, "non traitée", "non traitées"\)/);
  assert.match(panneau, /compter\(openTickets, "non traité", "non traités"\)/);
  // Le compteur agence, lui, reste sensible a la lecture : son libelle ne bouge pas.
  assert.match(panneau, /libelle="Clients en attente de réponse"/);
});

test("L2 : lecture et envoi dans le fil remontent au parent, qui relance sa file puis les metriques du dashboard", () => {
  assert.match(messages, /onMessagesActualises\?: \(\) => void;/);
  const blocCharger = messages.slice(
    messages.indexOf("const charger = useCallback"),
    messages.indexOf("// Ouverture directe"),
  );
  assert.match(blocCharger, /setMessages\(resultat\);/);
  assert.match(blocCharger, /refOnMessagesActualises\.current\?\.\(\);/);
  assert.ok(
    blocCharger.indexOf("setMessages(resultat);") < blocCharger.indexOf("refOnMessagesActualises.current?.();"),
    "le parent est prevenu apres la lecture reussie, pas avant",
  );
  // Le callback passe par une ref : l'identite neuve a chaque rendu du parent
  // ne doit pas redeclencher l'effet d'ouverture epinglee (charger stable).
  assert.match(messages, /const refOnMessagesActualises = useRef\(onMessagesActualises\);/);
  assert.match(messages, /refOnMessagesActualises\.current = onMessagesActualises;/);

  const blocEnvoyer = messages.slice(
    messages.indexOf("async function envoyer"),
    messages.indexOf("const idErreur"),
  );
  assert.match(blocEnvoyer, /setMessages\(\(precedents\) => \[\.\.\.\(precedents \?\? \[\]\), message\]\);/);
  assert.match(blocEnvoyer, /refOnMessagesActualises\.current\?\.\(\);/);
  assert.ok(
    blocEnvoyer.indexOf("setMessages((precedents)") < blocEnvoyer.indexOf("refOnMessagesActualises.current?.();"),
    "le parent est prevenu apres l'envoi confirme, pas avant",
  );

  // Parent direct : meme patron que les statuts (setRelance), puis relais metriques.
  assert.match(demandes, /onMessagesActualises\?: \(\) => void;/);
  assert.match(demandes, /function relancerApresMessages\(\) \{\s*setRelance\(\(actuel\) => actuel \+ 1\);\s*onMessagesActualises\?\.\(\);\s*\}/);
  assert.match(demandes, /onMessagesActualises=\{relancerApresMessages\}/);
  // Panneau puis dashboard : la relecture des metriques qui portent le badge.
  assert.match(panneau, /onMessagesActualises\?: \(\) => void;/);
  assert.match(panneau, /onMessagesActualises=\{onMessagesActualises\}/);
  assert.match(dashboard, /onMessagesActualises=\{\(\) => void lire\(\["metrics"\]\)\}/);
});

test("L2 : le clic sur une ligne en attente de reponse ouvre son fil (ouvertAuMontage derive de la selection)", () => {
  assert.match(
    demandes,
    /ouvertAuMontage=\{demandeRechercheId === demande\.id \|\| \(demande\.client_attend_reponse === true && demande\.id === selectionIdEffective\)\}/,
  );
});
