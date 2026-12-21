import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  analyserTypeSiteProvisionne,
  sanitiserReponseProvision,
} from "../lib/admin-site-provision-response.ts";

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
const legacyRoute = source("app/api/admin/sites/[siteId]/cms/legacy-records/route.ts");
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

test("le classement historique par enregistrement reste prive et exige le code personnel pour ecrire", () => {
  const lecture = gestionnaire(legacyRoute, "GET");
  const affectation = gestionnaire(legacyRoute, "POST");
  contient(lecture, /requirePlatformPermission\(request, "sites\.view"\)/, "GET legacy exige sites.view");
  contient(lecture, /\/cms\/legacy-records/, "GET legacy passe par le relais MGS");
  contient(affectation, /requirePlatformPermission\(request, "sites\.manage"\)/, "POST legacy exige sites.manage");
  contient(affectation, /exigerReauthentification\(request, authorization\.email\)/, "POST legacy exige le code personnel");
  contient(affectation, /\/cms\/legacy-records\/assign/, "POST legacy appelle l'affectation MGS");
  contient(affectation, /target_site_id/, "Le site cible est valide par le relais");
  contient(affectation, /identifiantEnregistrementValide\(body\.record_id\)/, "L'identifiant d'enregistrement accepte les IDs texte bornes");
  absent(affectation, /UUID\.test\(body\.record_id\)/, "Les IDs texte ne sont pas limites aux UUID");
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
  contient(panneau, /\/cms\/legacy-records/, "Le classement historique passe par le relais prive");
  contient(panneau, /target_site_id/, "Le classement exige un site cible explicite");
  contient(panneau, /commande_items[\s\S]*faso_commande_items|faso_commande_items[\s\S]*commande_items/, "Les lignes Royal Shop et FasoMode suivent leur commande");
  contient(panneau, /Aperçu|Apercu/, "Le panneau permet l'apercu");
  absent(panneau, /dangerouslySetInnerHTML|MGS_SITE_(?:KEY|SECRET)|site_secret/, "Aucun HTML brut ni secret de site dans le panneau");
});

test("un modele ou un forfait a classifier bloque l'editeur sans toucher au contenu", () => {
  contient(panneau, /PLAN_REQUIRED/, "Un forfait absent est un cas a revoir");
  contient(panneau, /PLAN_INACTIVE/, "Un forfait inactif est un cas a revoir");
  contient(panneau, /Le type de site ou les droits du forfait ne permettent pas de résoudre les capacités CMS/, "Le panneau explique pourquoi le CMS est bloque");
  contient(panneau, /Aucun contenu n’a été modifié/, "Le panneau confirme que les donnees sont conservees");
  contient(panneau, /if \(reviewRequired \|\| capabilities\?\.reviewRequired\)/, "L'editeur ne se monte pas si les capacites exigent une revue");
});

test("la reponse de provisionnement ne conserve que les champs necessaires et non sensibles", () => {
  const safe = sanitiserReponseProvision(
    {
      site_id: "8a0f3192-bcad-4e31-b902-59bd3d45aab1",
      subscription: { plan_id: "plan-pro", secret: "subscription-secret" },
      credential: { key: "site-key", secret: "site-secret" },
      draft: { content: { title: "private draft" } },
      published: { content: { title: "private published data" } },
      history: [{ version_id: "private-version" }],
      arbitrary_admin_data: { token: "admin-token" },
      client_access: {
        email: "admin@example.test",
        invitation_sent: true,
        existing_account: false,
        credential: { secret: "invitation-secret" },
      },
      github_repository: "mgs/client-shop",
      deploiement: {
        github_repository: "mgs/client-shop",
        vercel_project: "client-shop",
        website_url: "https://client-shop.example.test/?token=deployment-url-secret",
        deployment_status: "queued",
        deployment_id: "dpl_123",
        credential: { secret: "deployment-secret" },
      },
      deploiement_erreur: "provider echoed deployment-error-secret",
    },
    {
      siteType: "boutique",
      capabilities: {
        modules: ["pages", "catalogue"],
        limits: { pages: 12, produits: 100 },
        reviewRequired: false,
        token: "capability-secret",
      },
      errorCode: null,
    },
  );

  assert.deepEqual(safe, {
    site_id: "8a0f3192-bcad-4e31-b902-59bd3d45aab1",
    site_type: "boutique",
    subscription: { plan_id: "plan-pro" },
    capabilities: {
      modules: ["pages", "catalogue"],
      limits: { pages: 12, produits: 100 },
      reviewRequired: false,
    },
    client_access: {
      email: "admin@example.test",
      invitation_sent: true,
      existing_account: false,
    },
    github_repository: "mgs/client-shop",
    deploiement: {
      github_repository: "mgs/client-shop",
      vercel_project: "client-shop",
      website_url: "https://client-shop.example.test/",
      deployment_status: "queued",
      deployment_id: "dpl_123",
      via_projet_existant: false,
      invitation_sent: false,
      avertissement: null,
      projet: null,
      url: null,
    },
    deploiement_erreur: "Une étape du déploiement nécessite une vérification.",
  });
  assert.doesNotMatch(JSON.stringify(safe), /site-key|site-secret|private draft|private published|private-version|admin-token|deployment-secret|capability-secret|deployment-url-secret|deployment-error-secret/);
});

test("un modele enregistre inconnu ou absent demande une verification explicite", () => {
  assert.deepEqual(analyserTypeSiteProvisionne("legacy-model"), {
    siteType: null,
    requiresReview: true,
  });
  assert.deepEqual(analyserTypeSiteProvisionne(undefined), {
    siteType: null,
    requiresReview: true,
  });
  assert.deepEqual(analyserTypeSiteProvisionne("vitrine"), {
    siteType: "vitrine",
    requiresReview: false,
  });
});

test("le relais de provisionnement utilise le sanitiseur apres resolution CMS", () => {
  contient(provisionRoute, /sanitiserReponseProvision/, "La reponse de provisionnement passe par l'allowlist");
  contient(provisionRoute, /\/cms/, "La resolution consomme l'endpoint CMS admin existant");
  contient(provisionRoute, /site_type/, "Le type provient de la lecture CMS du site enregistre");
  contient(provisionner, /analyserTypeSiteProvisionne/, "Le modal rend un etat de verification pour un type inconnu");
});

test("l'historique et l'edition CMS restent dans le relais admin prive", () => {
  absent(panneau, /\/api\/v1\/|https?:\/\/[^"` ]+\/v1\//, "Le navigateur ne contacte pas les routes publiques");
  absent(panneau, /NEXT_PUBLIC_|Authorization\s*:/, "Aucun credential backend dans le navigateur");
  contient(panneau, /credentials:\s*"same-origin"/, "Le panneau utilise la session console");
});
