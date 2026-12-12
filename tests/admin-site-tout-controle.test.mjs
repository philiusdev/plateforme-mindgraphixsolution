import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const routeTree = lire("../app/api/admin/sites/[siteId]/code/tree/route.ts");
const routeFile = lire("../app/api/admin/sites/[siteId]/code/file/route.ts");
const routeCode = lire("../app/api/admin/sites/[siteId]/code/route.ts");
const routeIA = lire("../app/api/admin/sites/[siteId]/ai/route.ts");
const routeAssistantIA = lire("../app/api/admin/sites/[siteId]/assistant/route.ts");
const routeAnalytics = lire("../app/api/admin/sites/[siteId]/analytics/route.ts");
const routeMonitoring = lire("../app/api/admin/sites/[siteId]/monitoring/route.ts");
const routeAlertesMonitoring = lire("../app/api/admin/sites/[siteId]/monitoring/alertes/[type]/route.ts");
const routeSnapshot = lire("../app/api/admin/sites/[siteId]/boutique/snapshot/route.ts");
const routeProduitsFaso = lire("../app/api/admin/sites/[siteId]/boutique/produits/route.ts");
const routeCommandesFaso = lire("../app/api/admin/sites/[siteId]/boutique/commandes/route.ts");
const routeProduit = lire("../app/api/admin/sites/[siteId]/boutique/produits/[productId]/route.ts");
const routeCommande = lire("../app/api/admin/sites/[siteId]/boutique/commandes/[orderId]/route.ts");
const routePreuve = lire("../app/api/admin/sites/[siteId]/boutique/preuves/[proofId]/route.ts");
const editeur = lire("../components/admin/editeur-code.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const panneauAnalytics = lire("../components/admin/panneau-site-analytics.tsx");
const panneauMonitoring = lire("../components/admin/panneau-site-monitoring.tsx");
const panneauBoutique = lire("../components/admin/panneau-site-boutique.tsx");

test("code/tree : lecture gardée comme l’éditeur d’origine, relais vers le contrat", () => {
  assert.match(routeTree, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeTree, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(routeTree, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/code\/tree/);
  assert.match(routeTree, /proxyAdmin\(request,/);
});

test("code/file : lecture gardée, écriture gardée avec code personnel et jamais journalisée", () => {
  assert.match(routeFile, /export async function GET/);
  assert.match(routeFile, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeFile, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(routeFile, /export async function PUT/);
  assert.match(routeFile, /requirePlatformPermission\(request, "development\.edit"\)/);
  assert.match(routeFile, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
  assert.match(routeFile, /roleAutorisePermission\(authorization\.role, "development\.edit"\)/);
  assert.match(routeFile, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeFile, /\/code\/file/);
  // La console ne lit pas le corps en PUT : aucun journal du contenu ici.
  assert.doesNotMatch(routeFile, /request\.json\(\)|console\.(log|error|debug|info)|journaliserAction/);
});

test("route code historique : POST en refus explicite, PUT relayé sans branche ni sha", () => {
  assert.match(routeCode, /status: 501/);
  assert.match(routeCode, /code: "FONCTION_NON_PORTEE"/);
  assert.match(routeCode, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeCode, /path: corps\.path,/);
  assert.match(routeCode, /content: corps\.content,/);
  assert.match(routeCode, /message: corps\.message,/);
  assert.doesNotMatch(routeCode, /sha: corps|branch: corps/);
});

test("IA de l’editeur : gardes development.edit/github.manage avant relais mgs, sans 501 local", () => {
  for (const route of [routeIA, routeAssistantIA]) {
    assert.match(route, /requirePlatformPermission\(request, "development\.edit"\)/);
    assert.match(route, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
    assert.match(route, /proxyAdmin\(request,/);
    assert.doesNotMatch(route, /FONCTION_NON_PORTEE|status: 501/);
    assert.ok(
      route.indexOf("autoriser(request, context)") < route.indexOf("proxyAdmin(request,"),
      "la garde doit etre lue avant le relais",
    );
  }
  assert.match(routeIA, /proxyAdmin\(request,\s*\{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/ai`,\s*\}\)/);
  assert.match(routeAssistantIA, /proxyAdmin\(request,\s*\{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/assistant`,\s*\}\)/);
  assert.match(editeur, /id: "anthropic" \| "google" \| "openrouter"/);
});

test("l’éditeur consomme tree/file, signale la troncature et affiche l’erreur binaire", () => {
  assert.match(editeur, /\/code\/tree`/);
  assert.match(editeur, /setListeFichiersCoupee\(arbre\.tronque === true\)/);
  assert.match(editeur, /Arborescence tronquée par le service/);
  assert.match(editeur, /\/code\/file`/);
  assert.match(editeur, /if \(!response\.ok\) throw new Error\(messageErreur\(payload,/);
});

test("l’enregistrement demande confirmation, crée branche dédiée et affiche le lien PR", () => {
  assert.match(editeur, /window\.confirm\(/);
  assert.match(editeur, /branche dédiée et ouvrira une pull request/);
  assert.match(editeur, /Message de commit :/);
  assert.match(editeur, /method: "PUT"/);
  assert.match(editeur, /\.\.\.\(fichierOuvert\.sha \? \{ sha: fichierOuvert\.sha \} : \{\}\)/);
  assert.match(editeur, /"CONFLIT_SHA"/);
  assert.match(editeur, /"FICHIER_SENSIBLE"/);
  assert.match(editeur, /setLienPr\(/);
  assert.match(editeur, /urlHttpExterne\(lienPr\.url\)/);
  assert.match(editeur, /Pull request/);
  assert.match(editeur, /fetchEditeurSecurise\(`\/api\/admin\/sites\/\$\{encodeURIComponent\(site\.id\)\}\/code\/file`/);
});

test("les gestes sans équivalent n'ont aucune entrée d'interface", () => {
  // Ni refus explicite au clic, ni appel simule : les boutons et les
  // entrees de palette sans contrat derriere ont ete retires. Le cycle
  // reel reste : Enregistrer (branche dediee + PR), fusion sur GitHub.
  assert.doesNotMatch(editeur, /La fusion de pull request n’est pas portée/);
  assert.doesNotMatch(editeur, /Aucune pull request à créer ici/);
  assert.doesNotMatch(editeur, /Aucune branche à créer ici/);
  assert.doesNotMatch(editeur, /Nouvelle branche|Fusionner la PR|Créer une pull request|Fusionner vers la production/);
  assert.doesNotMatch(editeur, /creerBranche|creerPullRequest|fusionnerPullRequest/);
  assert.doesNotMatch(editeur, /action: "create_branch"|action: "create_pull_request"|action: "merge_pull_request"|action: "commit_files"|action: "rename_file"|action: "delete_file"/);
});

test("analytics : garde sites.view, fenêtre bornée 7/30/90, relais proxyAdmin", () => {
  assert.match(routeAnalytics, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeAnalytics, /JOURS_AUTORISES = new Set\(\["7", "30", "90"\]\)/);
  assert.match(routeAnalytics, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/analytics/);
  assert.match(routeAnalytics, /proxyAdmin\(request,/);
});

test("analytics dans la fiche : barres CSS, par_endpoint, dégradé explicite", () => {
  assert.match(fiche, /PanneauSiteAnalytics/);
  assert.match(fiche, /section === "health"/);
  assert.match(panneauAnalytics, /analytics\?jours=\$\{jours\}/);
  assert.match(panneauAnalytics, /par_endpoint/);
  assert.match(panneauAnalytics, /dernier_appel/);
  assert.match(panneauAnalytics, /barreRequetes/);
  assert.match(panneauAnalytics, /barreErreurs/);
  assert.match(panneauAnalytics, /Aucun appel enregistré/);
  assert.match(panneauAnalytics, /sont indisponibles pour le moment/);
  assert.match(panneauAnalytics, /Réessayer/);
  assert.doesNotMatch(panneauAnalytics, /from "recharts"|from "chart\.js"|d3/);
});

test("monitoring : GET sites.view, acquittement sites.manage + code personnel, panneau gaté", () => {
  assert.match(routeMonitoring, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeMonitoring, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/monitoring/);
  assert.match(routeMonitoring, /proxyAdmin\(request,/);
  assert.match(routeAlertesMonitoring, /verifierOrigineMutation\(request\)/);
  assert.match(routeAlertesMonitoring, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeAlertesMonitoring, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeAlertesMonitoring, /monitoring\/alertes\/\$\{encodeURIComponent\(type\)\}/);
  assert.match(routeAlertesMonitoring, /proxyAdmin\(request,/);
  assert.match(fiche, /PanneauSiteMonitoring/);
  assert.match(fiche, /roleAutorisePermission\(role, "sites\.view"\)/);
  assert.match(fiche, /peutAcquitter=\{permissions\?\.sites_manage === true\}/);
  assert.match(panneauMonitoring, /par_endpoint/);
  assert.match(panneauMonitoring, /peutAcquitterAlerte\(alerte, peutAcquitter\)/);
  assert.match(panneauMonitoring, /fetchAvecReauthentification\(/);
  assert.match(panneauMonitoring, /Réessayer/);
});

test("boutique snapshot : slug royal-shop résolu serveur, lecture sites.view", () => {
  assert.match(routeSnapshot, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeSnapshot, /slug !== "royal-shop"/);
  assert.match(routeSnapshot, /appelMgs\("\/v1\/tenants"/);
  assert.match(routeSnapshot, /\/v1\/royal-shop\/admin\/snapshot/);
  assert.match(routeSnapshot, /proxyAdmin\(request,/);
});

test("boutique FasoMode : produits et commandes relayés avec leurs routes réelles", () => {
  assert.match(routeProduitsFaso, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeProduitsFaso, /slug !== "faso-mode"/);
  assert.match(routeProduitsFaso, /"\/v1\/admin\/faso\/products"/);
  assert.match(routeCommandesFaso, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeCommandesFaso, /"\/v1\/me\/faso\/orders"/);
  assert.match(routeCommandesFaso, /limit=100/);
});

test("boutique écritures : sites.manage + code personnel, dispatch royal/faso réel", () => {
  for (const route of [routeProduit, routeCommande, routePreuve]) {
    assert.match(route, /requirePlatformPermission\(request, "sites\.manage"\)/);
    assert.match(route, /await exigerReauthentification\(request, authorization\.email\)/);
    assert.match(route, /proxyAdmin\(request,/);
  }
  assert.match(routeProduit, /\/v1\/products\/\$\{encodeURIComponent\(productId\)\}/);
  assert.match(routeProduit, /\/v1\/admin\/faso\/products\/\$\{encodeURIComponent\(productId\)\}/);
  assert.match(routeCommande, /\/v1\/orders\/\$\{encodeURIComponent\(orderId\)\}/);
  assert.match(routeCommande, /\/v1\/me\/faso\/orders\/\$\{encodeURIComponent\(orderId\)\}/);
  assert.match(routeCommande, /slug === "royal-shop" \? "PATCH" : "PUT"/);
  assert.match(routePreuve, /\/v1\/payment-proofs\/\$\{encodeURIComponent\(proofId\)\}\/review/);
});

test("fiche : section Boutique seulement pour les sites de type boutique", () => {
  assert.match(fiche, /id: "boutique", label: "Boutique"/);
  // Lot coherence-parcours (G5) : le filtre de navigation est dans le helper pur sections-fiche-site (type boutique + sites.view), la fiche l'applique a toutes ses sections.
  assert.match(fiche, /sectionsFicheVisibles\(SECTIONS, \{/);
  const sectionsFiche = lire("../components/admin/sections-fiche-site.ts");
  assert.match(sectionsFiche, /case "boutique":\s*return siteType === "boutique"/);
  assert.match(fiche, /detail\.site_type === "boutique" \? \(/);
  assert.match(fiche, /PanneauSiteBoutique/);
  assert.match(fiche, /peutGerer=\{permissions\?\.sites_manage === true\}/);
  assert.match(fiche, /slug=\{detail\.tenant\?\.slug \?\? ""\}/);
});

test("panneau boutique : onglets, bornes mgs, transitions et lecture seule", () => {
  assert.match(panneauBoutique, /"produits" \| "commandes" \| "preuves"/);
  // Royal : motif 5-500, commande terminee sans changement.
  assert.match(panneauBoutique, /motif\.length < 5 \|\| motif\.length > 500/);
  assert.match(panneauBoutique, /terminee = commande\.status === "annulee" \|\| commande\.status === "livree"/);
  // Faso : transitions de l'application et delai de 30 minutes apres refus.
  assert.match(panneauBoutique, /processing.*in_transit|transitionsFasoAutorisees/);
  assert.match(panneauBoutique, /DELAI_PAIEMENT_FASO_MS = 30 \* 60 \* 1000/);
  // Stock +/- sur la quantite absolue relue, jamais un delta invente.
  assert.match(panneauBoutique, /stock: Math\.max\(0, edition\.stock - 1\)/);
  assert.match(panneauBoutique, /stock: edition\.stock \+ 1/);
  // Reference et images en lecture seule.
  assert.match(panneauBoutique, /lecture seule/);
  // Montants entiers XOF via Intl, etats vides explicites.
  assert.match(panneauBoutique, /currency: "XOF"/);
  assert.match(panneauBoutique, /EtatVide/);
  assert.match(panneauBoutique, /Lecture seule : les opérations de boutique exigent/);
  // Ecritures via le rejeu du code personnel.
  assert.match(panneauBoutique, /fetchAvecReauthentification\(/);
  assert.match(panneauBoutique, /estAnnulationStepUp\(reponse\)/);
});
