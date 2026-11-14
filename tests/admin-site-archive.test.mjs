import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  sitePeutEtreAuthentifie,
  sitePossedeEspace,
  transitionArchiveSite,
} from "../lib/site-archive-policy.ts";
import { formaterDateAdmin, formaterDateSeuleAdmin } from "../lib/admin-date-format.ts";
import { construireParametres } from "../components/admin/donnees.ts";

const routeArchive = readFileSync(new URL("../app/api/admin/sites/archive/route.ts", import.meta.url), "utf8");
const routeAuth = readFileSync(new URL("../lib/site-auth.ts", import.meta.url), "utf8");
const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const routeSuppression = readFileSync(
  new URL("../app/api/admin/sites/suppression/route.ts", import.meta.url),
  "utf8",
);
const migrationSuppressionSite = readFileSync(
  new URL("../supabase/migrations/202611050001_suppression_site_archive.sql", import.meta.url),
  "utf8",
);
const panneauSites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const affichage = readFileSync(new URL("../components/admin/affichage.tsx", import.meta.url), "utf8");
const boundary = readFileSync(new URL("../components/admin/onglet-error-boundary.tsx", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
const ficheSite = readFileSync(new URL("../components/admin/fiche-site.tsx", import.meta.url), "utf8");

test("archiver puis restaurer conserve une transition reversible et idempotente", () => {
  const archive = transitionArchiveSite("archiver", null, "2026-10-30T12:00:00.000Z");
  assert.deepEqual(archive, { modifie: true, archivedAt: "2026-10-30T12:00:00.000Z" });
  assert.deepEqual(
    transitionArchiveSite("archiver", archive.archivedAt, "2026-10-30T13:00:00.000Z"),
    { modifie: false, archivedAt: archive.archivedAt },
  );
  assert.deepEqual(
    transitionArchiveSite("restaurer", archive.archivedAt, "2026-10-30T13:00:00.000Z"),
    { modifie: true, archivedAt: null },
  );
});

test("une mise à jour de base échouée distingue le rétablissement Vercel réussi de son échec", () => {
  assert.match(
    routeArchive,
    /const retablie = await retablirProtectionApresEchec\([\s\S]{0,260}if \(retablie\)[\s\S]{0,260}Vercel n’a pas pu rétablir l’état précédent \(\$\{retablie\}\)/,
  );
});

test("un site archive ne peut pas s'authentifier et un site restaure le peut", () => {
  assert.equal(sitePeutEtreAuthentifie("2026-10-30T12:00:00.000Z"), false);
  assert.equal(sitePeutEtreAuthentifie(null), true);
  assert.match(routeAuth, /sitePeutEtreAuthentifie\(site\.archived_at \?\? null\)/);
});

test("l'ecriture exige un site rattache au tenant joint et la permission sites.manage", () => {
  assert.equal(sitePossedeEspace("tenant-a", "tenant-a"), true);
  assert.equal(sitePossedeEspace("tenant-a", "tenant-b"), false);
  assert.equal(sitePossedeEspace(null, "tenant-a"), false);
  assert.match(routeArchive, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeArchive, /tenant:tenants!inner\(id\)/);
  assert.match(routeArchive, /\.eq\("tenant_id", tenantId\)/);
  assert.match(routeArchive, /journaliserAction/);
  assert.doesNotMatch(routeArchive, /\.delete\(/);
});

test("la suppression definitive est raccordee, archivee et confirmee par l'identifiant client", () => {
  assert.match(routeAdmin, /if \(kind === "site"\) \{[\s\S]{0,250}status: 409/);
  assert.match(routeAdmin, /if \(kind === "tenant"\) \{[\s\S]{0,250}status: 409/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)\s*\.delete\(/);
  assert.doesNotMatch(routeAdmin, /\.from\("tenants"\)\s*\.delete\(/);

  assert.match(routeSuppression, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeSuppression, /authorization\.role !== "owner"/);
  assert.match(routeSuppression, /archived_at === null/);
  assert.match(routeSuppression, /sites\.some\(\(site\) => site\.archived_at === null\)/);
  assert.match(routeSuppression, /method: "DELETE"/);
  assert.match(routeSuppression, /response\.status !== 404 && response\.status !== 410/);
  assert.match(routeSuppression, /error\.status === 401 \|\| error\.status === 403/);
  assert.match(routeSuppression, /error\.status === 429/);
  assert.match(routeSuppression, /Administration : écriture/);
  assert.match(routeSuppression, /accès au projet et à l’équipe associée/);
  assert.match(routeSuppression, /error instanceof ErreurSuppressionRessource[\s\S]{0,100}messageEchecSuppression\(error\)/);
  assert.match(routeSuppression, /messageEchecSuppression\(error\)/);
  assert.match(routeSuppression, /État partiel possible : le site reste archivé, mais des ressources externes peuvent déjà avoir été supprimées/);
  assert.match(routeSuppression, /État partiel possible : les sites restent archivés, mais des ressources externes peuvent déjà avoir été supprimées/);
  assert.match(routeSuppression, /new URL\(`\$\{API_VERCEL\}\/v7\/deployments`\)/);
  assert.match(routeSuppression, /new URL\(`\$\{API_VERCEL\}\/v13\/deployments\//);
  assert.match(routeSuppression, /supprimerDeploiementVercel/);
  assert.match(routeSuppression, /deploiements = await lireDeploiementsVercel/);
  assert.match(routeSuppression, /for \(const entree of deploiementsExistants\)[\s\S]*?supprimerDeploiementVercel/);
  assert.match(routeSuppression, /\.in\("vercel_project_id", projetsUniques\)/);
  assert.match(routeSuppression, /depotGitHubUtiliseAilleurs\(admin, depot, \{ tenantId: cible\.tenant_id \}\)/);
  assert.match(routeSuppression, /\.ilike\("github_repository", depot\)/);
  assert.match(routeSuppression, /site\.github_repository\.toLowerCase\(\) === depotNormalise/);
  assert.match(routeSuppression, /supprimer_espace_client_definitivement/);
  assert.doesNotMatch(routeSuppression, /\.delete\(/);
  assert.match(panneauSites, /onSupprimerEspace/);
  assert.match(panneauSites, /Supprimer le client définitivement/);
  assert.match(panneauSites, /tous ses sites archivés et leurs données de plateforme/);
  assert.match(panneauSites, /l’opération est refusée/);
  assert.match(dashboard, /site_id: site\.id, confirmation, portee: "client"/);
  assert.match(panneauSites, /saisieRequise:[\s\S]{0,200}valeur: slug/);
  assert.match(panneauSites, /ne sont pas effacées automatiquement/);
  assert.match(ficheSite, /Archiver ou supprimer/);
  assert.match(ficheSite, /Supprimer le client définitivement/);
  assert.match(ficheSite, /et tous ses sites/);
  assert.match(ficheSite, /comptes d’authentification partagés et le journal d’audit sont conservés/);
  assert.match(ficheSite, /onSupprimerEspace\(site, slug\)/);
  assert.match(ficheSite, /disabled={!detail\.archived_at/);
});

test("les dépôts sont comparés sans casse et supprimés avant les ressources Vercel", () => {
  const comparaisonSite = routeSuppression.indexOf(
    "depotGitHubUtiliseAilleurs(admin, cible.github_repository, { siteId: cible.id })",
  );
  assert.notEqual(comparaisonSite, -1);
  assert.match(routeSuppression, /\.ilike\("github_repository", depot\)/);

  const suppressionDepotSite = routeSuppression.indexOf(
    "await supprimerDepotGitHub(depot, identifiantsGitHub.token)",
  );
  const suppressionDeploiementSite = routeSuppression.indexOf(
    "await supprimerDeploiementVercel(",
    suppressionDepotSite,
  );
  assert.ok(suppressionDepotSite >= 0 && suppressionDepotSite < suppressionDeploiementSite);

  const depotsClient = routeSuppression.indexOf("for (const entree of depotsExistants)");
  const deploiementsClient = routeSuppression.indexOf("for (const entree of deploiementsExistants)", depotsClient);
  assert.ok(depotsClient >= 0 && depotsClient < deploiementsClient);
});

test("un site archive peut être supprimé sans supprimer les autres projets du client", () => {
  assert.match(routeSuppression, /portee: z\.enum\(\["site", "client"\]\)\.default\("client"\)/);
  assert.match(routeSuppression, /if \(corps\.data\.portee === "site"\)/);
  assert.match(routeSuppression, /cible\.archived_at === null/);
  assert.match(routeSuppression, /corps\.data\.confirmation !== cible\.name/);
  assert.match(routeSuppression, /\.neq\("id", cible\.id\)/);
  assert.match(routeSuppression, /supprimer_site_archive_definitivement/);
  assert.match(migrationSuppressionSite, /auth\.role\(\).*service_role/);
  assert.match(migrationSuppressionSite, /and archived_at is not null/);
  assert.match(migrationSuppressionSite, /on function public\.supprimer_site_archive_definitivement\(uuid\)\s+to service_role/);
  assert.match(panneauSites, /Supprimer le site définitivement/);
  assert.match(panneauSites, /onSupprimerSite\(site, site\.name\)/);
  assert.match(ficheSite, /onSupprimerSite\(site, site\.name\)/);
});

test("le centre affiche l’état du déploiement Vercel et la date du dernier événement", () => {
  assert.match(routeAdmin, /deployment_updated_at,archived_at/);
  assert.match(routeAdmin, /updated_at: site\.deployment_updated_at/);
  assert.match(panneauSites, /Construction en cours/);
  assert.match(panneauSites, /Échec du déploiement/);
  assert.match(panneauSites, /Dernier état reçu le \$\{displayDate\(date\)\}/);
  assert.match(panneauSites, /<Horodatage valeur=\{date\} \/>/);
});

test("le filtre archive est transmis et le defaut reste actif", () => {
  const filtres = {
    sites: { saisie: "", etat: "", archive: "archives", page: 1, taille: 20, tri: "name", sens: "asc" },
    espaces: { saisie: "", etat: "", page: 1, taille: 20, tri: "name", sens: "asc" },
    leads: { page: 1, taille: 20, archive: "actifs" },
    tickets: { page: 1, taille: 20, archive: "actifs" },
  };
  assert.equal(construireParametres(filtres).get("sites_archive"), "archives");
  assert.equal(construireParametres({ ...filtres, sites: { ...filtres.sites, archive: "actifs" } }).get("sites_archive"), "actifs");
  assert.match(routeAdmin, /filtres\.archive === "actifs"[\s\S]{0,180}\.is\("archived_at", null\)[\s\S]{0,100}\.not\("archived_at", "is", null\)/);
  assert.match(dashboard, /else if \(liste === "sites"\) \{\s*\/\/ Un filtre peut être changé pendant la première lecture des sites\.[\s\S]{0,180}sections\.add\("sites"\)/);
  assert.match(panneauSites, /Rechercher un site/);
  assert.match(panneauSites, /onChangerArchive\(site, action\)/);
  assert.match(panneauSites, /Restaurer le site/);
  assert.match(panneauSites, /Archiver le site/);
  assert.match(panneauSites, /Sites archivés/);
});

test("la date horodatée d'archivage utilise le formateur adapté", () => {
  assert.match(panneauSites, /displayDate\(site\.archived_at\)/);
  assert.doesNotMatch(panneauSites, /displayDateSeule\(site\.archived_at\)/);
  assert.match(affichage, /formaterDateAdmin\(value\)/);
  assert.equal(formaterDateAdmin("not-a-date"), "Date indisponible");
  assert.equal(formaterDateSeuleAdmin("not-a-date"), "Date indisponible");
});

test("réessayer Archives relit les sites et expose un diagnostic de rendu", () => {
  assert.match(dashboard, /<PanneauOnglet id=\{onglet\} occupe=\{rafraichit\} onReessayer=\{\(\) => void lire\(\["sites"\]\)\}>/);
  assert.match(boundary, /<details>[\s\S]*Détails de l’erreur[\s\S]*this\.state\.erreur\.message\.slice\(0, 240\)/);
});
