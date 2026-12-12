import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const { placeholderRechercheGlobale } = await import("../lib/admin-search-access.ts");
const { analyserCauseFournisseur } = await import("../components/admin/causes-sites.ts");
const { estSectionFicheVisible, sectionsFicheVisibles } = await import(
  "../components/admin/sections-fiche-site.ts"
);
const { serialiserEtatVueSites, deserialiserEtatVueSites } = await import(
  "../components/admin/etat-vue.ts"
);

const demandes = lire("../components/admin/panneau-demandes.tsx");
const annonces = lire("../components/admin/panneau-annonces.tsx");
const facturationPanneau = lire("../components/admin/panneau-facturation.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const sante = lire("../components/admin/sante-plateforme.tsx");
const activite = lire("../components/admin-activite-clients.tsx");
const rechercheGlobale = lire("../components/admin-recherche.tsx");
const tableauSites = lire("../components/admin/tableau-sites.tsx");
const dashboard = lire("../components/admin-dashboard.tsx");
const guide = lire("../components/admin/guide-centre-controle.tsx");
const listeEspaces = lire("../components/admin/liste-espaces.tsx");
const comptes = lire("../components/admin/comptes-fournisseurs.tsx");
const vitrine = lire("../components/admin-vitrine.tsx");
const tachesSysteme = lire("../components/admin/vue-taches-systeme.tsx");
const editeur = lire("../components/admin/editeur-code.tsx");
const editionSources = lire("../components/admin/edition-sources.tsx");
const developpement = lire("../components/admin/panneau-developpement.tsx");
const billing = lire("../components/admin-billing.tsx");

/* ------------------------------------------------------------------ *
 * G2 — confirmations homogenes : un verbe par perimetre, la boite    *
 * nommant la cible pour archiver, ressaisie pour supprimer.          *
 * ------------------------------------------------------------------ */

test("G2 : archiver une demande ou un ticket passe par la boite nommant la cible", () => {
  assert.match(demandes, /function demanderChangementArchiveDevis\(devis: Lead\)/);
  assert.match(demandes, /titre: archive \? `Archiver la demande de \$\{devis\.name\}/);
  assert.match(demandes, /function demanderChangementArchiveTicket\(ticket: Ticket\)/);
  assert.match(demandes, /titre: archive \? `Archiver le ticket « \$\{ticket\.subject\} »/);
  assert.match(demandes, /onClick=\{\(\) => demanderChangementArchiveDevis\(devis\)\}/);
  assert.match(demandes, /onClick=\{\(\) => demanderChangementArchiveTicket\(ticket\)\}/);
  assert.doesNotMatch(demandes, /void onArchiverDevis\(devis, !/);
  assert.doesNotMatch(demandes, /void onArchiverTicket\(ticket, !/);
});

test("G2 : la suppression d'annonce exige la ressaisie, comme les autres suppressions", () => {
  assert.match(
    annonces,
    /saisieRequise: \{\s*libelle: `Saisissez les 6 derniers caractères de l’identifiant de l’annonce : \$\{annonce\.id\.slice\(-6\)\}`/,
  );
  assert.match(annonces, /valeur: annonce\.id\.slice\(-6\)/);
});

test("G2 : un verbe par perimetre — espace suspendre, site/demande/ticket archiver", () => {
  assert.match(listeEspaces, /Suspendre l’espace/);
  assert.match(demandes, /Archiver la demande/);
  assert.match(demandes, /Archiver le ticket/);
  assert.match(fiche, /Archiver le site/);
  assert.match(tableauSites, /Archiver le site/);
  assert.doesNotMatch(guide, /Suspendre un site/);
  assert.match(guide, /Archiver un site le désactive/);
});

/* ------------------------------------------------------------------ *
 * G3 — un seul tableau d'abonnements en Facturation.                 *
 * ------------------------------------------------------------------ */

test("G3 : le haut du panneau facturation ne monte plus son tableau d'abonnements", () => {
  assert.doesNotMatch(facturationPanneau, /<table/);
  assert.doesNotMatch(facturationPanneau, /Résilier/);
  assert.doesNotMatch(facturationPanneau, /Réactiver/);
  // KPI et notice de perimetre restent, et le tableau complet reste le seul.
  assert.match(facturationPanneau, /libelle="Abonnements actifs"/);
  assert.match(facturationPanneau, /Abonnements et revenu mensuel/);
  assert.match(facturationPanneau, /<AdminBillingPanel/);
});

/* ------------------------------------------------------------------ *
 * G5 — sections de fiche filtrees par les permissions de l'overview. *
 * ------------------------------------------------------------------ */

test("G5 : les sections gardees suivent l'overview, inconnues tant qu'il n'a pas repondu", () => {
  const contexteInconnu = { permissions: undefined, role: "support" };
  assert.equal(estSectionFicheVisible("billing", contexteInconnu), true);
  assert.equal(estSectionFicheVisible("development", contexteInconnu), true);

  const refuse = { support: false, billing: false, security: false, development: false };
  const contexteRefuse = { permissions: refuse, role: "support" };
  assert.equal(estSectionFicheVisible("billing", contexteRefuse), false);
  assert.equal(estSectionFicheVisible("tickets", contexteRefuse), false);
  assert.equal(estSectionFicheVisible("technical", contexteRefuse), false);
  assert.equal(estSectionFicheVisible("development", contexteRefuse), false);
  assert.equal(estSectionFicheVisible("overview", contexteRefuse), true);

  const mixte = { permissions: { billing: true, support: false, security: true, development: false }, role: "support" };
  assert.equal(estSectionFicheVisible("billing", mixte), true);
  assert.equal(estSectionFicheVisible("tickets", mixte), false);
  assert.equal(estSectionFicheVisible("technical", mixte), true);
});

test("G5 : Paiements suit sites.view, Synthese dashboard.view, Boutique le type et sites.view", () => {
  assert.equal(estSectionFicheVisible("paiements", { role: "accounting" }), false);
  assert.equal(estSectionFicheVisible("paiements", { role: "support" }), true);
  assert.equal(estSectionFicheVisible("paiements", { role: "read_only" }), true);
  assert.equal(estSectionFicheVisible("synthese", { role: "accounting" }), true);
  assert.equal(estSectionFicheVisible("boutique", { role: "support", siteType: "boutique" }), true);
  assert.equal(estSectionFicheVisible("boutique", { role: "support", siteType: "vitrine" }), false);
  assert.equal(estSectionFicheVisible("boutique", { role: "accounting", siteType: "boutique" }), false);

  const sections = [
    { id: "overview" },
    { id: "billing" },
    { id: "paiements" },
    { id: "boutique" },
  ];
  assert.deepEqual(
    sectionsFicheVisibles(sections, {
      permissions: { billing: false },
      role: "accounting",
      siteType: "boutique",
    }).map((item) => item.id),
    ["overview"],
  );
});

test("G5 : la fiche filtre sa navigation, compteurs compris, et garde Paiements et Synthese", () => {
  assert.match(fiche, /sectionsFicheVisibles\(SECTIONS, \{/);
  const navigation = fiche.indexOf("sectionsVisibles.map");
  const compteurFactures = fiche.indexOf("libelleCompteurFactures", navigation);
  assert.ok(navigation > 0 && compteurFactures > navigation);
  assert.match(fiche, /Les moyens de paiement ne sont pas accessibles avec votre rôle\./);
  assert.match(fiche, /La synthèse n’est pas accessible avec votre rôle\./);
});

/* ------------------------------------------------------------------ *
 * G6 — placeholders honnetes.                                        *
 * ------------------------------------------------------------------ */

test("G6 : sante plateforme dit partout que recherche et compteurs sont limites a la page", () => {
  assert.match(sante, /page affichée uniquement/);
  assert.match(sante, /Opérationnels \(cette page\)/);
  assert.match(sante, /À corriger \(cette page\)/);
  assert.match(sante, /Indisponibles \(cette page\)/);
  assert.match(sante, /Inconnus \(cette page\)/);
  assert.match(sante, /placeholder="Nom ou adresse \(cette page uniquement\)"/);
  assert.match(sante, /Rechercher un site \(cette page\)/);
});

test("G6 : activite clients aligne ses placeholders sur les champs cherches par mgs", () => {
  assert.match(activite, /placeholder="Nom ou slug de l’espace"/);
  assert.doesNotMatch(activite, /Nom ou identifiant de l’espace/);
  assert.match(activite, /"Nom, e-mail, téléphone, identifiant de commande, article ou statut…"/);
  assert.match(activite, /type === "inscriptions"\s*\n\s*\? "Nom ou e-mail…"/);
  assert.match(activite, /"Acteur, action, ressource, identifiant, article ou commande…"/);
  assert.doesNotMatch(activite, /référence, produit, statut/);
});

test("G6 : le placeholder de recherche globale ne promet que les familles autorisees", () => {
  assert.match(rechercheGlobale, /placeholder=\{placeholderRechercheGlobale\(role\)\}/);
  assert.match(dashboard, /<AdminRecherche role=\{role\}/);
  const support = placeholderRechercheGlobale("support");
  assert.ok(support.includes("un ticket"));
  assert.equal(support.includes("facture"), false);
  const developpeur = placeholderRechercheGlobale("developer");
  assert.ok(developpeur.includes("un site"));
  assert.equal(developpeur.includes("ticket"), false);
  assert.equal(developpeur.includes("facture"), false);
  assert.ok(placeholderRechercheGlobale("owner").includes("une facture"));
  assert.equal(placeholderRechercheGlobale(undefined), "Rechercher…");
  assert.equal(placeholderRechercheGlobale(null), "Rechercher…");
});

/* ------------------------------------------------------------------ *
 * G7 — filtres persistes fideles, effacement d'Etat signale.         *
 * ------------------------------------------------------------------ */

test("G7 : la vue Sites persiste type et liaison, que le compteur compte deja", () => {
  const vue = {
    saisie: "",
    etat: "",
    archive: "actifs",
    type: "vitrine",
    liaison: "non-lie",
    tri: "name",
    sens: "asc",
    taille: 20,
  };
  const brut = JSON.parse(serialiserEtatVueSites(vue));
  assert.equal(brut.type, "vitrine");
  assert.equal(brut.liaison, "non-lie");
  assert.deepEqual(deserialiserEtatVueSites(serialiserEtatVueSites(vue)), vue);
  assert.equal(deserialiserEtatVueSites(JSON.stringify({ ...vue, type: "inconnu" })), null);
  assert.equal(deserialiserEtatVueSites(JSON.stringify({ ...vue, liaison: "oui" })), null);
});

test("G7 : changer de vue signale l'effacement du filtre Etat au lieu de l'effacer en silence", () => {
  assert.match(tableauSites, /mentionEtatEfface/);
  assert.match(tableauSites, /Filtre État effacé par le changement de vue/);
  assert.match(tableauSites, /setMentionEtatEfface\(null\)/);
});

/* ------------------------------------------------------------------ *
 * G8 — aucun window.confirm sur une ecriture serveur.                *
 * ------------------------------------------------------------------ */

test("G8 : comptes fournisseurs, vitrine et repli OpenRouter passent par la boite", () => {
  for (const [nom, source] of [
    ["comptes-fournisseurs", comptes],
    ["admin-vitrine", vitrine],
    ["vue-taches-systeme", tachesSysteme],
  ]) {
    assert.doesNotMatch(source, /window\.confirm\(/, nom);
  }
  assert.match(comptes, /<Confirmation/);
  assert.match(comptes, /Déconnecter votre compte \$\{NOM_FOURNISSEUR\[provider\]\}/);
  assert.match(comptes, /Activer le compte unique de l’entreprise \?/);
  assert.match(vitrine, /confirmer\(\{\s*titre: `Restaurer la version du/);
  assert.match(vitrine, /titre: `Supprimer définitivement « \$\{media\.nom\} » \?`/);
  assert.match(tachesSysteme, /setConfirmationEffacementOuverte\(true\)/);
  assert.match(tachesSysteme, /<Confirmation/);
});

test("G8 : l'editeur confirme ses ecritures serveur par la boite, les pertes locales restent natives justifiees", () => {
  assert.equal(editeur.split("window.confirm(").length - 1, 1);
  assert.match(editeur, /function confirmerPerteBrouillonLocal\(message: string\): boolean/);
  assert.match(editeur, /type ConfirmationServeurEditeur/);
  assert.match(editeur, /execution: \(\) => executerLiaisonDepot\(depot, remplace\)/);
  assert.match(editeur, /execution: \(\) => executerEnregistrement\(message\)/);
  assert.match(editeur, /execution: \(\) => executerEnregistrementLot\(corpsLot\)/);
  assert.match(editeur, /<Confirmation/);
  assert.equal(editionSources.split("window.confirm(").length - 1, 1);
  assert.match(editionSources, /function confirmerPerteBrouillonLocal\(message: string\): boolean/);
});

/* ------------------------------------------------------------------ *
 * G10 — composant de cause unique branche aux quatre endroits.       *
 * ------------------------------------------------------------------ */

test("G10 : analyserCauseFournisseur relit la cause classee sans en inventer", () => {
  const messageLong = "Le jeton Vercel configuré est invalide ou expiré : régénérez-le côté serveur.";
  assert.deepEqual(analyserCauseFournisseur({ code: "JETON_VERCEL_INVALIDE", message: messageLong }), {
    causeCourte: "Jeton Vercel invalide ou expiré",
    titreComplet: messageLong,
    jetonVercelInvalide: true,
  });
  assert.deepEqual(analyserCauseFournisseur({ code: null, message: "Vercel a refuse." }), {
    causeCourte: "Vercel a refuse.",
    titreComplet: null,
    jetonVercelInvalide: false,
  });
  assert.equal(analyserCauseFournisseur(null), null);
  assert.equal(analyserCauseFournisseur(undefined), null);
  assert.equal(analyserCauseFournisseur({ code: null, message: null }), null);
  assert.equal(analyserCauseFournisseur({ code: null, message: "  " }), null);
});

test("G10 : la cause est branchee a la fiche, au Developpement, au Systeme et a l'editeur IA", () => {
  assert.match(fiche, /<CauseFournisseur cause=\{\{ code: null, message: erreurVercelFiche \}\}/);
  assert.match(fiche, /onVoirConnexions=\{\(\) => onNavigate\("development"\)\}/);
  assert.ok(developpement.split("<CauseFournisseur").length - 1 >= 3);
  assert.match(tachesSysteme, /libelleLien="Voir les Comptes fournisseurs"/);
  assert.match(editeur, /libelleLien="Voir la carte Système OpenRouter"/);
  assert.match(editeur, /onOuvrirSysteme/);
  assert.match(fiche, /onOuvrirSysteme=\{\(\) => \{/);
  assert.match(developpement, /onOuvrirSysteme=\{\(\) => \{/);
  assert.match(developpement, /onOuvrirComptesFournisseurs=\{\(fournisseur\) => \{/);
});

/* ------------------------------------------------------------------ *
 * T9 — facture de la recherche globale : epinglee, jamais invisible. *
 * ------------------------------------------------------------------ */

test("T9 : la facture cherchee est epinglee et son absence des impayees est dite", () => {
  assert.match(dashboard, /setFactureRechercheEpinglee\(\{\s*id: resultat\.id,/);
  assert.match(dashboard, /factureEpinglee=\{factureRechercheEpinglee\}/);
  assert.match(facturationPanneau, /Si elle est payée, elle reste/);
  assert.match(facturationPanneau, /factureEpingleeId=/);
  assert.match(billing, /Facture cherchée depuis la recherche globale/);
  assert.match(rechercheGlobale, /Ouvrir la facturation filtrée/);
});

/* ------------------------------------------------------------------ *
 * T10 — l'adresse du menu Options passe par la voie liaison.         *
 * ------------------------------------------------------------------ */

test("T10 : Modifier l'adresse du menu utilise viaLiaison, comme la correction primaire", () => {
  const occurrences = tableauSites.split('champ: "adresse", valeur: site.url ?? "", viaLiaison: true').length - 1;
  assert.equal(occurrences, 2);
  assert.doesNotMatch(
    tableauSites,
    /setEdition\(\{ site, champ: "adresse", valeur: site\.url \?\? "" \}\);/,
  );
});
