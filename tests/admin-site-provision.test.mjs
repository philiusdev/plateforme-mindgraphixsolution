import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeProvision = readFileSync(
  new URL("../app/api/admin/sites/provision/route.ts", import.meta.url),
  "utf8",
);
const routeProviders = readFileSync(
  new URL("../app/api/admin/development/providers/route.ts", import.meta.url),
  "utf8",
);
const routeDeploy = readFileSync(
  new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url),
  "utf8",
);
const interfaceProvision = readFileSync(
  new URL("../components/admin/provisionner-site.tsx", import.meta.url),
  "utf8",
);
const panneauDeveloppement = readFileSync(
  new URL("../components/admin/panneau-developpement.tsx", import.meta.url),
  "utf8",
);
const contratTypesSite = readFileSync(
  new URL("../lib/agency-shared-contract.ts", import.meta.url),
  "utf8",
);
const stylesProvision = readFileSync(
  new URL("../components/admin/provisionner-modal.module.css", import.meta.url),
  "utf8",
);
const stylesCockpit =
  readFileSync(new URL("../app/cockpit-design.css", import.meta.url), "utf8") +
  // Les selecteurs dashboard vivent dans console.css depuis la scission.
  readFileSync(new URL("../app/console.css", import.meta.url), "utf8");
const routeAdmin = readFileSync(
  new URL("../app/api/admin/route.ts", import.meta.url),
  "utf8",
);
const routeSiteCallback = readFileSync(
  new URL("../app/auth/site-callback/route.ts", import.meta.url),
  "utf8",
);

test("le provisionnement déclenche l’automatisation serveur obligatoire sans drapeaux facultatifs", () => {
  // L'automatisation (depot GitHub puis, pour un site web, Vercel) est
  // executee par mgs-vps ; la console relaie le corps tel quel apres ses
  // verrous de permission et de code personnel.
  assert.match(routeProvision, /const CHEMIN = "\/v1\/admin\/sites\/provision"/);
  assert.match(routeProvision, /requirePlatformPermission\(request, "sites\.provision"\)/);
  assert.match(routeProvision, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(routeProvision, /getAdminClient|@supabase\/|supabase-admin|\.rpc\(/);
  assert.doesNotMatch(interfaceProvision, /\bcreate_github\s*:/);
  assert.doesNotMatch(interfaceProvision, /\bdeploy_vercel\s*:/);
  assert.doesNotMatch(interfaceProvision, /\bauto_deploy\s*:/);
  assert.match(interfaceProvision, /compte_personnel: surMesComptes/);
  assert.match(interfaceProvision, /data\.deploiement/);
  assert.doesNotMatch(interfaceProvision, /fetch\("\/api\/admin\/sites\/deploy"/);
});

test("le type et le nom du site sont transmis au modèle Vercel", () => {
  // `site_type`, nom et version de modele (`MGS_SITE_NAME`, `MGS_SITE_TYPE`,
  // `MGS_TEMPLATE_VERSION`) sont poses par mgs-vps : les deux routes
  // console relaient corps et query sans les reecrire.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.match(routeDeploy, /const CHEMIN = "\/v1\/admin\/sites\/deploy"/);
  assert.match(routeDeploy, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: CHEMIN/);
  assert.doesNotMatch(routeDeploy, /MGS_SITE_NAME|MGS_SITE_TYPE|MGS_TEMPLATE_VERSION|getAdminClient/);
  assert.doesNotMatch(routeProvision, /MGS_SITE_NAME|getAdminClient/);
});

test("les applications mobiles créent un dépôt GitHub sans déploiement Vercel", () => {
  // Le cas "application" (depot GitHub obligatoire, Vercel non applicable,
  // modele Expo) est decide par mgs-vps ; l'ecran l'explique sans bascule.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(interfaceProvision, /switch-github|switch-vercel/);
  assert.match(interfaceProvision, /Un dépôt GitHub privé est créé pour tout nouveau site/);
  assert.match(interfaceProvision, /Le modèle Expo est disponible ; les autres langages sont conservés comme préférence/);
  assert.match(interfaceProvision, /Vercel n’est pas applicable à une application mobile native/);
  assert.match(routeDeploy, /proxyAdmin/);
  assert.doesNotMatch(routeDeploy, /expo-generic|vercel_project: null|getAdminClient/);
});

test("les choix de type gardent leur apparence, et la fenêtre sort des calques du tableau de bord", () => {
  assert.match(stylesCockpit, /button:not\([^)]*\[data-ui="choice"\]\)/);
  assert.match(interfaceProvision, /data-ui="choice"/);
  assert.match(stylesProvision, /\.typeActif,\s*\.type\.typeActif:hover/);
  assert.match(interfaceProvision, /return createPortal\(/);
  assert.match(stylesProvision, /z-index:\s*1200/);
  assert.match(interfaceProvision, /Application mobile/);
  assert.match(interfaceProvision, /aria-pressed=\{siteType === item\.id\}/);
  assert.match(interfaceProvision, /const vercelApplicable = !modeDepotExistant && siteType !== "application"/);
  assert.match(interfaceProvision, /Nouveau projet/);
});

test("la fenêtre de provisionnement utilise les tokens et des cibles tactiles cohérentes", () => {
  assert.match(stylesProvision, /\.voile::backdrop\s*\{[^}]*background:\s*var\(--voile\)/s);
  assert.match(stylesProvision, /\.boite\s*\{[^}]*border-radius:\s*var\(--rayon\)/s);
  assert.match(stylesProvision, /\.filtreModele\s*\{[^}]*min-height:\s*var\(--cible-tactile\)/s);
  assert.match(
    stylesProvision,
    /\.boutonPrimaire,\s*\.boutonSecondaire\s*\{[^}]*min-height:\s*var\(--cible-tactile\)/s,
  );
  assert.doesNotMatch(stylesProvision, /#[0-9a-f]{3,8}\b|rgba?\(/i);
});

test("les quatre types autorisés sont décrits sans promettre un modèle métier prêt à l’emploi", () => {
  const typesContrat = contratTypesSite.match(/export const TYPES_SITE = \[([^\]]+)\] as const/)?.[1];
  const declaration = interfaceProvision.match(/const TYPES_INFOS:.*?= \[([\s\S]*?)\n\];/);
  assert.ok(typesContrat);
  assert.ok(declaration);

  const idsAutorises = [...typesContrat.matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort();
  const idsCartes = [...declaration[1].matchAll(/\{ id: "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(idsCartes, ["vitrine", "boutique", "custom", "application"]);
  assert.deepEqual([...idsCartes].sort(), idsAutorises);

  assert.match(declaration[1], /label: "Site vitrine", categorie: "Présentation", desc: "Marque, services et réalisations\."/);
  assert.match(declaration[1], /label: "Boutique en ligne", categorie: "Commerce", desc: "Catalogue ; paiement à configurer\."/);
  assert.match(declaration[1], /label: "Plateforme sur mesure", categorie: "Sur mesure", desc: "Base pour un outil métier\."/);
  assert.match(declaration[1], /label: "Application mobile", categorie: "Mobile", desc: "Base Expo ; autres langages à initialiser\."/);
  assert.match(interfaceProvision, /aria-pressed=\{siteType === item\.id\}/);
  assert.match(interfaceProvision, /aria-label="Filtrer les modèles"/);
  assert.match(interfaceProvision, /const FILTRES_MODELES: \{ id: FiltreModele; label: string \}\[\]/);
  assert.match(interfaceProvision, /id: "web", label: "Web"/);
  assert.match(interfaceProvision, /id: "mobile", label: "Mobile"/);
  assert.match(interfaceProvision, /if \(filtre\.id === "mobile" && siteType !== "application"\) setSiteType\("application"\)/);
  assert.match(interfaceProvision, /if \(filtre\.id === "web" && siteType === "application"\) setSiteType\("vitrine"\)/);
  assert.match(interfaceProvision, /filtreModele === "mobile" \? item\.id === "application" : item\.id !== "application"/);
  assert.match(interfaceProvision, /FILTRES_MODELES\.map\(\(filtre\)/);
  assert.match(stylesProvision, /\.filtresModeles\s*\{/);
  assert.match(stylesProvision, /\.types\s*\{[^}]*grid-template-columns:\s*repeat\(2/s);
  assert.match(stylesProvision, /\.typeActif \.typeCase/);
});

test("les accès requis sont vérifiés avant de créer un client", () => {
  // Verification de configuration et creation : mgs-vps, avant toute
  // ecriture. La console verifie d'abord permission, role secrets et code
  // personnel, puis relaie.
  const permission = routeProvision.indexOf('requirePlatformPermission(request, "sites.provision")');
  const secrets = routeProvision.indexOf('roleAutorisePermission(authorization.role, "secrets.manage")');
  const relais = routeProvision.indexOf("proxyAdmin(request, { chemin: CHEMIN, body: corps })");
  assert.ok(permission !== -1 && secrets !== -1 && relais !== -1);
  assert.ok(permission < relais && secrets < relais);
  assert.match(routeProvision, /exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(routeProvision, /verifierConfigurationProvisionnement|\.rpc\(|getAdminClient/);
  assert.doesNotMatch(routeDeploy, /Le jeton Vercel ne donne pas accès au compte|getAdminClient/);
});

test("l’invitation sans URL attend le déploiement Vercel quand il est demandé", () => {
  // Invitation differee / immediate : decidee par mgs-vps ; les routes
  // console ne creent plus aucun compte d'authentification.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.match(routeDeploy, /proxyAdmin/);
  assert.doesNotMatch(routeProvision, /invitationDifferee|auth\.admin\.createUser|tenant_memberships|getAdminClient/);
  assert.doesNotMatch(routeDeploy, /inviterResponsable|getAdminClient/);
});

test("un dépôt GitHub existant devient un client en le reliant à son projet Vercel", () => {
  assert.match(panneauDeveloppement, /Créer un client depuis un dépôt/);
  assert.match(panneauDeveloppement, /modeInitial=\{modeCreationSite\}/);
  assert.match(interfaceProvision, /existing_github_repository: depotGithubExistant\.trim\(\)/);
  assert.match(interfaceProvision, /github_compte_id: compteGitHubSelectionne/);
  assert.match(interfaceProvision, /Le dépôt n’est pas modifié/);
  assert.match(interfaceProvision, /les variables MGS_\* sont posées sur le projet Vercel existant et une relance de production est demandée/);
  assert.match(interfaceProvision, /relier_vercel_projet: analyseDepot\.vercel\.projet\.nom/);
  assert.match(interfaceProvision, /PROJET_VERCEL_REQUIS|Aucun projet Vercel n’est lié à ce dépôt/);
  // Verification du depot et refus "deja associe" : mgs-vps. La console
  // garde le verrou `github.manage` des qu'un depot existant est demande.
  assert.match(routeProvision, /demandeDepotExistant\(corps\)/);
  assert.match(routeProvision, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(routeProvision, /jetonCompte|provider_repository_write|\.rpc\(|api\.github\.com|getAdminClient/);
});

test("le dépôt se choisit depuis une liste GitHub recherchable et paginée", () => {
  assert.match(interfaceProvision, /inclure_non_lies: "true"/);
  assert.match(interfaceProvision, /provider: "github"/);
  assert.match(interfaceProvision, /github_page: String\(pageDepotGitHub\)/);
  assert.match(interfaceProvision, /type="search"[\s\S]{0,180}rechercheDepotGitHub/);
  assert.match(interfaceProvision, /disabled=\{depot\.site_associe\}/);
  assert.match(interfaceProvision, /setPageDepotGitHub\(pageSuivanteDepotGitHub\)/);
  assert.match(interfaceProvision, /aria-pressed=\{selectionne\}/);
  assert.match(stylesCockpit, /main\.dashboard select,\s*dialog select \{[\s\S]{0,600}appearance: none/);
  assert.match(stylesCockpit, /main\.dashboard select:focus-visible/);
  assert.match(stylesCockpit, /@media \(max-width: 700px\)[\s\S]{0,180}min-height: var\(--cible-tactile\)/);
  assert.match(stylesCockpit, /main\.dashboard :is\(button, \[role="tab"\], \[role="option"\]\)\[aria-pressed="true"\]/);
  assert.match(stylesCockpit, /main\.dashboard input\[type="radio"\]/);
  assert.match(stylesProvision, /\.optionDepotActive/);
  assert.match(routeProviders, /inclure_non_lies[\s\S]{0,260}"github\.manage"/);
  // L'inventaire (dont la resolution du jeton du compte choisi) est servi par mgs-vps.
  assert.match(routeProviders, /proxyAdmin\(request, \{[\s\S]{0,120}"\/v1\/admin\/development\/providers"/);
});

test("le callback central transmet les liens d’invitation et de confirmation au site", () => {
  // Le site est resolu aupres de mgs-vps par son UUID ; le jeton transmis
  // au callback du site est le jeton magique Better Auth (`token`),
  // jamais l'ancien token_hash Supabase.
  assert.match(routeSiteCallback, /\/v1\/public\/sites\//);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("token", token\)/);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("next", "\/admin"\)/);
  assert.doesNotMatch(routeSiteCallback, /token_hash|typeOtpAutorise|getAdminClient/);
});

test("les comptes invites sont rattaches au tenant demande, pas au tenant Faso Mode par defaut", () => {
  // Les metadonnees du compte invite (`tenant` derive du slug) sont posees
  // par mgs-vps ; la migration du trigger a ete supprimee avec `supabase/`.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(routeProvision, /metadonneesCompte|inviteUserByEmail|getAdminClient/);
});

test("un responsable déjà inscrit reçoit un lien de connexion vers le site créé", () => {
  assert.match(routeDeploy, /proxyAdmin/);
  assert.match(routeProvision, /proxyAdmin/);
  assert.doesNotMatch(routeDeploy, /auth-email-start|envoyerLienConnexionClient|getAdminClient/);
  assert.doesNotMatch(routeProvision, /auth\.resend|getAdminClient/);
});

test("l’interface distingue les ressources créées du statut de déploiement confirmé", () => {
  assert.match(interfaceProvision, /Déploiement Vercel/);
  assert.match(interfaceProvision, /Relance de production non confirmée/);
  assert.match(interfaceProvision, /statutDeploiement\(data\.deploiement\.deployment_status\)/);
  assert.match(interfaceProvision, /attend la confirmation de Vercel/);
  assert.match(interfaceProvision, /invitationConfirmee/);
  assert.match(interfaceProvision, /à confirmer/);
  assert.doesNotMatch(interfaceProvision, /Chaque ressource est créée séparément et reste facultative/);
  assert.doesNotMatch(interfaceProvision, /100% automatique|déploiement instantané/i);
});

test("les ressources existantes ne sont reprises que si la base les associe au même site", () => {
  // Lecture des ressources existantes, reprise (`lien_existant`) et ordre
  // lecture-puis-creation : mgs-vps. La route deploy relaie GET et POST.
  assert.match(routeDeploy, /const CHEMIN = "\/v1\/admin\/sites\/deploy"/);
  assert.match(routeDeploy, /proxyAdmin\(request, \{[\s\S]{0,160}chemin: CHEMIN/);
  assert.doesNotMatch(routeDeploy, /githubRequestOptionnel|projetVercelOptionnel|lien_existant|getAdminClient/);
});

test("un nom deja pris est signale avant toute creation", () => {
  // Disponibilite du nom, suggestions et code `NOM_DEJA_UTILISE` : mgs-vps,
  // avant toute creation. L'ecran garde la reprise sur proposition.
  assert.match(routeDeploy, /proxyAdmin/);
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(routeDeploy, /verifierDisponibiliteNom|proposerNomsLibres|getAdminClient/);
  assert.doesNotMatch(routeProvision, /NOM_DEJA_UTILISE|\.rpc\(|getAdminClient/);
  assert.match(interfaceProvision, /setSuggestionsNom/);
  assert.match(interfaceProvision, /reprendreNom/);
});

test("la reprise d’un nom disponible actualise l’ancienne adresse Vercel", () => {
  assert.match(interfaceProvision, /actualiserAdresseVercelPourNom\(siteUrl, siteName \|\| name, suggestion\)/);
});

test("l’interface ne présente pas un compte client non invité comme prêt à se connecter", () => {
  assert.match(interfaceProvision, /accesClient\.invitation_sent/);
  assert.match(interfaceProvision, /accesClient\.existing_account/);
  assert.match(interfaceProvision, /Aucune invitation n’a été confirmée[\s\S]{0,100}ne peut pas encore activer son accès/i);
  assert.match(interfaceProvision, /role=\{accesClient\.invitation_sent \? "status" : "alert"\}/);
  assert.match(interfaceProvision, /!vercelApplicable[\s\S]{0,600}required[\s\S]{0,300}pattern="https:\/\/\.\+"/);
  assert.match(interfaceProvision, /portail web client relié à l’application/i);
});

test("le nettoyage d’un provisionnement échoué supprime les sites avant l’espace", () => {
  // Le nettoyage (sites avant l'espace, `tenant_id` non cascaded) est fait
  // par mgs-vps ; la console ne supprime plus rien en base.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(routeProvision, /supprimerEspaceIncomplet|\.from\("sites"\)|\.from\("tenants"\)|getAdminClient/);
});

test("les suppressions directes de sites et d’espaces sont refusées par le service au profit de l’archivage", () => {
  // `mgs-vps` refuse `kind: site` et `kind: tenant` avec 409. La console ne
  // contient plus aucun chemin de suppression sur ces tables.
  assert.match(routeAdmin, /chemin: "\/v1\/admin"/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)|\.from\("tenants"\)|\.delete\(/);
});
