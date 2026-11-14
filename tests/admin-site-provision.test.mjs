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
const stylesCockpit = readFileSync(
  new URL("../app/cockpit-design.css", import.meta.url),
  "utf8",
);
const routeAdmin = readFileSync(
  new URL("../app/api/admin/route.ts", import.meta.url),
  "utf8",
);
const routeSiteCallback = readFileSync(
  new URL("../app/auth/site-callback/route.ts", import.meta.url),
  "utf8",
);
const migrationTenantAuth = readFileSync(
  new URL("../supabase/migrations/202611060001_tenant_metadata_auth.sql", import.meta.url),
  "utf8",
);

test("le provisionnement déclenche l’automatisation serveur uniquement à la demande", () => {
  assert.match(routeProvision, /auto_deploy/);
  assert.match(routeProvision, /creerProjet/);
  assert.match(routeProvision, /configurationPrete/);
  assert.match(interfaceProvision, /create_github: modeDepotExistant \? false : creerDepotGithub/);
  assert.match(interfaceProvision, /deploy_vercel: vercelApplicable/);
  assert.match(interfaceProvision, /data\.deploiement/);
  assert.match(routeProvision, /adresseCompatibleAvecProjet\(input\.url \|\| null, input\.site_name\)/);
  assert.doesNotMatch(interfaceProvision, /fetch\("\/api\/admin\/sites\/deploy"/);
});

test("le type et le nom du site sont transmis au modèle Vercel", () => {
  assert.match(routeProvision, /site_type: input\.site_type/);
  assert.match(routeDeploy, /site_type: typeSite\.data/);
  assert.match(routeDeploy, /key: "MGS_SITE_NAME", value: entrees\.site_name/);
  assert.match(routeDeploy, /key: "MGS_SITE_TYPE", value: entrees\.site_type/);
  assert.match(routeDeploy, /key: "MGS_TEMPLATE_VERSION", value: "1\.3\.0"/);
  assert.match(routeDeploy, /site_type: TypeSite/);
  assert.match(routeDeploy, /z\.enum\(TYPES_SITE\)\.safeParse\(linkedSite\.site_type\)/);
});

test("les applications mobiles créent un dépôt GitHub sans déploiement Vercel", () => {
  assert.match(routeProvision, /input\.site_type !== "application"/);
  assert.match(routeProvision, /programming_language: z\.enum/);
  assert.match(routeProvision, /deployerVercel: deploiementVercelDemande/);
  assert.match(interfaceProvision, /disabled=\{siteType === "application" \|\| !creerDepotGithub\}/);
  assert.match(interfaceProvision, /Le modèle Expo est disponible ; les autres langages sont conservés comme préférence/);
  assert.match(interfaceProvision, /Dépôt GitHub privé/);
  assert.match(interfaceProvision, /application mobile native/);
  assert.match(routeDeploy, /description: descriptionDepot\(entrees\)/);
  assert.match(routeDeploy, /vercel_project: null/);
  assert.match(routeDeploy, /templates\/expo-generic\/mobile\/app\.config\.ts/);
  assert.match(routeDeploy, /templates\/next-generic\/app\/api\/mobile\/config\/route\.ts/);
});

test("les choix de type gardent leur apparence, et la fenêtre sort des calques du tableau de bord", () => {
  assert.match(stylesCockpit, /button:not\([^)]*\[data-ui="choice"\]\)/);
  assert.match(interfaceProvision, /data-ui="choice"/);
  assert.match(stylesProvision, /\.typeActif,\s*\.type\.typeActif:hover/);
  assert.match(interfaceProvision, /return createPortal\(/);
  assert.match(stylesProvision, /z-index:\s*1200/);
  assert.match(interfaceProvision, /Application mobile/);
  assert.match(interfaceProvision, /aria-pressed=\{siteType === item\.id\}/);
  assert.match(interfaceProvision, /setDeployerSurVercel\(false\)/);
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
  const verification = routeProvision.indexOf("await verifierConfigurationProvisionnement(config)");
  const verificationGithub = routeProvision.indexOf("await verifierConfigurationGithubProvisionnement(config");
  const creation = routeProvision.indexOf('admin.rpc("provisionner_site_client"');
  assert.ok(verification !== -1 || verificationGithub !== -1);
  assert.notEqual(creation, -1);
  assert.ok(Math.max(verification, verificationGithub) < creation);
  assert.match(routeDeploy, /Le jeton Vercel ne donne pas accès au compte/);
  assert.match(routeProvision, /if \(!deploiementVercelDemande && !input\.url && !depotExistantDemande\)/);
  assert.match(routeProvision, /deploiementVercelDemande && !adresseCompatibleAvecProjet\(input\.url \|\| null, input\.site_name\)/);
});

test("l’invitation sans URL attend le déploiement Vercel quand il est demandé", () => {
  assert.match(routeProvision, /const invitationDifferee = !userId && !input\.url && deploiementVercelDemande/);
  assert.match(routeProvision, /inviterResponsable: invitationDifferee/);
  assert.match(routeDeploy, /if \(entrees\.inviterResponsable\)/);
  assert.match(routeDeploy, /client_user_id: clientUserId/);
  assert.match(routeProvision, /if \(deploiement\.client_user_id\)/);
  assert.match(routeProvision, /if \(!userId && invitationDifferee\)[\s\S]{0,350}admin\.auth\.admin\.createUser/);
  assert.match(routeProvision, /if \(userId\)[\s\S]{0,220}tenant_memberships/);
});

test("un dépôt GitHub existant peut devenir un nouveau client sans être modifié ni déployé", () => {
  assert.match(panneauDeveloppement, /Créer un client depuis un dépôt/);
  assert.match(panneauDeveloppement, /modeInitial=\{modeCreationSite\}/);
  assert.match(interfaceProvision, /existing_github_repository: depotGithubExistant\.trim\(\)/);
  assert.match(interfaceProvision, /github_compte_id: compteGitHubSelectionne/);
  assert.match(interfaceProvision, /Le dépôt n’est ni modifié ni déployé/);
  assert.match(routeProvision, /existing_github_repository: z\.string\(\)/);
  assert.match(routeProvision, /jetonCompte\(input\.github_compte_id, authorization\.email, "github"\)/);
  assert.match(routeProvision, /provider_repository_write/);
  assert.match(routeProvision, /Ce dépôt GitHub est déjà associé à un site/);
  assert.match(routeProvision, /\.ilike\("github_repository", nomDepotRecherche\)/);
  assert.match(routeProvision, /github_repository: depotExistant\.github_repository/);
  assert.match(routeProvision, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);

  const verificationDepot = routeProvision.indexOf("https://api.github.com/repos/");
  const creationClient = routeProvision.indexOf('admin.rpc("provisionner_site_client"');
  assert.notEqual(verificationDepot, -1);
  assert.notEqual(creationClient, -1);
  assert.ok(verificationDepot < creationClient, "le dépôt doit être vérifié avant de créer le client");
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
  assert.match(routeProviders, /parsed\.data\.inclure_non_lies[\s\S]{0,220}"github\.manage"/);
  assert.match(routeProviders, /parsed\.data\.inclure_non_lies \? undefined : compte\?\.id/);
  assert.match(routeProviders, /jetonCompte\(parsed\.data\.compte_id, authorization\.email, parsed\.data\.provider\)/);
});

test("le callback central transmet les liens d’invitation et de confirmation au site", () => {
  assert.match(routeSiteCallback, /value === "magiclink" \|\| value === "invite" \|\| value === "signup"/);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("token_hash", tokenHash\)/);
  assert.match(routeSiteCallback, /destination\.searchParams\.set\("next", "\/admin"\)/);
});

test("les comptes invites sont rattaches au tenant demande, pas au tenant Faso Mode par defaut", () => {
  assert.match(routeProvision, /const metadonneesCompte = \{ tenant: input\.slug\.replaceAll\("-", "_"\) \}/);
  assert.match(routeProvision, /inviteUserByEmail\(input\.admin_email, \{[\s\S]{0,250}data: metadonneesCompte/);
  assert.equal((routeProvision.match(/user_metadata: metadonneesCompte/g) ?? []).length, 2);
  assert.match(migrationTenantAuth, /new\.raw_user_meta_data->>'tenant'/);
  assert.match(migrationTenantAuth, /where slug = replace\(v_tenant, '_', '-'\)/);
  assert.match(migrationTenantAuth, /if v_tenant in \('faso_mode', 'royal_shop'\) then/);
  assert.match(migrationTenantAuth, /values \(v_tenant_id, new\.id, 'customer'\)/);
});

test("un responsable déjà inscrit reçoit un lien de connexion vers le site créé", () => {
  assert.match(routeDeploy, /auth-email-start/);
  assert.match(routeDeploy, /envoyerLienConnexionClient\(config, entrees\.admin_email, entrees\.site_id\)/);
  assert.match(routeDeploy, /Le lien de connexion n’a pas pu être envoyé/);
  assert.match(routeProvision, /inviterResponsable: invitationDifferee \|\| \(existingAccount && deploiementVercelDemande\)/);
  assert.match(routeProvision, /existingAccount && userId && \(input\.url \|\| depotExistant\) && !deploiementVercelDemande/);
  assert.match(routeProvision, /admin\.auth\.resend\(\{[\s\S]{0,500}type: "signup"/);
});

test("l’interface distingue les ressources créées du statut de déploiement confirmé", () => {
  assert.match(interfaceProvision, /Dépôt GitHub privé/);
  assert.match(interfaceProvision, /Projet et déploiement Vercel/);
  assert.match(interfaceProvision, /auto_deploy/);
  assert.match(interfaceProvision, /attend la confirmation du webhook Vercel/);
  assert.match(interfaceProvision, /Aucun dépôt GitHub ni déploiement Vercel n’a été demandé/);
  assert.doesNotMatch(interfaceProvision, /100% automatique|déploiement instantané/i);
});

test("les ressources existantes ne sont reprises que si la base les associe au même site", () => {
  assert.match(routeDeploy, /\.select\("github_repository,vercel_project_id"\)/);
  assert.match(routeDeploy, /githubRequestOptionnel<\{[\s\S]{0,120}\}>\(`\/repos\/\$\{githubRepository\}`/);
  assert.match(routeDeploy, /projetVercelOptionnel\(config, projetEnregistre \?\? repoName\)/);
  assert.match(routeDeploy, /upsert=true/);
  assert.match(routeDeploy, /lienExistant = true/);
  assert.match(routeDeploy, /lien_existant: lienExistant/);
  assert.match(routeDeploy, /if \(depotExistant && !depotAssocieAuSite\)/);
  assert.match(routeDeploy, /if \(projetExistant && \(!projetEnregistre \|\| projetExistant\.id !== projetEnregistre\)\)/);
  assert.match(routeDeploy, /projetExistant\.link\.org/);
  assert.match(routeDeploy, /\.is\("github_repository", null\)/);
  assert.match(routeDeploy, /\.is\("vercel_project_id", null\)/);
  assert.match(routeDeploy, /if \(site\.github_repository && site\.vercel_project_id\)/);
  const lectureDepot = routeDeploy.indexOf("githubRequestOptionnel<{");
  const generationDepot = routeDeploy.indexOf("/generate`");
  assert.notEqual(lectureDepot, -1);
  assert.notEqual(generationDepot, -1);
  assert.ok(lectureDepot < generationDepot);
  const lectureProjet = routeDeploy.indexOf("projetVercelOptionnel(config, projetEnregistre ?? repoName)");
  const creationProjet = routeDeploy.indexOf("/v11/projects${projectQuery");
  assert.notEqual(lectureProjet, -1);
  assert.notEqual(creationProjet, -1);
  assert.ok(lectureProjet < creationProjet);
  const verificationProjet = routeDeploy.indexOf("if (projetExistant && (!projetEnregistre");
  const miseAJourVariables = routeDeploy.indexOf("await ecrireVariablesVercel");
  assert.ok(verificationProjet < miseAJourVariables);
});

test("un nom deja pris est signale avant toute creation", () => {
  assert.match(routeDeploy, /export async function verifierDisponibiliteNom/);
  assert.match(routeDeploy, /export async function verifierDisponibiliteNomGithub/);
  assert.match(routeDeploy, /proposerNomsLibres/);
  assert.match(routeDeploy, /githubRequestOptionnel<\{ full_name\?: string \}>\(`\/repos\/\$\{repo\}`/);
  assert.match(routeDeploy, /redirect: "manual"/);
  assert.match(routeDeploy, /response\.status >= 300 && response\.status < 400/);
  assert.match(routeProvision, /await verifierDisponibiliteNom\(/);
  assert.match(routeProvision, /await verifierDisponibiliteNomGithub\(config/);
  const verificationNom = routeProvision.indexOf("await verifierDisponibiliteNom");
  const creation = routeProvision.indexOf('admin.rpc("provisionner_site_client"');
  assert.notEqual(verificationNom, -1);
  assert.notEqual(creation, -1);
  assert.ok(verificationNom < creation, "le nom doit etre verifie avant toute ecriture en base");
  assert.match(routeProvision, /code: "NOM_DEJA_UTILISE"/);
  assert.match(routeProvision, /suggestions: disponibilite\.suggestions/);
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
  const debut = routeProvision.indexOf("async function supprimerEspaceIncomplet");
  const fin = routeProvision.indexOf("export async function GET");
  assert.notEqual(debut, -1);
  assert.notEqual(fin, -1);
  const nettoyage = routeProvision.slice(debut, fin);

  const suppressionSites = nettoyage.indexOf('.from("sites")');
  const suppressionEspace = nettoyage.indexOf('.from("tenants")');
  assert.notEqual(suppressionSites, -1);
  assert.notEqual(suppressionEspace, -1);
  assert.ok(
    suppressionSites < suppressionEspace,
    "les sites doivent être supprimés avant l’espace : sites.tenant_id n’est pas en cascade",
  );
  assert.match(nettoyage, /\.eq\("tenant_id", tenantId\)/);
  assert.match(nettoyage, /\.eq\("id", tenantId\)/);
});

test("les suppressions directes de sites et d’espaces sont refusées au profit de l’archivage", () => {
  assert.match(routeAdmin, /kind: z\.literal\("site"\)/);
  assert.match(routeAdmin, /kind: z\.literal\("tenant"\)/);
  assert.match(routeAdmin, /Les sites ne peuvent pas être supprimés[\s\S]{0,180}status: 409/);
  assert.match(routeAdmin, /Les espaces clients ne peuvent pas être supprimés[\s\S]{0,180}status: 409/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)\s*\.delete\(/);
  assert.doesNotMatch(routeAdmin, /\.from\("tenants"\)\s*\.delete\(/);
});
