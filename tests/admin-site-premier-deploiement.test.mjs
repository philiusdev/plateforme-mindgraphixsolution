import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const operations = lire("../components/admin/operations-site.tsx");
const fiche = lire("../components/admin/fiche-site.tsx");
const routeDeploy = lire("../app/api/admin/sites/deploy/route.ts");

// Tranche « aucun projet Vercel » : du retour anticipé au bloc Redéploiement.
const debutGuide = operations.indexOf("if (!vercelProjectId) {");
const finGuide = operations.indexOf("{/* ------------ Redeploiement ------------ */}");
const trancheGuide = operations.slice(debutGuide, finGuide);

test("le guide de premier déploiement ne s'affiche que sans projet Vercel", () => {
  assert.ok(debutGuide > 0 && finGuide > debutGuide, "branche sans projet introuvable");
  // La fiche passe le projet lu dans l'overview déjà chargé, sans appel nouveau.
  assert.match(fiche, /const vercelProjectIdPourOperations = detail\?\.development\?\.vercel_project_id \?\? null;/);
  assert.match(fiche, /vercelProjectId=\{vercelProjectIdPourOperations\}/);
  assert.match(trancheGuide, /Ce site n’est pas encore déployé sur Vercel/);
  assert.match(trancheGuide, /Déployer sur Vercel/);
  // Ni redéploiement, ni variables, ni domaines avant que le projet existe :
  // aucun bouton ne peut mener à un refus fournisseur ou à une 404.
  assert.doesNotMatch(trancheGuide, /Redéployer en production|Afficher les variables|Afficher les domaines/);
  assert.match(trancheGuide, /deviennent disponibles une fois le projet créé/);
});

test("le payload de reprise est minimal et passe par le code personnel", () => {
  // Le demandeur partage (operations-site.tsx, appele par la fiche et par
  // la liste) porte le payload exact de la reprise.
  assert.match(operations, /export function demanderPremierDeploiement\(/);
  assert.match(
    operations,
    /fetchAvecReauthentification\("\/api\/admin\/sites\/deploy", \{[\s\S]{0,200}body: JSON\.stringify\(\{ site_id: args\.site\.id, reprise: true \}\)/,
  );
  // Échap de la boîte de code : ni succès ni erreur affichés.
  assert.match(operations, /if \(estAnnulationStepUp\(reponse\)\) return;/);
  // La route console exige les deux droits et ré-authentifie avant le relais.
  assert.match(routeDeploy, /requirePlatformPermission\(request, "sites\.provision"\)/);
  assert.match(routeDeploy, /roleAutorisePermission\(authorization\.role, "secrets\.manage"\)/);
  assert.match(routeDeploy, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeDeploy, /const CHEMIN = "\/v1\/admin\/sites\/deploy";/);
});

test("la confirmation annonce le renouvellement des identifiants", () => {
  assert.match(operations, /libelleConfirmer: "Déployer sur Vercel"/);
  assert.match(operations, /seront renouvelés \(l’ancien secret cessera de fonctionner\)/);
  assert.match(operations, /le dépôt GitHub et le projet Vercel seront créés/);
  assert.match(operations, /premier déploiement production démarrera/);
});

test("le bouton suit exactement la garde de la route (provision + secrets)", () => {
  assert.match(
    fiche,
    /sitesProvision:\s*\n?\s*roleAutorisePermission\(role, "sites\.provision"\) &&\s*\n?\s*roleAutorisePermission\(role, "secrets\.manage"\)/,
  );
  assert.match(trancheGuide, /disabled=\{!permissions\.sitesProvision \|\| premierDeploiementEnCours \|\| vercelIndisponible\}/);
  assert.match(trancheGuide, /title=\{\s*vercelIndisponible\s+\?\s*motifVercelIndisponible\s*:\s*permissions\.sitesProvision\s+\?\s*undefined\s*:/);
  assert.match(trancheGuide, /Premier déploiement réservé au propriétaire de la plateforme/);
});

test("le succès affiche le lien renvoyé (website_url) et l'état, jamais un identifiant", () => {
  // Champs réellement renvoyés par la reprise mgs : website_url, deployment_status.
  assert.match(operations, /website_url: typeof corps\?\.website_url === "string" \? corps\.website_url : null/);
  assert.match(operations, /deployment_status: typeof corps\?\.deployment_status === "string" \? corps\.deployment_status : null/);
  assert.match(operations, /already_configured: corps\?\.already_configured === true/);
  assert.match(operations, /const lienPremierDeploiement = premierDeploiement \? urlHttpExterne\(premierDeploiement\.website_url\) : null;/);
  assert.match(operations, /href=\{lienPremierDeploiement\}/);
  assert.match(operations, /statutLisible\(premierDeploiement\.deployment_status\)/);
  assert.match(operations, /Nouveau lien :/);
  // Cas already_configured (200) : message adapté, pas de faux déploiement.
  assert.match(operations, /Projet déjà configuré pour/);
  // Les identifiants renouvelés de la réponse de reprise ne sont ni lus ni affichés.
  assert.doesNotMatch(operations, /\.credential\b|corps\.secret|premierDeploiement\.secret|credential\?\.(key|secret)/);
  // Le lien survit au rechargement : l'état vit dans la fiche, pas dans le panneau démonté.
  assert.match(operations, /onPremierDeploiementChange\?\.\(\{/);
  assert.match(fiche, /const \[premierDeploiement, setPremierDeploiement\] = useState<PremierDeploiement \| null>\(null\);/);
  assert.match(fiche, /premierDeploiement=\{premierDeploiement\}/);
  assert.match(fiche, /onPremierDeploiementChange=\{setPremierDeploiement\}/);
});

test("après succès, la fiche se recharge (overview + intégrations) via onOperationsChange", () => {
  // Le demandeur partage rend la main via onSucces ; la fiche y branche
  // son onOperationsChange, la liste son rechargement de page.
  assert.match(operations, /args\.onSucces\?\.\(\);/);
  assert.match(operations, /onSucces: onOperationsChange,/);
  assert.match(
    fiche,
    /onOperationsChange=\{\(\) => \{\s*\n?\s*setTentative\(\(valeur\) => valeur \+ 1\);/,
  );
  assert.match(fiche, /setTentativeIntegrations\(\(valeur\) => valeur \+ 1\);/);
  assert.match(fiche, /armerRafraichissement\(\);/);
});

test("les erreurs mgs sont propagées telles quelles, sans faux succès", () => {
  // 503 PROVIDER_ABSENT, 502 fournisseur, 409… : le proxy rend { error: string }.
  assert.match(
    operations,
    /throw new Error\(typeof corps\?\.error === "string" \? corps\.error : "Le premier déploiement a échoué\."\);/,
  );
  assert.match(operations, /args\.onErreur\?\.\(cause instanceof Error \? cause\.message : "Le premier déploiement a échoué\."\)/);
  assert.match(operations, /onErreur: \(message\) => setErreur\(message\),/);
  assert.match(trancheGuide, /role="alert"/);
  // Aucun lien n'est inventé côté client.
  assert.doesNotMatch(operations, /`https:\/\/\$\{[^}]*\}\.vercel\.app`/);
});

test("sans dépôt, l'avertissement GitHub renvoie au déploiement guidé de la fiche", () => {
  assert.match(fiche, /Aucun dépôt GitHub n’est associé à ce site\. Déployez d’abord le site sur Vercel dans les opérations/);
  assert.doesNotMatch(fiche, /Créez d’abord le projet depuis la console/);
});
