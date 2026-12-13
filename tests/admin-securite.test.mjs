import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  autorisationsCentreSecurite,
  codeErreurCentreSecurite,
  endpointSecurise,
  paginationCentreSecurite,
  schemaCentreSecuriteAbsent,
  totalExact,
} from "../lib/admin-securite.ts";

test("les deux sections sont autorisees par role cote serveur", () => {
  for (const role of ["owner", "administrator", "read_only"]) {
    assert.deepEqual(autorisationsCentreSecurite(role), { acces: true, identifiants: true });
  }
  for (const role of ["support", "developer", "accounting"]) {
    assert.deepEqual(autorisationsCentreSecurite(role), { acces: false, identifiants: false });
  }
});

test("les endpoints publies n'exposent ni identifiant, ni valeur de requete", () => {
  assert.equal(endpointSecurise("/api/v1/heartbeat"), "/api/v1/heartbeat");
  assert.equal(
    endpointSecurise("/api/v1/agency/requests/123e4567-e89b-12d3-a456-426614174000/devis"),
    "/api/v1/agency/requests/:id/devis",
  );
  assert.equal(endpointSecurise("/api/v1/heartbeat?token=secret"), "Endpoint non reconnu");
  assert.equal(endpointSecurise("/api/v1/private/credential-secret"), "Endpoint non reconnu");
  assert.equal(endpointSecurise("/api/v1/agency/requests/123e4567-e89b-12d3-a456-426614174000/messages/sha256"), "Endpoint non reconnu");
  assert.equal(endpointSecurise(null), "Endpoint non reconnu");
});

test("les codes de schema sont reconnus sans journaliser un message SQL", () => {
  assert.equal(schemaCentreSecuriteAbsent({ code: "42P01", message: "relation private does not exist" }), true);
  assert.equal(schemaCentreSecuriteAbsent({ code: "PGRST205", message: "sensitive details" }), true);
  assert.equal(schemaCentreSecuriteAbsent({ code: "42501", message: "permission denied" }), false);
  assert.equal(schemaCentreSecuriteAbsent({ message: "relation private does not exist" }), false);
  assert.equal(codeErreurCentreSecurite({ code: "PGRST205", message: "secret" }), "PGRST205");
  assert.equal(codeErreurCentreSecurite({ code: "secret value" }), undefined);
});

test("un compte manquant reste indisponible et les pages reflètent le total exact", () => {
  assert.equal(totalExact(null), null);
  assert.equal(totalExact(-1), null);
  assert.equal(totalExact(Number.MAX_SAFE_INTEGER + 1), null);
  assert.equal(totalExact(0), 0);
  assert.deepEqual(paginationCentreSecurite(1_000_001, 10_000, 100), {
    page: 10_000,
    taille: 100,
    total: 1_000_001,
    pages: 10_001,
  });
  assert.deepEqual(paginationCentreSecurite(0, 8, 25), {
    page: 1,
    taille: 25,
    total: 0,
    pages: 1,
  });
});

test("centre de securite : le refus accepte ACCES_REFUSE et INTERDIT, le statut 403 seul ne suffit pas a masquer le code", async () => {
  const composant = await readFile(new URL("../components/admin-securite.tsx", import.meta.url), "utf8");
  assert.match(composant, /status === 403 \|\| code === "ACCES_REFUSE" \|\| code === "INTERDIT"/);
});

test("la console relaie le centre de securite sans lire Supabase", async () => {
  const route = await readFile(new URL("../app/api/admin/securite/route.ts", import.meta.url), "utf8");
  assert.match(route, /requirePlatformPermission\(request, "security\.view"\)/);
  assert.match(route, /proxyAdmin\(request, \{/);
  assert.match(route, /chemin: "\/v1\/admin\/securite"/);
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  // Les sections, les totaux exacts et la selection des colonnes vivent dans
  // `mgs-vps` ; la console ne peut plus exposer une colonne par megarde.
  assert.doesNotMatch(route, /getAdminClient|@supabase|api_request_log|site_credentials|secret_hash|request_ip_hash/);
});
