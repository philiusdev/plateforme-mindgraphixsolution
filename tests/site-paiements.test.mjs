import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/paiements/route.ts", import.meta.url),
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

test("la fiche du site monte le panneau dans l'onglet Paiements", () => {
  assert.match(fiche, /id: "paiements", label: "Paiements"/);
  assert.match(fiche, /PanneauSitePaiements/);
  assert.match(fiche, /section === "paiements"/);
});

test("le panneau ne porte aucun secret de boutique en clair dans son rendu", () => {
  assert.doesNotMatch(panneau, /sk_|service_role|sb-cfzkeffycmwcigznmjgj-auth-token/);
});
