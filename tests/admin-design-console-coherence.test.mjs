import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { FAMILLES_NAVIGATION, TABS, libelleOnglet, surtitreOnglet } from "../components/admin/contrat.ts";
import { placeholderRechercheGlobale } from "../lib/admin-search-access.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const contrat = lire("../components/admin/contrat.ts");

test("1 : un seul nom par ecran — eyebrow CONSOLE + famille, H2 = libelle d'onglet", () => {
  const parId = new Map(TABS.map((item) => [item.id, item.label]));
  assert.equal(parId.get("client_activity"), "Activité des boutiques");
  // Aucun id d'onglet ni de famille renomme : deep links et notifications intacts.
  assert.deepEqual(
    FAMILLES_NAVIGATION.map((famille) => famille.label),
    ["Aujourd’hui", "Sites", "Réalisations", "Clients", "Messages", "Argent", "Réglages"],
  );
  assert.match(contrat, /id: "client_activity", label: "Activité des boutiques", group: "Réglages"/);

  const ecrans = [
    ["../components/admin/panneau-annonces.tsx", "CONSOLE · RÉGLAGES", "Annonces"],
    ["../components/admin/panneau-propositions.tsx", "CONSOLE · RÉGLAGES", "Suggestions"],
    ["../components/admin-activite-clients.tsx", "CONSOLE · RÉGLAGES", "Activité des boutiques"],
    ["../components/admin-vitrine.tsx", "CONSOLE · RÉGLAGES", "Votre vitrine"],
    ["../components/admin/guide-centre-controle.tsx", "CONSOLE · RÉGLAGES", "Aide"],
  ];
  for (const [chemin, eyebrow, titre] of ecrans) {
    const source = lire(chemin);
    assert.ok(source.includes(`surtitre="${eyebrow}"`), `${chemin} : eyebrow ${eyebrow}`);
    assert.ok(source.includes(`titre="${titre}"`), `${chemin} : titre ${titre}`);
  }
  // Ecrans derives du contrat : la valeur rendue reste celle attendue, la
  // source ne porte plus de copie locale du libelle.
  const derives = [
    ["../components/admin/panneau-clients.tsx", "clients"],
    ["../components/admin/panneau-commerce.tsx", "commerce"],
    ["../components/admin/panneau-demandes.tsx", "support"],
    ["../components/admin/panneau-facturation.tsx", "billing"],
    ["../components/admin/registre-admins.tsx", "admins"],
    ["../components/admin/panneau-developpement.tsx", "development"],
    ["../components/admin-agency.tsx", "agency"],
    ["../components/admin-journal.tsx", "journal"],
    ["../components/admin-securite.tsx", "security"],
    ["../components/admin/onglets-plateforme.tsx", "registre"],
    ["../components/admin/panneau-realisations.tsx", "realisations"],
  ];
  for (const [chemin, id] of derives) {
    const source = lire(chemin);
    assert.ok(source.includes(`surtitre={surtitreOnglet("${id}")}`), `${chemin} : surtitre derive`);
    assert.ok(source.includes(`titre={libelleOnglet("${id}")}`), `${chemin} : titre derive`);
    assert.ok(surtitreOnglet(id).startsWith("CONSOLE · "), `${chemin} : eyebrow de famille`);
    assert.ok(libelleOnglet(id).length > 0, `${chemin} : libelle d'onglet`);
  }
  const sites = lire("../components/admin/tableau-sites.tsx");
  assert.match(sites, /CONSOLE · SITES/);
  assert.match(sites, /<h2>\s*\n?\s*Sites\s*\n?\s*<span className=\{styles\.compteurTitre\}/);
  assert.doesNotMatch(sites, /Sites &amp; déploiements/);
});

test("2 : Argent — impayees en premier bloc, puis encaissement, abonnements/forfaits, emettr/souscrire, une seule primaire", () => {
  const billing = lire("../components/admin-billing.tsx");
  const impayees = billing.indexOf('id="factures-impayees"');
  const abonnements = billing.indexOf('titre={rechercheEspace');
  const messages = billing.indexOf("<FileMessages");
  assert.ok(messages > 0 && impayees > messages, "impayees apres les messages de page");
  // Ordre par tache : impayees, encaissement/preuves, abonnements, forfaits,
  // puis emettre/souscrire en dernier.
  const preuves = billing.indexOf("<PanneauPreuvesPaiement");
  const formules = billing.indexOf("<AdminBillingFormules");
  const souscrire = billing.indexOf('titre="Souscrire un espace"');
  const emettre = billing.indexOf('titre="Émettre une facture"');
  assert.ok(impayees < preuves && preuves < abonnements, "impayees, puis encaissement, puis abonnements");
  assert.ok(abonnements < formules && formules < souscrire && souscrire < emettre, "forfaits avant emettre/souscrire");
  // Une seule pleine : le reglement (preuves) la garde, les deux creations passent en secondary.
  assert.match(billing, /<Bouton variante="secondary" chargement=\{busy\} disabled=\{busy\} type="submit">\{busy \? "Création…" : "Créer l’abonnement"\}<\/Bouton>/);
  assert.match(billing, /<Bouton variante="secondary" chargement=\{busy\} disabled=\{busy\} type="submit">\{busy \? "Émission…" : "Émettre la facture"\}<\/Bouton>/);
  const preuvesSource = lire("../components/admin-preuves-paiement.tsx");
  assert.match(preuvesSource, /<Bouton type="submit" disabled=\{[^>]*>\s*\n?\s*\{comptoirOccupe \? "Enregistrement…" : "Enregistrer le règlement"\}/);
  assert.doesNotMatch(preuvesSource, /<Bouton[^>]*>Actualiser<\/Bouton>/);
  const formulesSource = lire("../components/admin-billing-formules.tsx");
  assert.doesNotMatch(formulesSource, /Actualiser/);
  // Lot Argent : impayees en tableau Vercel-like (Espace separe, « Émise »),
  // dette globale nommee, forfaits en grille de cartes vitrine.
  assert.match(billing, /cle: "espace",\s*\n\s*titre: "Espace"/);
  assert.match(billing, /cle: "emise",\s*\n\s*titre: "Émise"/);
  assert.match(billing, /Dette globale :/);
  assert.match(billing, /montant\(billing\.total_impaye_cents, devise\)/);
  assert.match(formulesSource, /styles\.grilleCartes/);
  assert.match(formulesSource, /"Sans abonnement mensuel"/);
  assert.match(preuvesSource, /styles\.fichierInfo/);
  // Les handlers restent : lectures relancees par montage et apres ecriture, pas par ces boutons.
  assert.match(preuvesSource, /void lire\(\)/);
  assert.match(formulesSource, /await relire\(\)/);
});

test("3 : Messages — trois canaux separes masques via hidden, actions en Bouton text/danger", () => {
  const demandes = lire("../components/admin/panneau-demandes.tsx");
  assert.match(demandes, /<div hidden=\{vueEffective === "tickets" \|\| vueEffective === "agence"\}>/);
  assert.match(demandes, /<div hidden=\{vueEffective === "demandes" \|\| vueEffective === "agence"\}>/);
  assert.match(demandes, /<div hidden=\{vueEffective === "demandes" \|\| vueEffective === "tickets"\}>/);
  // Le canal agence est charge en dynamique, jamais dans le chunk de l'inbox.
  assert.match(demandes, /const AdminAgencyRequests = dynamic\(/);
  assert.doesNotMatch(demandes, /vue === "tout" \? undefined : \{ gridTemplateColumns/);
  assert.match(demandes, /gridTemplateColumns: "minmax\(0, 1fr\)"/);
  // Separation : plus de vue empilee, defaut Demandes, trois seuls choix.
  assert.doesNotMatch(demandes, /\["tout", "Tout"/);
  assert.doesNotMatch(demandes, /vueInitiale = "tout"/);
  assert.match(demandes, /vueInitiale = "agence"/);
  assert.match(demandes, /"Demandes"/);
  assert.match(demandes, /"Devis du site"/);
  assert.match(demandes, /"Tickets"/);
  // Archivage / suppression : Bouton text et danger existants, handlers inchanges.
  assert.match(demandes, /variante="text"[\s\S]{0,200}demanderChangementArchiveDevis\(devis\)/);
  assert.match(demandes, /variante="text"\s*\n\s*danger[\s\S]{0,200}demanderSuppressionDevis\(devis\)/);
  assert.match(demandes, /variante="text"[\s\S]{0,200}demanderChangementArchiveTicket\(ticket\)/);
  assert.match(demandes, /variante="text"\s*\n\s*danger[\s\S]{0,200}demanderSuppressionTicket\(ticket\)/);
  assert.doesNotMatch(demandes, /className="text-button"/);
});

test("4 : Actualiser unique — copies accueil/assistant supprimees, synonymes uniformises", () => {
  const accueil = lire("../components/admin/accueil.tsx");
  assert.doesNotMatch(accueil, /Actualisation…/);
  assert.match(accueil, /onClick: onReessayer/);
  const assistant = lire("../components/admin/panneau-assistant-proprietaire.tsx");
  assert.doesNotMatch(assistant, /Rafraîchir/);
  assert.match(assistant, /Réessayer/);
  const base = lire("../components/admin/base-de-donnees-production.tsx");
  assert.match(base, /"Actualiser"/);
  assert.doesNotMatch(base, /"Actualiser l’état"/);
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /\{actualisationEnCours \? "Actualisation…" : "Actualiser"\}/);
});

test("5 : dates natives FR (lang=fr) et bouton fichier preuves aux jetons", () => {
  for (const chemin of [
    "../components/admin-agency-requests.tsx",
    "../components/admin-billing.tsx",
    "../components/admin-journal.tsx",
    "../components/admin/panneau-annonces.tsx",
  ]) {
    const source = lire(chemin);
    assert.doesNotMatch(source, /type="(?:date|datetime-local)"(?! lang="fr")/, chemin);
  }
  const annonces = lire("../components/admin/panneau-annonces.tsx");
  assert.match(annonces, /type="datetime-local" lang="fr"/);
  const css = lire("../components/admin-preuves-paiement.module.css");
  assert.match(css, /input\[type="file"\]::file-selector-button\s*\{[^}]*border-radius: 999px/s);
  assert.match(css, /background: var\(--console-surface-2\)/);
  // Lot tables du 13/12 (correctif 7) : les selecteurs de fichier portent
  // aussi lang="fr" — preuves (bouton natif visible, style ci-dessus, patron
  // file: de la vitrine) et vitrine (libelle texte porte par l'etiquette).
  const preuves = lire("../components/admin-preuves-paiement.tsx");
  assert.match(preuves, /id="comptoir-fichier"\s*\n\s*type="file" lang="fr"/);
  const vitrine = lire("../components/admin-vitrine.tsx");
  assert.equal(vitrine.match(/type="file" lang="fr"/g)?.length, 3);
  assert.doesNotMatch(vitrine, /type="file"(?! lang="fr")/);
});

test("6 : Sites — cartes compactes sur une colonne comme Argent, onglets fiche site en flex-wrap", () => {
  const css = lire("../components/admin/panneau-sites.module.css");
  // Meme affichage que l'onglet Argent (admin-billing.module.css) : une
  // seule colonne a toutes les largeurs, ecart de 8 px, carte en rangee
  // souple (flex-wrap) ou les champs s'enchainent au lieu de s'empiler.
  assert.match(css, /\.grilleCartes\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/s);
  assert.match(css, /\.grilleCartes\s*\{[^}]*gap: 8px;/s);
  assert.doesNotMatch(css, /\.grilleCartes\s*\{[^}]*repeat\(2,/s);
  assert.doesNotMatch(css, /\.grilleCartes\s*\{[^}]*repeat\(3,/s);
  assert.match(css, /\.carteSite\s*\{[^}]*flex-wrap: wrap;/s);
  assert.match(css, /\.carteSite\s*\{[^}]*padding: 10px 14px;/s);
  assert.match(css, /\.cartePied\s*\{[^}]*margin-left: auto;/s);
  assert.doesNotMatch(css, /@media \(max-width: 900px\)/);
  const tableau = lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /Dernier appel\s*<span className=\{styles\.flecheTri\}/);
  // Le signal complet reste nomme dans les cartes (aria-label d'activite),
  // pas tronque au milieu d'un mot.
  assert.match(tableau, /aria-label=\{`Dernier appel authentifié : \$\{activite\.titre\}`\}/);
  const ficheCss = lire("../components/admin/fiche-site.module.css");
  assert.match(ficheCss, /\.navigation\s*\{[^}]*flex-wrap: wrap/s);
  assert.doesNotMatch(ficheCss, /\.navigation\s*\{[^}]*overflow-x:/s);
  // Lot tables du 13/12 (correctif 8) : la vue « Espaces clients » de
  // l'ecran Sites rend la liste des espaces en tableau ; a 1280 px le
  // contenu (~980 px apres la barre laterale) est plus etroit que le
  // tableau six colonnes en nowrap, colonne d'action hors champ. Les
  // cartes du meme patron TableauDonnees prennent le relais tot pour
  // cette liste seule, meme rendu de cellule (handlers et tris inchanges).
  const liste = lire("../components/admin/liste-espaces.tsx");
  assert.match(liste, /className="tableau-espaces-cartes"/);
  assert.match(liste, /carteMobile=\{\{\s*\n\s*titre: \(espace\) => espace\.name,/);
  assert.match(liste, /colonnes: \["espace", "membres", "sites", "cree", "etat", "facturation", "action"\]/);
  const consoleCss = lire("../app/console.css");
  assert.match(consoleCss, /@media \(max-width: 1280px\) \{\s*\n\s*\.tableau-espaces-cartes > \.ui-tableau--cartes > \.table-wrap \{\s*\n\s*display: none;/s);
  assert.match(consoleCss, /\.tableau-espaces-cartes > \.ui-tableau--cartes > \.ui-card-list \{\s*\n\s*display: grid;/s);
});

test("7 : Reglages — defaut vitrine, Activite des boutiques, H2 avant les onglets internes", () => {
  const reglages = FAMILLES_NAVIGATION.find((famille) => famille.label === "Réglages");
  assert.equal(reglages.defaut, "vitrine");
  assert.ok(reglages.membres.includes("security"));
  const onglets = lire("../components/admin/onglets-plateforme.tsx");
  const h2 = onglets.indexOf('titre={libelleOnglet("registre")}');
  const tabs = onglets.indexOf("<Tabs");
  assert.ok(h2 > 0 && tabs > h2, "H2 avant les onglets internes");
  assert.match(onglets, /surtitre=\{surtitreOnglet\("registre"\)\}/);
  const registre = lire("../components/admin-registre.tsx");
  assert.doesNotMatch(registre, /titre="Accès plateforme"/);
  const accueil = lire("../components/admin/accueil.tsx");
  assert.match(accueil, /<strong>Activité des boutiques<\/strong>/);
  assert.doesNotMatch(accueil, /Connexions récentes/);
});

test("8 : libelles bruts — taches, journal, acces donnees, dates relatives, KPI honnete, features en liste", () => {
  const affichage = lire("../components/admin/affichage.tsx");
  assert.match(affichage, /completed: "Terminée"/);
  assert.match(affichage, /failed: "Échouée"/);
  assert.match(affichage, /export function libelleEtatTache/);
  const taches = lire("../components/admin/vue-taches-systeme.tsx");
  assert.match(taches, /\{libelleEtatTache\(tache\.state\)\}/);
  assert.doesNotMatch(taches, /\{valeurTexte\(tache\.state\)\}/);

  const journal = lire("../components/admin-journal.tsx");
  assert.match(journal, /acces_donnees_personnelles: "Accès aux données personnelles"/);
  assert.match(journal, /<Horodatage valeur=\{entree\.at\} \/>/);
  assert.match(journal, /libelle="Entrées sur cette page"/);

  const accueil = lire("../components/admin/accueil.tsx");
  assert.match(accueil, /libelleAction\(entree\.action\)/);
  assert.match(accueil, /libelleCible\(entree\.cible\)/);

  const formulesCss = lire("../components/admin-billing-formules.module.css");
  // Lot cartes Argent compactes : les caracteristiques restent une liste,
  // lue en flux horizontal resserre plutot qu'empilee en colonne.
  assert.match(formulesCss, /\.caracteristiques\s*\{[^}]*flex-direction: row/s);
  assert.match(formulesCss, /\.caracteristiques\s*\{[^}]*flex-wrap: wrap/s);
});

test("9 : densite voisins — KPI clients, actions activite en barre d'outils, boutiques, fiche client", () => {
  const clients = lire("../components/admin/panneau-clients.tsx");
  assert.match(clients, /<GrilleKpi auto>/);
  assert.match(clients, /libelle="Comptes clients"/);
  assert.match(clients, /libelle="Sur cette page"/);
  assert.match(clients, /valeur=\{pagination \? nombre\(clientsActifs\.length\) : "—"\}/);
  assert.doesNotMatch(clients, /libelle="Filtres actifs"/);

  const activite = lire("../components/admin-activite-clients.tsx");
  const actions = activite.slice(activite.indexOf('<PanneauConsole\n      titre="Flux d’activité"'));
  const entete = actions.slice(0, actions.indexOf('aria-label="Type d’activité"'));
  assert.match(entete, /Exporter en CSV/);
  assert.match(entete, /Actualiser/);

  const commerce = lire("../components/admin/panneau-commerce.tsx");
  assert.match(commerce, /libelleVisible="Rechercher une boutique"/);
  assert.match(commerce, /data-metrique-principale=/);
  const liste = lire("../components/admin/liste-espaces.tsx");
  assert.match(liste, /libelleVisible/);

  const fiche = lire("../components/admin/fiche-client.tsx");
  assert.match(fiche, /const titre = utilisateur \? nomAffiche\(utilisateur\)/);
  assert.doesNotMatch(fiche, /Fiche client · /);
  assert.match(fiche, /className=\{styles\.navigationClient\}/);
  assert.match(fiche, /href="#fiche-client-espaces"/);
  // Handlers de la fiche inchanges.
  assert.match(fiche, /onClick=\{\(\) => void envoyerLienConnexion\(\)\}/);
  assert.match(fiche, /onOuvrirDossier \? \(id\) => onOuvrirDossier\("devis", id\)/);
});

test("10 : micro — placeholder court, eyebrows, outline inset, rayons de l'editeur", () => {
  assert.equal(placeholderRechercheGlobale("owner"), "Rechercher…");
  assert.equal(placeholderRechercheGlobale("support"), "Rechercher…");
  const propositions = lire("../components/admin/panneau-propositions.tsx");
  assert.match(propositions, /surtitre="CONSOLE · RÉGLAGES"/);
  const resume = lire("../components/admin/panneau-resume-executif.tsx");
  assert.match(resume, /<p className="eyebrow">CONSOLE · AUJOURD’HUI<\/p>/);
  const globals = lire("../app/globals.css");
  assert.match(globals, /\.panneau:focus-visible\s*\{[^}]*outline-offset: -2px/);
  // Lot tables du 13/12 (correctif 17) : l'anneau du panneau reutilise le
  // jeton focus des controles, plus la couleur primaire.
  assert.match(globals, /\.panneau:focus-visible\s*\{[^}]*outline: 2px solid var\(--focus\)/);
  const editeur = lire("../components/admin/editeur-code.module.css");
  assert.doesNotMatch(editeur, /border-radius: 8px;/);
  // Correctif 17 : rayon du jeton console (--rayon, 8px) partout ou le
  // rayon en dur n'etait pas distinct ; pastilles 999px et coins hauts
  // d'onglet (5px 5px 0 0) restent tels quels.
  assert.doesNotMatch(editeur, /border-radius: [456]px;/);
  assert.match(editeur, /border-radius: 999px;/);
  assert.match(editeur, /border-radius: 5px 5px 0 0;/);
  // Correctif 17 : prefixe CONSOLE systematique sur les eyebrows des deux
  // ecrans releves sans prefixe (accueil, assistant du proprietaire) et
  // sur les sections sante de l'accueil.
  const accueil = lire("../components/admin/accueil.tsx");
  // Eyebrow dynamique depuis la source unique (lot IA) : le rendu affiche
  // « CONSOLE · AUJOURD'HUI » via libelleOnglet("home") du contrat.
  assert.match(accueil, /<p className="eyebrow">CONSOLE · \{libelleOnglet\("home"\)\.toUpperCase\(\)\}<\/p>/);
  assert.match(lire("../components/admin/contrat.ts"), /\{ id: "home", label: "Aujourd’hui",/);
  const assistant = lire("../components/admin/panneau-assistant-proprietaire.tsx");
  assert.match(assistant, /<span className=\{classesConsole\.surtitre\}>CONSOLE · Assistant personnel · Philippe<\/span>/);
  const sante = lire("../components/admin/sante-plateforme.tsx");
  assert.match(sante, /<p className="eyebrow">CONSOLE · SANTÉ DE LA PLATEFORME<\/p>/);
  assert.match(sante, /<p className="eyebrow">CONSOLE · SANTÉ DES SITES CLIENTS<\/p>/);
});

test("12 : logo console — variante claire en theme sombre seulement (correctif 4bis)", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /src="\/images\/logo-mark\.png"/);
  assert.match(dashboard, /src="\/images\/logo-mark-clair\.png"/);
  assert.match(dashboard, /className=\{styles\.logoConsoleClair\}/);
  const moduleCss = lire("../components/admin-dashboard.module.css");
  assert.match(moduleCss, /\.logoConsoleClair\s*\{\s*\n\s*display: none;/s);
  // Garde-fou theme clair (meme patron que la vitrine) : html[data-theme]
  // masque la variante claire au-dessus de la specificite d'une classe
  // seule, AVANT les regles sombres qui doivent garder le dernier mot.
  const gardeTheme = moduleCss.indexOf(':global(html[data-theme]) .logoConsoleClair');
  const regleSombre = moduleCss.indexOf(':global(html[data-theme="dark"]) .logoConsoleClair');
  assert.ok(gardeTheme > 0, "garde html[data-theme] presente pour le theme clair");
  assert.ok(regleSombre > gardeTheme, "la regle sombre reste apres la garde clair");
  assert.match(moduleCss, /:global\(html\[data-theme\]\) \.logoConsoleClair\s*\{\s*\n\s*display: none;/s);
  assert.match(moduleCss, /:global\(html\[data-theme="dark"\]\) \.logoConsoleClair,\s*\n:global\(html\[data-theme="sombre"\]\) \.logoConsoleClair\s*\{\s*\n\s*display: block;/s);
  assert.match(dashboard, /title=\{feuilleSections \? "Fermer la liste des sections" : "Toutes les sections"\}/);
});

test("11 : restes vocabulaire — les titres internes disent le libelle de navigation (contrat.ts)", () => {
  const billing = lire("../components/admin-billing.tsx");
  assert.match(billing, /titre="Argent indisponible"/);
  assert.doesNotMatch(billing, /titre="Facturation indisponible"/);
  for (const chemin of ["../components/admin-agency-abonnements.tsx", "../components/admin-agency-config.tsx", "../components/admin-vitrine.tsx"]) {
    const source = lire(chemin);
    assert.doesNotMatch(source, /onglet Facturation/, chemin);
    assert.match(source, /« Argent »/, chemin);
  }
  const fiche = lire("../components/admin/fiche-site.tsx");
  assert.match(fiche, /id: "billing", label: "Argent"/);
  assert.match(fiche, /id: "development", label: "Déploiements"/);
  assert.match(fiche, /<h3 id="fiche-developpement">Déploiements<\/h3>/);
  assert.doesNotMatch(fiche, /label: "(Facturation|Développement)"/);
  const editeur = lire("../components/admin/editeur-code.tsx");
  assert.match(editeur, /<h2 id="editeur-code-titre">Déploiements · \{site\.name\}<\/h2>/);
  const provision = lire("../components/admin/provisionner-site.tsx");
  assert.match(provision, /Déploiements › Comptes fournisseurs/);
  assert.match(provision, /Déploiements &gt; Comptes fournisseurs/);
  const propositions = lire("../components/admin/panneau-propositions.tsx");
  assert.match(propositions, /"Suggestions de tous les administrateurs"/);
  assert.match(propositions, /"Mes suggestions"/);
  assert.doesNotMatch(propositions, /Propositions de corrections/);
});
