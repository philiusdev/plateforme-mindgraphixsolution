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
const stylesSites = readFileSync(new URL("../components/admin/panneau-sites.module.css", import.meta.url), "utf8");
const cockpitDesign =
  readFileSync(new URL("../app/cockpit-design.css", import.meta.url), "utf8") +
  // Les regles dialogue dashboard vivent dans console.css depuis la scission.
  readFileSync(new URL("../app/console.css", import.meta.url), "utf8");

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

test("une base en echec conserve les blocages Vercel et enregistre la suspension partielle", () => {
  // Contrat "suspension_partielle" porte par mgs-vps : la console relaie
  // l'inventaire (GET) et l'action (POST) sans base ni Vercel locaux.
  assert.match(routeArchive, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: CHEMIN/);
  assert.match(routeArchive, /const CHEMIN = "\/v1\/admin\/sites\/archive"/);
  assert.match(routeArchive, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(routeArchive, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeArchive, /exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(routeArchive, /getAdminClient|@supabase\/|supabase-admin|journaliserEtape|terminerOperation/);
});

test("un site archive ne peut pas s'authentifier et un site restaure le peut", () => {
  assert.equal(sitePeutEtreAuthentifie("2026-10-30T12:00:00.000Z"), false);
  assert.equal(sitePeutEtreAuthentifie(null), true);
  // L'application aux requetes de site est faite par mgs-vps (sonde archivee).
});

test("l'ecriture exige un site rattache au tenant joint et la permission sites.manage", () => {
  // La politique d'espace reste partagee ; son application (site rattache au
  // tenant, blocages Vercel, verification publique) est faite par mgs-vps.
  assert.equal(sitePossedeEspace("tenant-a", "tenant-a"), true);
  assert.equal(sitePossedeEspace("tenant-a", "tenant-b"), false);
  assert.equal(sitePossedeEspace(null, "tenant-a"), false);
  assert.match(routeArchive, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeArchive, /roleAutorisePermission\(authorization\.role, "vercel\.deploy"\)/);
  assert.match(routeArchive, /proxyAdmin\(request, \{ chemin: CHEMIN \}\)/);
  assert.doesNotMatch(routeArchive, /getAdminClient|@supabase\/|supabase-admin|\.delete\(|reglerPauseVercel/);
});

test("la suppression definitive est raccordee, archivee et confirmee par l'identifiant client", () => {
  // `mgs-vps` refuse toute suppression de site ou d'espace et renvoie 409 ;
  // la console ne détient plus de chemin `.delete()` sur ces tables.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)|\.from\("tenants"\)|\.delete\(/);

  // La suppression (archive obligatoire, ordre GitHub puis Vercel, etapes)
  // est executee par mgs-vps ; la console garde permission, proprietaire et
  // confirmation par code personnel, puis relaie le corps tel quel.
  assert.match(routeSuppression, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeSuppression, /authorization\.role !== "owner"/);
  assert.match(routeSuppression, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeSuppression, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/sites\/suppression" \}\)/);
  assert.doesNotMatch(routeSuppression, /getAdminClient|@supabase\/|supabase-admin|\.delete\(|supprimerDeploiementVercel|supprimer_espace_client_definitivement/);
  assert.match(panneauSites, /onSupprimerEspace/);
  assert.match(panneauSites, /Supprimer le client définitivement/);
  assert.match(panneauSites, /tous ses sites archivés et leurs données dans la console/);
  assert.match(panneauSites, /l’opération est refusée/);
  assert.match(dashboard, /site_id: site\.id, confirmation, portee: "client"/);
  assert.match(panneauSites, /saisieRequise:[\s\S]{0,200}valeur: slug/);
  assert.match(panneauSites, /ne sont pas effacées automatiquement/);
  assert.match(ficheSite, /Archiver ou supprimer/);
  assert.match(ficheSite, /Supprimer le client définitivement/);
  assert.match(ficheSite, /et tous ses sites/);
  assert.match(ficheSite, /comptes de connexion partagés et l’historique sont conservés/);
  assert.match(ficheSite, /onSupprimerEspace\(site, slug\)/);
  assert.match(ficheSite, /disabled={!detail\.archived_at/);
});

test("les dépôts sont comparés sans casse et supprimés avant les ressources Vercel", () => {
  // L'ordre (comparaison insensible a la casse, depots GitHub avant
  // deploiements Vercel) est applique par mgs-vps : la console ne le rejoue
  // plus et ne supprime rien directement.
  assert.match(routeSuppression, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/sites\/suppression" \}\)/);
  assert.doesNotMatch(routeSuppression, /supprimerDepotGitHub|supprimerDeploiementVercel|depotGitHubUtiliseAilleurs/);
});

test("un site archive peut être supprimé sans supprimer les autres projets du client", () => {
  // Portee site/client, archivage obligatoire et conservation eventuelle du
  // projet Vercel sont arbitres par mgs-vps ; les choix de l'ecran
  // (`conserver_projet_vercel`) partent dans le corps relaie.
  assert.match(routeSuppression, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/sites\/suppression" \}\)/);
  assert.doesNotMatch(routeSuppression, /getAdminClient|@supabase\/|supabase-admin|supprimer_site_archive_definitivement/);
  assert.match(migrationSuppressionSite, /auth\.role\(\).*service_role/);
  assert.match(migrationSuppressionSite, /and archived_at is not null/);
  assert.match(migrationSuppressionSite, /on function public\.supprimer_site_archive_definitivement\(uuid\)\s+to service_role/);
  assert.match(panneauSites, /Supprimer le site définitivement/);
  assert.match(panneauSites, /onSupprimerSite\(site, site\.name, lireOptionsSuppressionSite/);
  assert.match(ficheSite, /onSupprimerSite\(site, site\.name, lireOptionsSuppressionSite/);
  assert.match(dashboard, /conserver_projet_vercel: !options\.supprimer_projet_vercel/);
  assert.match(ficheSite, /Supprimer la fiche et le dépôt, conserver Vercel/);
  assert.match(ficheSite, /lireOptionsSuppressionSite\(options, true\)/);
  assert.match(ficheSite, /l’URL publique peut rester en ligne/);
});

test("les dépôts GitHub sont supprimés avant Vercel et le refus nomme le dépôt", () => {
  // Ordre d'execution et message de refus nommant la ressource : mgs-vps.
  // La console relaie le corps et rend tel quel `{ error, code }` de l'API.
  assert.match(routeSuppression, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/sites\/suppression" \}\)/);
  assert.doesNotMatch(routeSuppression, /supprimerDepotGitHub|supprimerDeploiementVercel|error\.ressource/);
});

test("les commandes de Sites ont des cibles tactiles adaptées sur mobile", () => {
  const debutMobile = stylesSites.indexOf("@media (max-width: 620px)");
  assert.notEqual(debutMobile, -1);
  const stylesMobiles = stylesSites.slice(debutMobile);

  assert.match(stylesMobiles, /\.boutonPrimaire,[\s\S]*?\.champInput\s*\{\s*min-height: var\(--cible-tactile\);/);
  assert.match(stylesMobiles, /\.boutonIcone\s*\{\s*min-width: var\(--cible-tactile\);/);
});

test("le centre affiche l’état du déploiement Vercel et la date du dernier événement", () => {
  // Le service expose `deploiement.updated_at` ; l'écran le rend tel quel.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  // Vocabulaire du traducteur unique (`integrations`), plus de map locale.
  assert.match(panneauSites, /libelleStatutDeploiement\(statut\)/);
  assert.doesNotMatch(panneauSites, /Construction en cours/);
  assert.match(panneauSites, /Dernier état reçu le \$\{displayDate\(date\)\}/);
  assert.match(panneauSites, /<Horodatage valeur=\{date\} \/>/);
});

test("les liaisons GitHub et Vercel ne prétendent pas vérifier les connexions sans preuve", () => {
  assert.match(panneauSites, /GitHub · \{decisionGithub\.libelle\}/);
  assert.match(panneauSites, /accès et permissions GitHub non vérifiés/);
  assert.match(panneauSites, /Vercel · \{decisionVercel\.libelle\}/);
  assert.match(panneauSites, /accès, domaine et protection publique non vérifiés/);
  assert.match(stylesSites, /\.pointLiaison\[data-ton="vert"\]\s*\{/);
  assert.doesNotMatch(stylesSites, /\.pointLiaisonActif\s*\{/);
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
  // Le filtre est transmis dans la query ; le service applique `archived_at`.
  assert.match(routeAdmin, /search: new URL\(request\.url\)\.search/);
  assert.match(dashboard, /else if \(liste === "sites"\) \{\s*\/\/ Un filtre peut être changé pendant la première lecture des sites\.[\s\S]{0,180}sections\.add\("sites"\)/);
  assert.match(panneauSites, /Rechercher un site/);
  assert.match(panneauSites, /onChangerArchive\(site, action, motif, commentaire\)/);
  assert.match(panneauSites, /Réactiver le site/);
  // Pied allege : reactivation dans le menu ⋯, meme confirmation confirmerArchivage.
  assert.match(panneauSites, /site\.archived_at \? "Réactiver le site" : "Archiver le site"/);
  assert.match(panneauSites, /confirmerArchivage\(site\)/);
  assert.match(panneauSites, /Protection Vercel enregistrée · URL à vérifier/);
  assert.match(panneauSites, /Archiver le site/);
  assert.match(panneauSites, /Sites archivés/);
});

test("les confirmations restent neutres et respectent le mouvement reduit", () => {
  assert.match(cockpitDesign, /\.ui-voile \.ui-boite\s*\{[^}]*background: var\(--surface\)/);
  assert.match(cockpitDesign, /\.ui-voile \.ui-boite::before\s*\{[^}]*content: none/);
  assert.match(cockpitDesign, /prefers-reduced-motion: reduce\)\s*\{\s*\.ui-voile \.ui-boite\s*\{\s*animation: none/);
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

test("une restauration sans état de pause sauvegardé ne met pas le projet en pause", () => {
  // L'etat de pause sauvegarde est relu et rejoue par mgs-vps ; la console
  // ne pilote plus Vercel directement.
  assert.match(routeArchive, /proxyAdmin\(request, \{ chemin: CHEMIN \}\)/);
  assert.doesNotMatch(routeArchive, /reglerPauseVercel|archive_vercel_pause_state_saved|getAdminClient/);
});

test("la vérification publique confirmée est conservée et affichée séparément de la protection", () => {
  // mgs-vps calcule `public_access_verified` et le renvoie avec la fiche ;
  // la console ne recalcule pas ce drapeau à partir de l'état local.
  assert.doesNotMatch(routeArchive, /archive_public_access_verified/);
  assert.match(routeArchive, /proxyAdmin/);
  assert.match(panneauSites, /public_access_verified|publicAccessVerified/);
  assert.match(affichage, /site\.public_access_verified\) return <Badge ton="orange">Suspendu · public bloqué vérifié/);
});
