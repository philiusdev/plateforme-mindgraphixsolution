import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

/* ========================================================================= *
 * AXE 1 — PERFORMANCE : panneaux rendus seulement apres interaction
 * ========================================================================= */

test("fiche site : les sous-panneaux de section sont en chargement a la demande", () => {
  const fiche = lire("../components/admin/fiche-site.tsx");
  for (const chemin of [
    "operations-site",
    "panneau-site-analytics",
    "panneau-site-monitoring",
    "panneau-site-boutique",
    "panneau-site-paiements",
    "panneau-resume-executif",
    "panneau-developpement",
  ]) {
    assert.match(fiche, new RegExp(`import\\("\\./${chemin}"\\)`));
  }
  // Aucun de ces modules ne doit plus arriver avec l'ouverture de la fiche :
  // JournauxDeploiement trainait en particulier tout le panneau developpement.
  assert.doesNotMatch(fiche, /import \{ OperationsSite[^}]*\} from "\.\/operations-site";/);
  assert.doesNotMatch(fiche, /import \{ PanneauSiteAnalytics \} from "\.\/panneau-site-analytics";/);
  assert.doesNotMatch(fiche, /import \{ PanneauSiteMonitoring \} from "\.\/panneau-site-monitoring";/);
  assert.doesNotMatch(fiche, /import \{ PanneauSiteBoutique \} from "\.\/panneau-site-boutique";/);
  assert.doesNotMatch(fiche, /import \{ PanneauSitePaiements \} from "\.\/panneau-site-paiements";/);
  assert.doesNotMatch(fiche, /import \{ PanneauResumeExecutif \} from "\.\/panneau-resume-executif";/);
  assert.doesNotMatch(fiche, /import \{ JournauxDeploiement[^}]*\} from "\.\/panneau-developpement";/);
  // Les types restent importes en type seul : le contrat de props ne change pas.
  assert.match(fiche, /import type \{ PremierDeploiement \} from "\.\/operations-site";/);
  assert.match(fiche, /import type \{ CibleLogs \} from "\.\/panneau-developpement";/);
  // Chaque panneau reste rendu dans sa section, sans changement de comportement.
  assert.match(fiche, /section === "health"[\s\S]{0,1200}<PanneauSiteAnalytics/);
  assert.match(fiche, /section === "paiements"[\s\S]{0,800}<PanneauSitePaiements/);
  assert.match(fiche, /section === "boutique"[\s\S]{0,800}<PanneauSiteBoutique/);
  assert.match(fiche, /\{cibleLogs && \(\s*<JournauxDeploiement/);
});

test("sites : fiche et provisionnement differes, montes au premier usage seulement", () => {
  const tableau = lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /import\("\.\/fiche-site"\)/);
  assert.match(tableau, /import\("\.\/provisionner-site"\)/);
  assert.doesNotMatch(tableau, /import \{ FicheSite[^}]*\} from "\.\/fiche-site";/);
  assert.doesNotMatch(tableau, /import \{ ProvisionnerSite \} from "\.\/provisionner-site";/);
  assert.match(tableau, /import type \{ SectionFicheSite \} from "\.\/fiche-site";/);
  // Verrou de premier montage : apres la premiere ouverture, les deux
  // composants restent montes avec leur etat, comme avant.
  assert.match(tableau, /const \[ficheSiteMonte, setFicheSiteMonte\] = useState\(false\);/);
  assert.match(tableau, /const \[provisionnerMonte, setProvisionnerMonte\] = useState\(false\);/);
  assert.match(tableau, /\{ficheSiteMonte && \(\s*<FicheSite/);
  assert.match(tableau, /\{provisionnerMonte && \(\s*<ProvisionnerSite/);
});

test("developpement : comptes, inventaire et provisionnement differes", () => {
  const dev = lire("../components/admin/panneau-developpement.tsx");
  assert.match(dev, /import\("\.\/comptes-fournisseurs"\)/);
  assert.match(dev, /import\("\.\/inventaire-fournisseurs"\)/);
  assert.match(dev, /import\("\.\/provisionner-site"\)/);
  assert.doesNotMatch(dev, /import \{ ComptesFournisseurs \} from "\.\/comptes-fournisseurs";/);
  assert.doesNotMatch(dev, /import \{ InventaireFournisseurs \} from "\.\/inventaire-fournisseurs";/);
  assert.doesNotMatch(dev, /import \{ ProvisionnerSite \} from "\.\/provisionner-site";/);
  // Le provisionnement reste monte seulement quand sa creation est ouverte.
  assert.match(dev, /\{canProvisionSites && creationSiteOuverte && \(\s*<ProvisionnerSite/);
});

test("coquille : le guide n'arrive qu'avec son onglet, les parametres avec leur tiroir", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /import\("\.\/admin\/guide-centre-controle"\)/);
  assert.doesNotMatch(dashboard, /import \{ GuideCentreControle \} from "\.\/admin\/guide-centre-controle";/);
  assert.match(dashboard, /\{onglet === "guide" && \([\s\S]{0,200}<GuideCentreControle/);

  const menuCompte = lire("../components/admin/menu-compte.tsx");
  assert.match(menuCompte, /import\("\.\/comptes-fournisseurs"\)/);
  assert.doesNotMatch(menuCompte, /import \{ ParametresComptesPersonnels \} from "\.\/comptes-fournisseurs";/);
  assert.match(menuCompte, /<ParametresComptesPersonnels afficherGithub=\{afficherGithub\} afficherVercel=\{afficherVercel\} \/>/);
});

test("notifications : la sonde d'une minute ne re-rend pas une reponse identique", () => {
  const centre = lire("../components/admin/centre-notifications.tsx");
  assert.match(centre, /const empreinteLecture = useRef<string \| null>\(null\);/);
  assert.match(centre, /const empreinte = JSON\.stringify\(\[payload\.notifications, payload\.unread_count, payload\.preferences\]\);/);
  assert.match(centre, /if \(empreinteLecture\.current === empreinte\) return;/);
  // La garde precede l'ecriture d'etat, apres le nettoyage d'erreur.
  const garde = centre.indexOf("if (empreinteLecture.current === empreinte) return;");
  const ecriture = centre.indexOf("setReponse({", garde);
  assert.ok(garde > -1 && ecriture > garde);
  // Le nettoyage d'erreur reste avant la garde : une erreur affichee se leve
  // des la premiere relecture saine, meme identique a la derniere reussie.
  const nettoyage = centre.indexOf("setNonConfigure(false);", garde - 400);
  assert.ok(nettoyage > -1 && nettoyage < garde);
});

test("notifications : les lignes hors champ du panneau sont sautees par le navigateur", () => {
  const css = lire("../components/admin/centre-notifications.module.css");
  const alerte = css.slice(css.indexOf(".alerte {"), css.indexOf(".alerte:not"));
  assert.match(alerte, /content-visibility: auto;/);
  assert.match(alerte, /contain-intrinsic-size: auto 64px;/);
});

/* ========================================================================= *
 * AXE 2 — ACCESSIBILITE STRUCTURELLE
 * ========================================================================= */

test("titres : un seul h1, et aucun saut h1 vers h3 sur les surfaces corrigees", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  // Sans assistant proprietaire, un h2 cache porte la synthese (h3) avant saut.
  assert.match(dashboard, /\{!proprietaire && <h2 className="visually-hidden">Clients en ligne<\/h2>\}/);

  const recherche = lire("../components/admin-recherche.tsx");
  assert.match(recherche, /<h2 className=\{styles\.familleTitre\}>/);
  assert.doesNotMatch(recherche, /<h3 className=\{styles\.familleTitre\}>/);

  const centre = lire("../components/admin/centre-notifications.tsx");
  assert.match(centre, /<h2>Notifications<\/h2>/);
  assert.doesNotMatch(centre, /<strong>Notifications<\/strong>/);

  const cssNotifications = lire("../components/admin/centre-notifications.module.css");
  assert.match(cssNotifications, /\.entetePanneau h2 \{/);
});

test("annonces async : l'avertissement de fichier charge est vocalise", () => {
  const edition = lire("../components/admin/edition-sources.tsx");
  assert.match(edition, /fichier\.avertissement && <p className="notice warning" role="status">\{fichier\.avertissement\}<\/p>/);
});

/* ========================================================================= *
 * AXE 3 — COHERENCE DES ETATS
 * ========================================================================= */

test("inventaire : le chargement suit le patron ChargementConsole des panneaux voisins", () => {
  const inventaire = lire("../components/admin/inventaire-fournisseurs.tsx");
  assert.match(inventaire, /github\.loading && \(\s*<ChargementConsole[\s\S]{0,200}titre="Lecture des dépôts liés aux sites"/);
  assert.match(inventaire, /vercel\.loading && \(\s*<ChargementConsole[\s\S]{0,200}titre="Lecture des projets accessibles"/);
  assert.doesNotMatch(inventaire, /<p className="notice" role="status">Lecture des/);
  // Erreur et vide restent presents dans les deux sections.
  assert.match(inventaire, /github\.error && <p className="notice warning" role="status">\{github\.error\}<\/p>/);
  assert.match(inventaire, /vercel\.error && <p className="notice warning" role="status">\{vercel\.error\}<\/p>/);
  assert.match(inventaire, /!github\.loading && !github\.error && depotsFiltres\.length === 0/);
  assert.match(inventaire, /!vercel\.loading && !vercel\.error && projetsFiltres\.length === 0/);
});
