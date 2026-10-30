import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  sitePeutEtreAuthentifie,
  sitePossedeEspace,
  transitionArchiveSite,
} from "../lib/site-archive-policy.ts";
import {
  blocageSuppressionEspace,
  blocageSuppressionSite,
  confirmationSuppressionValide,
} from "../lib/site-deletion-policy.ts";
import { construireParametres } from "../components/admin/donnees.ts";

const routeArchive = readFileSync(new URL("../app/api/admin/sites/archive/route.ts", import.meta.url), "utf8");
const routeAuth = readFileSync(new URL("../lib/site-auth.ts", import.meta.url), "utf8");
const routeAdmin = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const routeSuppression = readFileSync(
  new URL("../app/api/admin/sites/suppression/route.ts", import.meta.url),
  "utf8",
);
const panneauSites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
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

test("la suppression directe reste refusee, la suppression definitive passe par sa route dediee", () => {
  assert.match(routeAdmin, /if \(kind === "site"\) \{[\s\S]{0,250}status: 409/);
  assert.match(routeAdmin, /if \(kind === "tenant"\) \{[\s\S]{0,250}status: 409/);
  assert.doesNotMatch(routeAdmin, /\.from\("sites"\)\s*\.delete\(/);
  assert.doesNotMatch(routeAdmin, /\.from\("tenants"\)\s*\.delete\(/);

  assert.match(routeSuppression, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeSuppression, /z\.discriminatedUnion\("cible"/);
  assert.match(routeSuppression, /confirmationSuppressionValide/);
  assert.match(routeSuppression, /blocageSuppressionSite/);
  assert.match(routeSuppression, /blocageSuppressionEspace/);
  assert.match(routeSuppression, /journaliserAction/);
  assert.match(routeSuppression, /client\.manage|clients\.manage/);

  assert.match(panneauSites, /onSupprimerSite|onSupprimerEspace|Supprimer le site/);
  assert.doesNotMatch(ficheSite, /onSupprimer|Supprimer ce site/);
});

test("la confirmation de suppression exige le nom exact", () => {
  assert.equal(confirmationSuppressionValide("Atelier Nord", "Atelier Nord"), true);
  assert.equal(confirmationSuppressionValide("Atelier Nord", "  Atelier Nord  "), true);
  assert.equal(confirmationSuppressionValide("Atelier Nord", "atelier nord"), false);
  assert.equal(confirmationSuppressionValide("Atelier Nord", ""), false);
});

test("les factures bloquent la suppression d'un site, les dependances suivent la cascade", () => {
  assert.equal(
    blocageSuppressionSite({ factures: 0, tickets: 3, identifiants: 1, deploiements: 2, webhooks: 1, jobs: 0 }),
    null,
  );
  assert.equal(
    blocageSuppressionSite({ factures: 1, tickets: 0, identifiants: 0, deploiements: 0, webhooks: 0, jobs: 0 })?.code,
    "factures_presentes",
  );
});

test("un espace garde ses sites, son abonnement et ses factures", () => {
  assert.equal(blocageSuppressionEspace({ sites: 0, membres: 2, abonnements: 0, factures: 0 }), null);
  assert.equal(
    blocageSuppressionEspace({ sites: 1, membres: 0, abonnements: 0, factures: 0 })?.code,
    "sites_presents",
  );
  assert.equal(
    blocageSuppressionEspace({ sites: 0, membres: 0, abonnements: 1, factures: 0 })?.code,
    "abonnement_present",
  );
  assert.equal(
    blocageSuppressionEspace({ sites: 0, membres: 0, abonnements: 0, factures: 1 })?.code,
    "factures_presentes",
  );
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
  assert.match(panneauSites, /Rechercher un site/);
  assert.match(panneauSites, /onChangerArchive\(site, action\)/);
  assert.match(panneauSites, /Restaurer le site/);
});
