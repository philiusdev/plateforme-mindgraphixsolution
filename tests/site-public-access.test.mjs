import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  lireProtectionVercel,
  lireCodeErreurVercel,
  protectionVercelIdentique,
  PROTECTION_VERCEL_TOUT,
} from "../lib/site-public-access.ts";

const route = readFileSync(new URL("../app/api/admin/sites/archive/route.ts", import.meta.url), "utf8");
const migration = readFileSync(
  new URL("../supabase/migrations/202610310001_desactivation_publique_archive_site.sql", import.meta.url),
  "utf8",
);
const migrationPause = readFileSync(
  new URL("../supabase/migrations/202611130001_pause_projet_vercel_site.sql", import.meta.url),
  "utf8",
);
const demande = readFileSync(new URL("../components/admin/panneau-demandes.tsx", import.meta.url), "utf8");
const panneauSites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const verificationPublique = readFileSync(
  new URL("../lib/site-public-verification.ts", import.meta.url),
  "utf8",
);
const dashboard = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");

test("la protection Vercel existante se lit sans inventer de réglage", () => {
  assert.deepEqual(lireProtectionVercel(null), { valide: true, protection: null });
  assert.deepEqual(lireProtectionVercel({ deploymentType: "preview" }), {
    valide: true,
    protection: { deploymentType: "preview" },
  });
  assert.deepEqual(lireProtectionVercel({ deploymentType: "unknown" }), { valide: false });
  assert.deepEqual(lireProtectionVercel("all"), { valide: false });
});

test("la politique de fermeture protège tous les déploiements et permet le retour exact", () => {
  assert.deepEqual(PROTECTION_VERCEL_TOUT, { deploymentType: "all" });
  assert.equal(protectionVercelIdentique({ deploymentType: "all" }, PROTECTION_VERCEL_TOUT), true);
  assert.equal(protectionVercelIdentique(null, PROTECTION_VERCEL_TOUT), false);
  // Pose/retrait de la protection et diagnostic Vercel : mgs-vps. La
  // politique partagee (`PROTECTION_VERCEL_TOUT`) reste definie ici.
  assert.match(route, /proxyAdmin\(request, \{ chemin: CHEMIN \}\)/);
  assert.doesNotMatch(route, /ssoProtection: protection|retablirProtectionApresEchec|archive_vercel_sso_protection: protectionAvant|getAdminClient/);
  assert.match(migration, /archive_vercel_sso_protection jsonb/);
  assert.match(migration, /archive_vercel_protection_saved boolean not null default false/);
  assert.match(migrationPause, /archive_vercel_project_paused_before boolean/);
  assert.match(migrationPause, /archive_vercel_pause_state_saved boolean not null default false/);
  assert.match(migrationPause, /archive_suspension_reason text/);
  assert.match(migrationPause, /check \(not archive_vercel_pause_state_saved or archived_at is not null\)/);
  assert.doesNotMatch(route, /archive_public_access_verified: toutesBloquees/);
  assert.match(route, /proxyAdmin/);
  assert.match(dashboard, /suspendu et vérifié/);
  assert.match(verificationPublique, /lookupDns\(hostname, \{ all: true, family: 4, verbatim: true \}\)/);
  assert.match(verificationPublique, /adresseIpv4Publique/);
  assert.doesNotMatch(verificationPublique, /fetch\(/);
  assert.match(migration, /'total_sites', \(select count\(\*\) from public\.sites where archived_at is null\)/);
  assert.match(migration, /'live_sites', \(select count\(\*\) from public\.sites where archived_at is null and reachable is true\)/);
  assert.match(migration, /'unreachable_sites', \(select count\(\*\) from public\.sites where archived_at is null and reachable is false\)/);
});

test("les diagnostics Vercel ne conservent qu’un code d’erreur sûr", () => {
  assert.equal(lireCodeErreurVercel({ error: { code: "forbidden" } }), "forbidden");
  assert.equal(lireCodeErreurVercel({ error: { code: "token expired" } }), null);
  assert.equal(lireCodeErreurVercel({ error: { message: "private details" } }), null);
  assert.equal(lireCodeErreurVercel(null), null);
});

test("les modifications Vercel sont limitées aux rôles autorisés et vérifiées avant confirmation", () => {
  assert.match(route, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(route, /roleAutorisePermission\(authorization\.role, "vercel\.deploy"\)/);
  // Application et reverification de la protection : mgs-vps, apres le
  // code personnel exige par la console.
  assert.match(route, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: CHEMIN \}\)/);
  assert.doesNotMatch(route, /reglerProtectionVercel|protectionVercelIdentique\(verifiee|\.delete\(|getAdminClient/);
  assert.match(panneauSites, /Archiver le site/);
});

test("l’archive d’une demande ne coupe pas le site client", () => {
  assert.match(demande, /sans la supprimer ni désactiver le site client/);
});

test("la sonde publique épingle l'IPv4 sans casser autoSelectFamily", () => {
  // Node >= 20 appelle le callback `lookup` avec `all: true` (autoSelectFamily) :
  // un callback mono-adresse faisait echouer la requete en ERR_INVALID_IP_ADDRESS
  // et annulait chaque suspension ou réactivation.
  assert.match(verificationPublique, /options\?\.all\) callback\(null, \[\{ address: adresse, family: 4 \}\]\)/);
  assert.match(verificationPublique, /else callback\(null, adresse, 4\)/);
});
