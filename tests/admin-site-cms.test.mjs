import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const racine = new URL("../", import.meta.url);

function source(path) {
  const url = new URL(path, racine);
  return existsSync(url) ? readFileSync(url, "utf8") : "";
}

function contient(texte, motif, message) {
  assert.ok(motif.test(texte), message);
}

function absent(texte, motif, message) {
  assert.ok(!motif.test(texte), message);
}

function gestionnaire(texte, methode) {
  const debut = texte.indexOf(`export async function ${methode}(`);
  if (debut < 0) return "";
  const suivant = texte.indexOf("export async function ", debut + 1);
  return texte.slice(debut, suivant < 0 ? undefined : suivant);
}

const cmsRoute = source("app/api/admin/sites/[siteId]/cms/route.ts");
const publicationRoute = source("app/api/admin/sites/[siteId]/cms/publish/route.ts");
const versionsRoute = source("app/api/admin/sites/[siteId]/cms/versions/route.ts");
const panneau = source("components/admin-site-cms.tsx");
const fiche = source("components/admin/fiche-site.tsx");
const provisionRoute = source("app/api/admin/sites/provision/route.ts");
const provisionner = source("components/admin/provisionner-site.tsx");

test("les relais CMS gardent les permissions et la reauthentification par operation", () => {
  contient(gestionnaire(cmsRoute, "GET"), /requirePlatformPermission\(request, "sites\.view"\)/, "GET cms exige sites.view");
  contient(gestionnaire(cmsRoute, "PATCH"), /requirePlatformPermission\(request, "sites\.manage"\)/, "PATCH cms exige sites.manage");
  contient(gestionnaire(cmsRoute, "PATCH"), /exigerReauthentification\(request, authorization\.email\)/, "PATCH cms exige la reauthentification");
  contient(gestionnaire(publicationRoute, "POST"), /requirePlatformPermission\(request, "sites\.manage"\)/, "publish exige sites.manage");
  contient(gestionnaire(publicationRoute, "POST"), /exigerReauthentification\(request, authorization\.email\)/, "publish exige la reauthentification");
  contient(gestionnaire(versionsRoute, "GET"), /requirePlatformPermission\(request, "sites\.view"\)/, "GET versions exige sites.view");
  contient(gestionnaire(versionsRoute, "POST"), /requirePlatformPermission\(request, "sites\.manage"\)/, "restore exige sites.manage");
  contient(gestionnaire(versionsRoute, "POST"), /exigerReauthentification\(request, authorization\.email\)/, "restore exige la reauthentification");
});

test("les relais transmettent uniquement les contrats CMS admin de MGS", () => {
  contient(cmsRoute, /\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/cms/, "GET route vers le CMS admin");
  contient(cmsRoute, /\/cms\/draft/, "PATCH route vers le brouillon");
  contient(publicationRoute, /\/cms\/publish/, "POST route vers publication");
  contient(versionsRoute, /\/cms\/versions/, "GET route vers l'historique");
  contient(versionsRoute, /\/cms\/restore/, "POST route vers restauration");
  contient(cmsRoute, /schema_version/, "Le brouillon conserve schema_version");
  contient(versionsRoute, /version_id/, "La restauration accepte version_id");
});

test("la fiche de site ouvre le CMS prive du site et conserve son editeur de code separe", () => {
  contient(fiche, /id: "cms", label: "CMS"/, "La fiche contient la section CMS");
  contient(fiche, /<AdminSiteCms[\s\S]*?siteId=\{site\.id\}[\s\S]*?siteType=\{detail\.site_type\}/, "La fiche cible le site et son type");
  contient(fiche, /EditeurCode/, "L'editeur de code reste present");
  contient(fiche, /section === "development"/, "Le flux code reste separe");
});

test("le panneau limite les modules aux capacites du serveur et signale les cas a revoir", () => {
  contient(panneau, /capabilities\.modules/, "Les modules viennent du serveur");
  contient(panneau, /reviewRequired/, "Les capacites incertaines sont signalees");
  contient(panneau, /CMS_ENTITLEMENT_INDISPONIBLE/, "Le refus de capacites est explicite");
  contient(panneau, /\/cms\/publish/, "La publication utilise le relais prive");
  contient(panneau, /\/cms\/versions/, "L'historique utilise le relais prive");
  contient(panneau, /\/cms\/versions/, "La restauration utilise le relais prive");
  contient(panneau, /Aperçu|Apercu/, "Le panneau permet l'apercu");
  absent(panneau, /dangerouslySetInnerHTML|MGS_SITE_(?:KEY|SECRET)|site_secret/, "Aucun HTML brut ni secret de site dans le panneau");
});

test("le provisionnement relie le site enregistre a ses capacites CMS resolues", () => {
  contient(provisionRoute, /site_id/, "Le site_id inscrit est conservé");
  contient(provisionRoute, /capabilities/, "Les capacites sont jointes a la reponse");
  contient(provisionRoute, /\/cms/, "La resolution consomme l'endpoint CMS admin existant");
  contient(provisionRoute, /chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(resultat\.site_id\)\}\/cms`,\s*method: "GET"/, "La resolution de capacites est une lecture CMS");
  contient(provisionner, /data\.site_id/, "Le modal utilise le site_id retourne");
  contient(provisionner, /data\.capabilities/, "Le modal utilise les capacites retournees");
  contient(provisionner, /cmsProvisionne/, "Le modal stocke les capacites du site cree");
  contient(provisionner, /site_type: siteType/, "Le modal soumet le type de site");
  contient(provisionner, /plan_id: planSelectionne\.id/, "Le modal soumet le forfait choisi");
});

test("l'historique et l'edition CMS restent dans le relais admin prive", () => {
  absent(panneau, /\/api\/v1\/|https?:\/\/[^"` ]+\/v1\//, "Le navigateur ne contacte pas les routes publiques");
  absent(panneau, /NEXT_PUBLIC_|Authorization\s*:/, "Aucun credential backend dans le navigateur");
  contient(panneau, /credentials:\s*"same-origin"/, "Le panneau utilise la session console");
});
