import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { appliquerParLots } from "../lib/parallele-borne.ts";

const route = await readFile(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");
const dashboard = await readFile(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");
const suspension = await readFile(new URL("../lib/tenant-public-access.ts", import.meta.url), "utf8");
const vercel = await readFile(new URL("../lib/vercel-protection.ts", import.meta.url), "utf8");
const parallel = await readFile(new URL("../lib/parallele-borne.ts", import.meta.url), "utf8");
const archiveRoute = await readFile(
  new URL("../app/api/admin/sites/archive/route.ts", import.meta.url),
  "utf8",
);
const interfaceEspaces = await readFile(
  new URL("../components/admin/liste-espaces.tsx", import.meta.url),
  "utf8",
);
const migration = await readFile(
  new URL("../supabase/migrations/202611090003_proteger_liens_publics_suspendus.sql", import.meta.url),
  "utf8",
);

test("une suspension publique conserve l’état Vercel d’origine par site", () => {
  assert.match(migration, /tenant_suspension_vercel_sso_protection jsonb/);
  assert.match(migration, /tenant_suspension_vercel_protection_saved boolean/);
  assert.match(suspension, /tenant_suspension_vercel_protection_saved/);
  assert.match(suspension, /PROTECTION_VERCEL_TOUT/);
  assert.match(vercel, /reglerProtectionProjetVercel/);
  assert.match(suspension, /verifierUrlPubliqueSuspendue/);
  assert.match(suspension, /verifierUrlPubliqueAccessible/);
  assert.ok(
    suspension.indexOf("verifierUrlPubliqueSuspendue") <
      suspension.indexOf('changerStatutEnBase(admin, tenantId, "active", "suspended")'),
  );
  assert.ok(
    suspension.indexOf("verifierUrlPubliqueAccessible") <
      suspension.indexOf('changerStatutEnBase(admin, tenantId, "suspended", "active")'),
  );
});

test("la suspension inclut chaque projet associé et refuse les projets partagés", () => {
  assert.match(suspension, /Boolean\(site\.vercel_project_id\)/);
  assert.match(suspension, /verifierProjetsVercelIsoles\(admin, tenantId, groupes\)/);
  assert.match(suspension, /\.neq\("tenant_id", tenantId\)[\s\S]*?\.in\("vercel_project_id", lot\)/);
  assert.match(suspension, /\.is\("tenant_id", null\)[\s\S]*?\.in\("vercel_project_id", lot\)/);
  assert.match(suspension, /Un projet Vercel est rattaché à un autre espace ou sans espace client/);
});

test("une erreur Vercel isolée ne bloque pas la tentative sur les autres projets", () => {
  assert.match(suspension, /let premiereErreur: string \| null = null;/);
  assert.match(suspension, /appliquerParLots\(groupes,/);
  assert.match(parallel, /Promise\.allSettled\(lot\.map\(operation\)\)/);
  assert.match(suspension, /for \(const resultat of resultats\)[\s\S]*?premiereErreur \?\?=/);
  assert.match(suspension, /return premiereErreur;/);
});

test("les changements et rollbacks Vercel sont parallèles mais bornés", () => {
  assert.match(suspension, /const CONCURRENCE_PROJETS_VERCEL = 8/);
  assert.match(suspension, /appliquerParLots\(sitesAvecProjet, CONCURRENCE_PROJETS_VERCEL/);
  assert.match(suspension, /appliquerParLots\(groupes, CONCURRENCE_PROJETS_VERCEL/);
  assert.match(suspension, /annulerModifications[\s\S]*?appliquerParLots\(aRetablir/);
});

test("les lots continuent après un échec et ne dépassent jamais la limite", async () => {
  let actifs = 0;
  let maximum = 0;
  const traites = [];
  const resultats = await appliquerParLots([0, 1, 2, 3, 4], 2, async (element) => {
    traites.push(element);
    actifs += 1;
    maximum = Math.max(maximum, actifs);
    await new Promise((resolve) => setTimeout(resolve, 1));
    actifs -= 1;
    if (element === 2) throw new Error("échec simulé");
  });
  assert.equal(maximum, 2);
  assert.deepEqual(traites, [0, 1, 2, 3, 4]);
  assert.deepEqual(resultats.map((resultat) => resultat.status), [
    "fulfilled",
    "fulfilled",
    "rejected",
    "fulfilled",
    "fulfilled",
  ]);
});

test("la mutation exige le contrôle renforcé et l’accès Vercel vérifié", () => {
  // Rupture assumee (objectif 2026-11 « agir sans confirmation, sauf
  // destructif ») : le controle renforce ne se decide plus via
  // `permission === "billing.manage" || payload.kind === "tenant"` mais via
  // le diagnostic destructeur partage — un espace passe en "suspended" est
  // destructeur (raison suspension_client), la reactivation ne l'est pas.
  assert.match(route, /export const maxDuration = 60/);
  assert.match(route, /diagnostiquerActionDestructrice\(payload\)/);
  assert.match(route, /actionCritique/);
  assert.match(route, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(route, /roleAutorisePermission\(authorization\.role, "vercel\.deploy"\)/);
  assert.match(route, /changerStatutTenantPublic\(supabase, id, statut\)/);
  assert.match(suspension, /sites\.find\(\(site\) => !site\.vercel_project_id\)/);
  assert.match(suspension, /if \(!jetons\.vercelToken\)/);
});

test("un site archivé reste protégé pendant la suspension de son espace", () => {
  assert.match(archiveRoute, /action === "restaurer" && tenantStatus !== "active"/);
  assert.match(suspension, /groupe\.sites\.some\(\(site\) => site\.archived_at !== null\)/);
  assert.match(interfaceEspaces, /confirmer\(reactiver\(espace, onStatut\)\)/);
  assert.match(interfaceEspaces, /Sécuriser les liens/);
  assert.match(suspension, /Cliquez d’abord sur « Sécuriser les liens »/);
  assert.match(suspension, /statutAvant === statut && statut === "active"/);
});

test("sécuriser les liens ne confirme pas à tort une nouvelle suspension", () => {
  assert.match(dashboard, /espace\.status === "suspended"[\s\S]*?Les liens publics de « \$\{espace\.name\} » sont sécurisés ; l’espace reste suspendu/);
});
