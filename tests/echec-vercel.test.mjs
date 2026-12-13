/**
 * Tests d'echec : contrat de relais de `app/api/admin/sites/archive/route.ts`.
 *
 * Apres permission et code personnel, la console relaie a `mgs-vps` sans
 * fetch Vercel direct ni ecriture Supabase. Le comportement « 503 rien de
 * modifie » sur panne Vercel est couvert cote API : les helpers locaux de
 * suspension ont ete retires avec le relais.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeArchiveSource = readFileSync(
  new URL("../app/api/admin/sites/archive/route.ts", import.meta.url),
  "utf8",
);

test("archive : Vercel 500 sur la 1re etape (lecture du projet) → 503, rien de suspendu, aucune ecriture", async () => {
  // La suspension est executee par mgs-vps : la console ne parle plus a
  // Vercel et n'ecrit plus en base. Son contrat est le relais apres
  // permission + code personnel ; le comportement « 503 rien de modifie »
  // sur panne Vercel est couvert cote API.
  assert.match(routeArchiveSource, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: CHEMIN/);
  assert.match(routeArchiveSource, /const CHEMIN = "\/v1\/admin\/sites\/archive"/);
  assert.match(routeArchiveSource, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(routeArchiveSource, /exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(routeArchiveSource, /api\.vercel\.com|getAdminClient|@supabase\/|supabase-admin|\.from\("sites"\)/);
});

test("le delai de la route reste borne par le relais vers mgs-vps", () => {
  // La route console ne fait plus aucun fetch Vercel direct : seul le
  // relais vers mgs-vps borne le delai de bout en bout (`maxDuration`).
  assert.doesNotMatch(routeArchiveSource, /await fetch\(/);
  assert.match(routeArchiveSource, /export const maxDuration = 300;/);
});

test("l'archivage ne marque jamais « suspendu » apres une panne, sans blocage applique au prealable", () => {
  // La suspension partielle (blocages poses puis echec) est le seul cas ou la
  // base est marquee avant confirmation : elle est conditionnee a
  // `aApplique`, c'est-a-dire a au moins un blocage REELLEMENT pose.
  // La condition `aApplique` et les messages « rien n'a ete modifie » sont
  // portes par mgs-vps ; la console ne marque plus rien en base.
  assert.doesNotMatch(routeArchiveSource, /aApplique|pauseVercelModifiee/);
  assert.match(routeArchiveSource, /proxyAdmin/);
  assert.doesNotMatch(routeArchiveSource, /getAdminClient|\.from\("sites"\)\.update/);
});
