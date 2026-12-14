import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Coherence des statuts et des libelles (audit T1-T10, G1, G9, C1-C5).
 *
 * Un seul traducteur de statut de deploiement, un seul verdict de
 * disponibilite, des maps de facture separees et jamais un code brut a
 * l'ecran. Les modules purs sont importes ; les ecrans tsx sont lus en
 * source, comme le reste de la suite admin.
 */

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const { libelleStatutDeploiement, statutLisible } = await import("../components/admin/integrations.ts");
const { libellesActiviteSite } = await import("../components/admin/causes-sites.ts");
const { libelleRoleEspace, libellePrefixeResponsable } = await import("../lib/espaces-libelles.ts");
const { nonRenseigneAccorde } = await import("../components/admin/console-pro.ts");

const integrations = lire("../components/admin/integrations.ts");
const contrat = lire("../components/admin/contrat.ts");
const affichage = lire("../components/admin/affichage.tsx");
const tableau = lire("../components/admin/tableau-sites.tsx");
const ficheSite = lire("../components/admin/fiche-site.tsx");
const editeur = lire("../components/admin/editeur-code.tsx");
const billing = lire("../components/admin-billing.tsx");
const panneauFacturation = lire("../components/admin/panneau-facturation.tsx");
const devis = lire("../components/admin-agency-devis.tsx");
const preuves = lire("../components/admin-preuves-paiement.tsx");
const ficheClient = lire("../components/admin/fiche-client.tsx");
const activiteClients = lire("../components/admin-activite-clients.tsx");
const bandeau = lire("../components/admin/bandeau-mesures.tsx");
const accueil = lire("../components/admin/accueil.tsx");
const causes = lire("../components/admin/causes-sites.ts");
const developpement = lire("../components/admin/panneau-developpement.tsx");

/* ------------------------------------------------------------------ *
 * T1 : un seul traducteur de statut de deploiement.                  *
 * ------------------------------------------------------------------ */

test("traducteur deploiement : les six etats connus, casse indifferente", () => {
  assert.equal(libelleStatutDeploiement("queued"), "En file d’attente");
  assert.equal(libelleStatutDeploiement("QUEUED"), "En file d’attente");
  assert.equal(libelleStatutDeploiement("building"), "En construction");
  assert.equal(libelleStatutDeploiement("BUILDING"), "En construction");
  assert.equal(libelleStatutDeploiement("initializing"), "Initialisation");
  assert.equal(libelleStatutDeploiement("ready"), "Prêt");
  assert.equal(libelleStatutDeploiement("READY"), "Prêt");
  assert.equal(libelleStatutDeploiement("error"), "Échec du déploiement");
  assert.equal(libelleStatutDeploiement("ERROR"), "Échec du déploiement");
  assert.equal(libelleStatutDeploiement("canceled"), "Annulé");
  assert.equal(libelleStatutDeploiement("CANCELED"), "Annulé");
});

test("traducteur deploiement : inconnu, vide ou null rendent une phrase, jamais le code", () => {
  for (const valeur of ["bizarre", "etat_nouveau_cote_serveur", "", "   ", null, undefined]) {
    assert.equal(libelleStatutDeploiement(valeur), "État à vérifier");
  }
  // Le nom historique delegue au meme traducteur (panneau Developpement).
  assert.equal(statutLisible("building"), "En construction");
  assert.equal(statutLisible("inconnu-technique"), "État à vérifier");
});

test("traducteur deploiement : la liste, la fiche et l'editeur l'importent, sans map locale", () => {
  assert.match(tableau, /import \{ libelleStatutDeploiement \} from "\.\/integrations";/);
  assert.match(tableau, /libelleStatutDeploiement\(statut\)/);
  assert.match(ficheSite, /libelleStatutDeploiement\(detail\.development\.deployment_status\)/);
  assert.match(editeur, /import \{ libelleStatutDeploiement \} from "\.\/integrations";/);
  assert.doesNotMatch(ficheSite, /LIBELLE_ETAT_DEPLOIEMENT/);
  assert.doesNotMatch(editeur, /Aperçu prêt|Compilation Vercel en cours|Vercel · \$\{statut\}/);
  assert.doesNotMatch(integrations, /\?\? status;/);
});

test("type liste : building et canceled font partie du statut de deploiement", () => {
  assert.match(contrat, /statut: "queued" \| "building" \| "ready" \| "error" \| "canceled" \| null;/);
  assert.match(tableau, /statut: "queued" \| "building" \| "ready" \| "error" \| "canceled" \| null,/);
});

/* ------------------------------------------------------------------ *
 * T2 : disponibilite (verdict) et activite (colonne), sans « visite ». *
 * ------------------------------------------------------------------ */

test("verdict : le badge ne juge que la disponibilite au dernier test", () => {
  assert.match(affichage, /if \(site\.joignable === "injoignable"\) return <Badge ton="rouge">Ne répond pas<\/Badge>;/);
  assert.match(affichage, /return <Badge ton="vert">En service<\/Badge>;/);
  assert.doesNotMatch(affichage, /Sans visite/);
});

test("activite : nommee par le signal mesure, actif ou non", () => {
  assert.deepEqual(libellesActiviteSite(false, null), {
    titre: "Aucun appel authentifié",
    sousTexte: "Seuls les appels authentifiés sont comptés ici",
    prefixeDate: null,
  });
  assert.deepEqual(libellesActiviteSite(false, "2026-12-01T10:00:00.000Z"), {
    titre: "Sans activité",
    sousTexte: null,
    prefixeDate: "Dernier appel authentifié —",
  });
  assert.deepEqual(libellesActiviteSite(true, "2026-12-12T10:00:00.000Z"), {
    titre: "Activité récente",
    sousTexte: null,
    prefixeDate: "Dernier appel authentifié —",
  });
  assert.match(tableau, /Dernier appel\s*<span className=\{styles\.flecheTri\}/);
  // La liste est une grille de cartes : le signal complet est nomme dans
  // l'aria-label de la ligne d'activite de chaque carte, pas en data-label.
  assert.match(tableau, /aria-label=\{`Dernier appel authentifié : \$\{activite\.titre\}`\}/);
});

test("grep-bannis : le mot visite a disparu des badges, filtres et libelles chiffres", () => {
  assert.doesNotMatch(affichage, /Sans visite/);
  assert.doesNotMatch(contrat, /\{ valeur: "sans-visite", libelle: "Sans visite" \}/);
  assert.doesNotMatch(bandeau, /Sites sans visite/);
  assert.doesNotMatch(accueil, /sans visite récente/);
  assert.doesNotMatch(causes, /"Les visites publiques ne sont pas comptées ici"/);
  assert.doesNotMatch(tableau, />Sans visite<|"Sans visite"/);
});

test("KPI liste : le compteur joignable seul est nomme honnetement", () => {
  assert.match(tableau, /"Joignables au dernier test · sur cette page"/);
  assert.doesNotMatch(tableau, /"En service · sur cette page"/);
});

/* ------------------------------------------------------------------ *
 * T3 : fiche site, un seul badge d'etat.                             *
 * ------------------------------------------------------------------ */

test("fiche site : l'en-tete rend le badge partage, sans formulation locale dupliquee", () => {
  assert.match(ficheSite, /\{site \? etatSiteBadge\(site\) : null\}/);
  assert.doesNotMatch(ficheSite, /statutVisuel|tonStatutVisuel/);
  // Meme fait dit une fois : plus de ligne « Etat du site » ni « Sante mesuree ».
  assert.doesNotMatch(ficheSite, /<dt>État du site<\/dt>/);
  assert.doesNotMatch(ficheSite, /<dt>Santé mesurée<\/dt>/);
  // L'espace et l'appel authentifie restent affiches, libelles comme tels.
  assert.match(ficheSite, /<dt>État de l’espace<\/dt>/);
  assert.match(ficheSite, /<dt>Dernier appel authentifié<\/dt>/);
});

test("statut d'espace inconnu : repli defensif « Statut à vérifier », jamais un etat devine", () => {
  assert.match(affichage, /libelle === "Suspendu"[\s\S]*?: <Badge>\{libelle\}<\/Badge>/);
  assert.match(affichage, /return "Statut à vérifier";/);
  assert.match(ficheSite, /libelleStatutEspace\(detail\.tenant\?\.status\)/);
});

/* ------------------------------------------------------------------ *
 * T5 : abonnement, facture d'abonnement, facture de prestation.      *
 * ------------------------------------------------------------------ */

test("factures : deux maps separees, abonnement delegue au contrat partage", () => {
  assert.match(billing, /LIBELLES_FACTURE_ABONNEMENT/);
  assert.match(billing, /draft: "Brouillon"/);
  assert.match(billing, /open: "Impayée"/);
  assert.match(billing, /paid: "Payée"/);
  assert.match(billing, /void: "Annulée"/);
  assert.match(billing, /uncollectible: "Irrécouvrable"/);
  assert.match(billing, /LIBELLES_FACTURE_PRESTATION/);
  assert.match(billing, /emise: "Émise"/);
  assert.match(billing, /payee: "Payée"/);
  assert.match(billing, /annulee: "Annulée"/);
  assert.match(billing, /decrireStatutAbonnement\(a\.status\)/);
  // Le panneau facturation ne double plus le tableau des abonnements (lot
  // coherence-parcours) : la map abonnement vit dans le panneau billing seul.
  assert.doesNotMatch(panneauFacturation, /decrireStatutAbonnement\(abonnement\.status\)/);
  assert.doesNotMatch(billing, /export const LIBELLES:/);
  assert.doesNotMatch(billing, /LIBELLES\[facture\.status\]|LIBELLES\[a\.status\]|LIBELLES\[f\.status\]/);
});

test("factures : jamais le code brut en repli, fiche site et fiche client comprises", () => {
  assert.match(billing, /"Statut à vérifier"/);
  assert.doesNotMatch(billing, /\?\? facture\.status|\?\? a\.status|\?\? f\.status/);
  assert.match(ficheSite, /libelleFactureAbonnement\(invoice\.status\)/);
  assert.doesNotMatch(ficheSite, /invoice\.status\}/);
  assert.match(devis, /libelleFacturePrestation\(factureEmise\.status\)/);
  assert.doesNotMatch(ficheClient, /\{entree\.statut\}|\{texteOuNonRenseigne\(achat\.statut\)\}|\{texteOuNonRenseigne\(ligne\.status\)\}/);
});

test("factures : le type prefixe la ou les deux coexistent", () => {
  assert.match(billing, /titre="Factures d’abonnement impayées"/);
  assert.match(ficheSite, /Facture d’abonnement · \{invoice\.amount\}/);
  assert.match(devis, /Facture de prestation <strong>/);
  assert.match(preuves, /"Facture de prestation"/);
  assert.match(preuves, /"Facture d’abonnement"/);
  assert.match(preuves, /· Facture de prestation/);
  assert.match(preuves, /· Facture d’abonnement/);
});

/* ------------------------------------------------------------------ *
 * T6 : Espace client / Site / Client / Boutique.                     *
 * ------------------------------------------------------------------ */

test("role d'espace : une seule map, Membre pour le role, Client pour la personne", () => {
  assert.equal(libelleRoleEspace("membre"), "Membre");
  assert.equal(libelleRoleEspace("customer"), "Membre");
  assert.equal(libelleRoleEspace("proprietaire"), "Propriétaire");
  assert.equal(libelleRoleEspace("admin"), "Administrateur");
  assert.equal(libelleRoleEspace("inconnu"), null);
  assert.equal(libelleRoleEspace(null), null);
  assert.equal(libellePrefixeResponsable("membre"), "Premier membre rattaché");
});

test("tenant absent : « Espace client inconnu » partout ou le repli est produit", () => {
  assert.doesNotMatch(tableau, /\?\? "Client"/);
  assert.match(tableau, /\?\? "Espace client inconnu"/);
  assert.doesNotMatch(developpement, /Client non renseigné/);
  assert.match(developpement, /Espace client inconnu/);
  assert.match(ficheSite, /\?\? "Espace client inconnu"/);
  assert.doesNotMatch(ficheSite, /\?\? "Espace client"|\?\? "Espace inconnu"/);
});

test("recherche Activite : libelle et placeholder sur le meme concept, espace", () => {
  assert.match(activiteClients, /Rechercher un espace par nom ou par son adresse courte/);
  assert.match(activiteClients, /placeholder="Nom ou adresse courte de l’espace"/);
  assert.doesNotMatch(activiteClients, /Rechercher une boutique par nom ou identifiant/);
});

/* ------------------------------------------------------------------ *
 * G9 : un seul formateur monetaire dans le perimetre touche.         *
 * ------------------------------------------------------------------ */

test("montants : aucun format monetaire local dans fiche client, activite, preuves ni fiche site", () => {
  for (const [nom, source] of [
    ["fiche-client", ficheClient],
    ["activite-clients", activiteClients],
    ["preuves-paiement", preuves],
    ["fiche-site", ficheSite],
  ]) {
    assert.doesNotMatch(source, /Intl\.NumberFormat\("fr-FR", \{ style: "currency"/, nom);
  }
  assert.match(ficheClient, /formaterMontant\(valeur \* 100, devise\)/);
  assert.match(activiteClients, /formaterMontant\(Math\.round\(valeur\) \* 100, "XOF"\)/);
  assert.match(preuves, /formaterMontant\(centimes, devise\)/);
  assert.doesNotMatch(activiteClients, /FCFA/);
});

/* ------------------------------------------------------------------ *
 * C1-C3 : accords, role, titre de boite.                             *
 * ------------------------------------------------------------------ */

test("accord Non renseigne : le helper suit le nom affiche", () => {
  assert.equal(nonRenseigneAccorde("Fournisseurs"), "Non renseignés");
  assert.equal(nonRenseigneAccorde("Membres"), "Non renseignés");
  assert.equal(nonRenseigneAccorde("Organisation"), "Non renseignée");
  assert.equal(nonRenseigneAccorde("Équipe configurée"), "Non renseignée");
  assert.equal(nonRenseigneAccorde("Échéance du domaine"), "Non renseignée");
  assert.equal(nonRenseigneAccorde("Adresse"), "Non renseignée");
  assert.equal(nonRenseigneAccorde("Nom"), "Non renseigné");
});
