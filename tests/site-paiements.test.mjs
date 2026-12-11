import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/paiements/route.ts", import.meta.url),
  "utf8",
);
const brique = readFileSync(
  new URL("../lib/site-paiements.ts", import.meta.url),
  "utf8",
);
const panneau = readFileSync(
  new URL("../components/admin/panneau-site-paiements.tsx", import.meta.url),
  "utf8",
);
const fiche = readFileSync(
  new URL("../components/admin/fiche-site.tsx", import.meta.url),
  "utf8",
);

test("la route exige sites.view (lecture) et sites.manage (écriture) — jamais moins", () => {
  assert.match(route, /requirePlatformPermission\(request, "sites\.view"\)/);
  assert.match(route, /requirePlatformPermission\(request, "sites\.manage"\)/);
});

test("l'origine est vérifiée avant toute écriture (CSRF)", () => {
  assert.match(route, /verifierOrigineMutation\(request\)/);
});

test("le descripteur du magasin est toujours consulté via getAdminClient (service_role), jamais la clé en clair", () => {
  // Le code source ne doit pas porter la clé service_role en clair : elle
  // est uniquement fournie par getAdminClient() côté serveur.
  assert.doesNotMatch(brique, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(brique, /eyJ[A-Za-z0-9_-]{40,}/);
  // La table descripteur est bien lue.
  assert.match(brique, /from\("site_paiements_config"\)/);
});

test("les deux formats de magasin sont pris en charge (table et jsonb_settings)", () => {
  assert.match(brique, /jsonb_settings/);
  assert.match(brique, /editor_kind === "table"/);
  assert.match(brique, /site_settings/);
  assert.match(brique, /payment_methods/);
});

test("les providers sont limités à ORANGE_MONEY, MOOV et WAVE — aucune autre chaîne n'atteint le magasin", () => {
  assert.match(brique, /PROVIDERS_COUVERTS = \["ORANGE_MONEY", "MOOV", "WAVE"\] as const/);
});

test("le journal d'audit est écrit pour chaque écriture, pas pour la lecture (config)", () => {
  // Le journal `site_paiements_mis_a_jour` est ecrit par mgs-vps a chaque
  // ecriture ; la console relaie GET/PATCH sans journaliser elle-meme.
  assert.match(route, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/paiements`/);
  assert.doesNotMatch(route, /journaliserAction|journaliserAccesDonnees\(|getAdminClient|site_paiements_mis_a_jour/);
});

test("le magasin `name unique` est refusé plutôt que dupliqué", () => {
  // Le controle de doublon (`methodeUnique`) est applique par mgs-vps ;
  // la console relaie et rend son 400 tel quel.
  assert.match(route, /proxyAdmin/);
  assert.doesNotMatch(route, /methodeUnique|Doublon|getAdminClient/);
});

test("la fiche du site monte le panneau dans l'onglet Paiements", () => {
  assert.match(fiche, /id: "paiements", label: "Paiements"/);
  assert.match(fiche, /PanneauSitePaiements/);
  assert.match(fiche, /section === "paiements"/);
});

test("le panneau ne porte aucun secret de boutique en clair dans son rendu", () => {
  assert.doesNotMatch(panneau, /sk_|service_role|sb-cfzkeffycmwcigznmjgj-auth-token/);
});
