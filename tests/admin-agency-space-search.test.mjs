import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/agency/espaces/route.ts", import.meta.url),
  "utf8",
);
const composant = readFileSync(
  new URL("../components/admin-agency-config.tsx", import.meta.url),
  "utf8",
);

test("la réservation d’une prestation recherche les espaces sur toute la base par pages", () => {
  assert.match(route, /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(route, /\.or\(`name\.ilike\.\$\{motif\},slug\.ilike\.\$\{motif\}`\)/);
  assert.match(route, /\.range\(debut, debut \+ TAILLE_PAGE - 1\)/);
  assert.match(route, /pages = Math\.max\(1, Math\.ceil\(total \/ TAILLE_PAGE\)\)/);
  assert.match(route, /"Cache-Control": "no-store, private"/);
});

test("une prestation hors page affiche son espace sauvegardé et peut être modifiée par recherche", () => {
  assert.match(composant, /tenant_name: ligne\.espace_nom \?\? ""/);
  assert.match(composant, /fetch\(`\/api\/admin\/agency\/espaces\?\$\{parametres\}`/);
  assert.match(composant, /Proposée à tous les espaces/);
  assert.match(composant, /setTenantId|onChange\(\{ tenant_id: espace\.id, tenant_name: espace\.name \}\)/);
  assert.match(composant, /libelle="espaces"/);
  assert.doesNotMatch(composant, /<select[\s\S]{0,300}espaces\.map\(\(espace\) => \(\s*<option/);
});
