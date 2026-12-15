import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { lireCompteurAttenteReponse } from "../components/admin/contrat.ts";
import { propositionsSite } from "../components/admin/liaison-site.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const accueil = lire("../components/admin/accueil.tsx");
const contrat = lire("../components/admin/contrat.ts");
const navigation = lire("../components/admin/navigation-onglets.tsx");
const dashboard = lire("../components/admin-dashboard.tsx");
const demandesAgence = lire("../components/admin-agency-requests.tsx");
const panneauDemandes = lire("../components/admin/panneau-demandes.tsx");
const billing = lire("../components/admin-billing.tsx");
const panneauFacturation = lire("../components/admin/panneau-facturation.tsx");
const ficheClient = lire("../components/admin/fiche-client.tsx");
const panneauClients = lire("../components/admin/panneau-clients.tsx");
const centreNotifications = lire("../components/admin/centre-notifications.tsx");
const cibleAlerte = lire("../components/admin/cible-alerte.ts");
const tableauSites = lire("../components/admin/tableau-sites.tsx");
const liaisonSite = lire("../components/admin/liaison-site.ts");

/* 1. Inbox visible sur l'accueil, compteur backend lu defensivement. */

test("agency_waiting_replies absent ou non numerique : null, jamais un zero invente", () => {
  assert.equal(lireCompteurAttenteReponse(null), null);
  assert.equal(lireCompteurAttenteReponse(undefined), null);
  assert.equal(lireCompteurAttenteReponse({}), null);
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: null }), null);
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: "3" }), null);
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: Number.NaN }), null);
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: -2 }), null);
});

test("agency_waiting_replies present : tronque, zero explicite garde", () => {
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: 3 }), 3);
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: 2.9 }), 2);
  assert.equal(lireCompteurAttenteReponse({ agency_waiting_replies: 0 }), 0);
  assert.match(contrat, /agency_waiting_replies\?: number \| null;/);
});

test("l'accueil pousse la ligne clients en attente vers la file filtree existante", () => {
  assert.match(accueil, /lireCompteurAttenteReponse\(mesures\)/);
  assert.match(accueil, /id: "clients-attente-reponse"/);
  assert.match(accueil, /"client en attente de votre réponse", "clients en attente de votre réponse"/);
  assert.match(accueil, /onOuvrirAttenteReponse \? onOuvrirAttenteReponse\(\) : onNaviguer\("support"\)/);
  assert.match(dashboard, /naviguerVersOnglet\("support", "agence"\)/);
  // Le dashboard incremente le nonce puis navigue : re-cliquer re-filtree.
  assert.match(dashboard, /setDemandeAgenceAttenteNonce\(\(valeur\) => valeur \+ 1\)/);
  assert.match(dashboard, /clientAttendReponseNonce=\{demandeAgenceAttenteNonce\}/);
  // La file agence reapplique le filtre serveur existant, sans nouveau parametre.
  assert.match(demandesAgence, /clientAttendReponseNonce/);
  assert.match(demandesAgence, /clientAttendReponse: true,/);
  assert.match(demandesAgence, /client_attend_reponse: saisies\.clientAttendReponse \? "true" : undefined/);
});

test("les badges Messages et Argent consomment les memes compteurs que l'accueil", () => {
  // Messages : tickets + devis vitrine + demandes d'agence en attente, une
  // seule source (`lireCompteurMessagesEnAttente`) — le badge agence du lot
  // devis compte les devis envoyes, jamais les demandes d'agence en attente.
  assert.match(navigation, /lireCompteurMessagesEnAttente\(mesuresDuRole\)/);
  assert.match(navigation, /compteurs\.support = \{/);
  assert.match(navigation, /"message client en attente", "messages clients en attente"/);
  assert.match(navigation, /compteurs\.agency = \{/);
  assert.match(navigation, /"devis envoyé", "devis envoyés"/);
  // Argent : le total des factures d'abonnement impayees, passe par le
  // tableau de bord depuis la section facturation deja lue.
  assert.match(navigation, /compteurs\.billing = \{/);
  assert.match(navigation, /"facture d’abonnement impayée", "factures d’abonnement impayées"/);
  assert.match(dashboard, /compteursOnglets\(\s*mesures,\s*dashboard\.billing\?\.disponible \? dashboard\.billing\.factures_impayees_pagination\.total : null,\s*role,?\s*\)/);
  // Le badge respecte les droits par canal meme si une mesure arrive mal filtree.
  assert.match(navigation, /agency_waiting_replies: roleAutorisePermission\(role, "agency\.view"\)/);
  assert.match(navigation, /open_tickets: roleAutorisePermission\(role, "support\.view"\) \? mesures\.open_tickets : null,/);
  assert.match(navigation, /compteurFamille\(famille\.membres\)/);
  // Le total du primaire ne reste que si les sous-entrees sont masquees
  // (famille fermee, navigation repliee ou barre mobile fermee) : ouvertes,
  // elles portent seules leurs compteurs, sans double affichage.
  assert.match(navigation, /const sousMasquees =/);
  assert.match(navigation, /const compteurPrimaire = sousMasquees \? compteurFamille\(famille\.membres\) : undefined;/);
  assert.match(dashboard, /navigationRepliee=\{navigationRepliee\}/);
  assert.match(contrat, /\{ label: "Argent", defaut: "billing", membres: \["billing", "agency"\] \}/);
});

/* 2. Messages en premiere action de la carte demande. */

test("Messages avec le client precede les transitions dans la carte", () => {
  const boutonMessages = demandesAgence.indexOf("<MessagesDemandeAdmin demandeId={demande.id}");
  const creerDevis = demandesAgence.indexOf("Créer un devis", boutonMessages);
  const historique = demandesAgence.indexOf("Voir l’historique");
  assert.ok(boutonMessages > 0, "composant messages introuvable");
  assert.ok(boutonMessages < creerDevis, "messages doit precéder Créer un devis");
  assert.ok(boutonMessages < historique, "messages doit precéder l'historique");
  // Un seul montage : le composant n'est pas duplique en bas de carte.
  assert.equal(demandesAgence.match(/<MessagesDemandeAdmin demandeId=/g)?.length, 1);
});

/* 3. Transfert lead sans no-op silencieux, puis demande creee epinglee. */

test("transférer sans espace : desactive, titre et aide visible", () => {
  assert.match(panneauDemandes, /desactive=\{busy \|\| !espacesParDemande\[devis\.id\]\}/);
  assert.match(panneauDemandes, /title=\{espacesParDemande\[devis\.id\] \? undefined : "Choisissez d’abord un espace client actif\."\}/);
  assert.match(panneauDemandes, /"Choisissez d’abord un espace client actif pour pouvoir transférer\."/);
});

test("apres transfert, le request_id du relais epingle la demande agence creee", () => {
  assert.match(dashboard, /typeof resultat\.corps\?\.request_id === "string" \? resultat\.corps\.request_id : null/);
  assert.match(dashboard, /setDemandeAgenceRechercheId\(demandeCreeeId\);/);
  assert.match(dashboard, /naviguerVersOnglet\("support", "agence"\);/);
  assert.match(dashboard, /demandeAgenceRechercheId=\{demandeAgenceRechercheId\}/);
});

/* 4. Créer un devis masque explique. */

test("la raison du devis non creable s'affiche en texte a la place du bouton", () => {
  assert.match(demandesAgence, /function raisonCreationDevis\(demande: Demande\): string \| null/);
  assert.match(demandesAgence, /Créer un devis est indisponible : la formation initiale est incluse\./);
  assert.match(demandesAgence, /Créer un devis est indisponible : la demande est déjà en cours\./);
  assert.match(demandesAgence, /const raisonDevis = raisonCreationDevis\(demande\);/);
  assert.match(demandesAgence, /\) : raisonDevis \? \(\s+<span className="muted">\{raisonDevis\}<\/span>/);
});

/* 5. Argent moins couloir. */

test("la ligne factures de l'accueil ancre sur le panneau des impayees", () => {
  assert.match(accueil, /onVoirFacturesImpayees \? onVoirFacturesImpayees\(\) : onNaviguer\("billing"\)/);
  assert.match(dashboard, /allerSection\("billing", "factures-impayees"\)/);
  assert.match(billing, /id="factures-impayees"/);
});

test("la recherche globale amorce la recherche serveur des impayees", () => {
  assert.match(panneauFacturation, /rechercheFacturesEpinglee=\{factureEpinglee\?\.numero \?\? null\}/);
  assert.match(billing, /rechercheFacturesEpinglee\?: string \| null;/);
  assert.match(billing, /useState\(rechercheFacturesEpinglee \?\? ""\)/);
  assert.match(billing, /setSaisieFactures\(rechercheFacturesEpinglee\);/);
  // Le debounce existant transforme la saisie en factures_q serveur.
  assert.match(billing, /construireParametresFactures\(\{ page, taille, recherche: rechercheNormalisee \}\)/);
});

test("relancer une facture demande confirmation comme marquer payee", () => {
  assert.match(billing, /\{ genre: "relancer"; facture: Facture \}/);
  assert.match(billing, /relancer: \{\s+titre: "Relancer le paiement d’une facture",/);
  assert.match(billing, /onClick=\{\(\) => setOperation\(\{ genre: "relancer", facture: f \}\)\}/);
  assert.match(billing, /if \(operation\.genre === "relancer"\) \{\s+await relancerFacture\(operation\.facture\);\s+\}/);
  assert.match(billing, /Relancer la facture « \$\{operation\.facture\.number\} » \?/);
  // Le handler step-up reste l'unique envoi, derriere la confirmation.
  assert.equal((billing.match(/construireUrlRelanceFacture\(facture\.id\)/g) ?? []).length, 1);
});

test("le selecteur du comptoir cherche dans toutes les impayees, pas seulement la page", () => {
  assert.match(billing, /<PanneauPreuvesPaiement peutGerer=\{peutGerer\} facturesImpayees=\{factures\} \/>/);
  const preuves = lire("../components/admin-preuves-paiement.tsx");
  // Meme lecture que la liste des impayees : `factures_q` via le patron
  // partage `construireParametresFactures`, aucun nouvel endpoint.
  assert.match(preuves, /construireParametresFactures\(\{ page: 1, taille: 50, recherche \}\)/);
  assert.match(preuves, /corps\?\.billing\?\.factures_impayees/);
  assert.match(preuves, /facturesComptoir\.map/);
  assert.match(preuves, /Rechercher une facture impayée pour le comptoir/);
});

/* 6. Fiche client actionnable. */

test("l'e-mail de la fiche est un lien mailto", () => {
  assert.match(ficheClient, /href=\{`mailto:\$\{utilisateur\.email\.trim\(\)\}`\}/);
});

test("demarches et tickets de la fiche ouvrent leur dossier via le dashboard", () => {
  assert.match(ficheClient, /onOuvrirDossier\?: \(famille: "devis" \| "tickets", id: string\) => void;/);
  assert.match(ficheClient, /onOuvrir=\{onOuvrirDossier \? \(id\) => onOuvrirDossier\("devis", id\) : undefined\}/);
  assert.match(ficheClient, /onOuvrir=\{onOuvrirDossier \? \(id\) => onOuvrirDossier\("tickets", id\) : undefined\}/);
  assert.match(ficheClient, /ligne\.id && onOuvrir \? \(/);
  assert.match(panneauClients, /onOuvrirDossier=\{onOuvrirDossier\}/);
  assert.match(dashboard, /<PanneauClients clientCible=\{clientCible\} onOuvrirDossier=\{ouvrirDossier\} relecture=\{relecturePanneau\} \/>/);
});

/* 7. Alertes precises. */

test("l'alerte deploiement en echec vise la section development de la fiche site", () => {
  // Cle reelle cote mgs (`deployment:<siteId>:...`) lue dans centre-notifications.
  assert.match(centreNotifications, /alerte\.key\.startsWith\("deployment:"\)/);
  assert.match(centreNotifications, /section: "development" as const/);
  assert.match(cibleAlerte, /section\?: "development";/);
  assert.match(dashboard, /setSectionSiteRecherche\(cible\.section \?\? null\);/);
  assert.match(dashboard, /sectionSiteRecherche=\{sectionSiteRecherche\}/);
  assert.match(tableauSites, /sectionSiteRecherche = null,/);
  assert.match(tableauSites, /setSectionFicheDemandee\(sectionSiteRecherche\);/);
  assert.match(tableauSites, /sectionInitiale=\{sectionFicheDemandee\}/);
});

test("la ligne operations echouees passe par le patron filtrerSitesEtOuvrir", () => {
  assert.match(accueil, /id: "operations-echouees"/);
  assert.match(accueil, /onFiltrerSites \? onFiltrerSites\(""\) : onNaviguer\("sites"\)/);
  // Aucun etat serveur « operations echouees » n'existe (enum mgs des
  // sites_statut) : en inventer un serait refuse 400. Le patron reapplique
  // la remise a zero recherche/archives de filtrerSitesEtOuvrir.
  assert.match(dashboard, /function filtrerSitesEtOuvrir\(etat: string\)/);
});

test("un site en erreur de deploiement propose Redéployer en liste", () => {
  const site = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Site test",
    tenant: { name: "Client test", slug: "client-test" },
    url: "https://www.client-test.com",
    site_type: "vitrine",
    domain_expires_at: null,
    archived_at: null,
    public_access_disabled: false,
    public_access_verified: false,
    last_seen_at: null,
    template_version: "1",
    joignable: "joignable",
    actif: true,
    deploiement: {
      github_repository: "philiusdev/site-test",
      vercel_project_id: "prj_abc123",
      statut: "error",
      updated_at: null,
    },
  };
  assert.deepEqual(propositionsSite(site), [{ kind: "redeployer", libelle: "Redéployer" }]);
  // Sans projet Vercel, l'erreur ne suffit pas : la reprise (deployer) prime.
  const sansProjet = {
    ...site,
    deploiement: { github_repository: "philiusdev/site-test", vercel_project_id: null, statut: "error", updated_at: null },
  };
  assert.equal(propositionsSite(sansProjet).some((p) => p.kind === "redeployer"), false);
  assert.match(liaisonSite, /site\.deploiement\?\.statut === "error"/);
});

/* 8. Cloche qui se resorbe a l'ouverture. */

test("ouvrir une notification la marque comme lue, en silencieux", () => {
  assert.match(centreNotifications, /async function marquerLuSilencieux\(key: string\)/);
  assert.match(centreNotifications, /if \(!notification\.read_at\) void marquerLuSilencieux\(notification\.key\);/);
  // Meme contrat PATCH que marquerLu, relais console existant.
  const debut = centreNotifications.indexOf("async function marquerLuSilencieux");
  const bloc = centreNotifications.slice(debut, centreNotifications.indexOf("async function activerBureau", debut));
  assert.match(bloc, /method: "PATCH",[\s\S]{0,200}body: JSON\.stringify\(\{ keys: \[key\] \}\)/);
  assert.doesNotMatch(bloc, /setErreur|setOperation/);
});

/* 9. Vocabulaire facturation. */

test("les libelles de formule disent Forfait dans la facturation, textes seuls", () => {
  assert.match(billing, /titre: "Forfait",/);
  assert.match(billing, />Aucun forfait<\/span>/);
  assert.match(billing, /<label htmlFor="billing-plan">Forfait<\/label>/);
  assert.match(billing, /<label htmlFor="invoice-plan">Forfait facturé<\/label>/);
  assert.match(billing, /Ce forfait n’est plus au catalogue\. Choisissez un forfait actif\./);
  assert.match(billing, /Choisissez un espace et un forfait\."/);
  assert.match(billing, /Choisissez un espace et un forfait à facturer\."/);
  assert.doesNotMatch(billing, />Offre<|>Offre facturée<|titre: "Offre",|>Aucune offre<\/span>/);
});
