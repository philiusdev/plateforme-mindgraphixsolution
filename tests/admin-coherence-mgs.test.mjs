import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("lecture seule agence : la configuration et la vitrine sont desactivees sans agency.manage, transmis par le tableau de bord", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /peutGerer=\{roleAutorisePermission\(dashboard\.admin_role, "agency\.manage"\)\}/g);
  const config = lire("../components/admin-agency-config.tsx");
  assert.match(config, /<fieldset disabled=\{!peutGerer\}/);
  assert.match(config, /Lecture seule : les modifications de la configuration exigent le droit de gestion de l’agence\./);
  const vitrine = lire("../components/admin-vitrine.tsx");
  assert.match(vitrine, /<fieldset disabled=\{!peutGerer\}/);
  assert.match(vitrine, /Lecture seule : les modifications de la vitrine exigent le droit de gestion de l’agence\./);
});

test("mutations du tableau de bord : POST et DELETE sont relayes comme PATCH (jamais 405)", () => {
  const route = lire("../app/api/admin/route.ts");
  assert.match(route, /export async function POST\(request: Request\) \{[\s\S]{0,300}proxyAdmin\(request, \{ chemin: "\/v1\/admin" \}\)/);
  assert.match(route, /export async function DELETE\(request: Request\) \{[\s\S]{0,300}proxyAdmin\(request, \{ chemin: "\/v1\/admin" \}\)/);
  for (const methode of ["POST", "DELETE"]) {
    const bloc = route.slice(route.indexOf(`export async function ${methode}`));
    assert.match(bloc, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  }
});

test("sante sans session : sites et activite null s'affichent Indisponible, jamais masques", () => {
  const composant = lire("../components/admin/sante-plateforme.tsx");
  assert.match(composant, /afficherMesure\(sante\.sites\?\.total \?\? null\)/);
  assert.match(composant, /afficherMesure\(sante\.sites\?\.tests_perimes \?\? null\)/);
  assert.match(composant, /Activité : Indisponible/);
  assert.doesNotMatch(composant, /\{sante\.sites && \(/);
  assert.doesNotMatch(composant, /\{sante\.activite && \(/);
});

test("formules de facturation : le contrat reel mgs (amount_cents/interval) est lu", () => {
  const panneau = lire("../components/admin-billing-formules.tsx");
  assert.match(panneau, /typeof ligne\.amount_cents === "number" \? ligne\.amount_cents/);
  assert.match(panneau, /ligne\.billing_interval \?\? ligne\.interval/);
  // Sans total par formule renvoye, le total se deduit du compte par statut.
  assert.match(panneau, /Object\.values\(parStatut\)\.reduce/);
});

test("roles de membre : les codes mgs proprietaire/membre sont libelles, pas Droit non lu", () => {
  // Une seule map de role (`espaces-libelles`) : `membre` rend « Membre »
  // partout — liste espaces, registre et fiche client — jamais « Client »,
  // qui designe la personne (charte : Espace client / Site / Client / Boutique).
  const registre = lire("../components/admin/registre-admins.tsx");
  assert.match(registre, /libelleRoleEspace\(membre\.role\)/);
  assert.match(registre, /Droit non lu/);
  const fiche = lire("../components/admin/fiche-client.tsx");
  assert.match(fiche, /libelleRoleEspacePartage\(role\)/);
  const map = lire("../lib/espaces-libelles.ts");
  assert.match(map, /membre: "Membre"/);
  assert.match(map, /customer: "Membre"/);
  assert.match(map, /proprietaire: "Propriétaire"/);
});

test("fiche client : le montant en FCFA (XOF/XAF) est affiche tel quel, sans division par 100", () => {
  const fiche = lire("../components/admin/fiche-client.tsx");
  assert.match(fiche, /DEVISES_SANS_CENTIMES = new Set\(\["XOF", "XAF"\]\)/);
  assert.match(fiche, /formaterMontantEntier\(brut, devise\)/);
});

test("demandes : le transfert a l'agence exige agency.manage, le statut devis suit support.manage", () => {
  const panneau = lire("../components/admin/panneau-demandes.tsx");
  assert.match(panneau, /peutTransfererAgence = roleAutorisePermission\(role, "agency\.manage"\)/);
  assert.match(panneau, /!peutTransfererAgence \? null : \(/);
  assert.match(panneau, /lectureSeule=\{!peutGererSupport\}/);
});

test("paiements du site : sans sites.manage, le panneau reste en lecture seule", () => {
  const panneau = lire("../components/admin/panneau-site-paiements.tsx");
  assert.match(panneau, /\{ siteId, peutGerer = false \}/);
  assert.match(panneau, /disabled=\{!peutGerer\}/);
  assert.match(panneau, /Lecture seule : l’enregistrement des moyens de paiement/);
  const fiche = lire("../components/admin/fiche-site.tsx");
  assert.match(fiche, /peutGerer=\{permissions\?\.sites_manage === true\}/);
});

test("onglet plateforme fantome retire et carte base de donnees gatee par permission", () => {
  const contrat = lire("../components/admin/contrat.ts");
  assert.doesNotMatch(contrat, /\|\s*"plateforme"/);
  assert.doesNotMatch(contrat, /plateforme:\s*"platform_admins\.manage"/);
  assert.doesNotMatch(contrat, /^\s*plateforme:\s*\[\],/m);
  const base = lire("../components/admin/base-de-donnees-production.tsx");
  assert.match(base, /canViewSauvegardes/);
  assert.match(base, /canViewSysteme/);
  assert.match(base, /Réservé aux propriétaires de la plateforme\./);
  const dev = lire("../components/admin/panneau-developpement.tsx");
  assert.match(dev, /canViewSauvegardes=\{canViewSauvegardes\}/);
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /canViewSauvegardes=\{roleAutorisePermission\(role, "platform_admins\.manage"\)\}/);
});

test("proxyAdmin conserve les details des refus partiels apres le message", () => {
  const proxy = lire("../lib/mgs-api/admin-proxy.ts");
  assert.match(proxy, /const detailsBruts = objet\?\.details !== undefined \? objet\.details : freres\.details;/);
  assert.match(proxy, /\.\.\.\(erreur\.details !== undefined \? \{ details: erreur\.details \} : \{\}\)/);
});
