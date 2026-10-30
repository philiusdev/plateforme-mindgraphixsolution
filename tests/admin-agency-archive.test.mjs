import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const route = await readFile(new URL("../app/api/admin/agency/requests/route.ts", import.meta.url), "utf8");
const composant = await readFile(new URL("../components/admin-agency-requests.tsx", import.meta.url), "utf8");
const modele = await readFile(new URL("../lib/agency-requests.ts", import.meta.url), "utf8");
const migration = await readFile(
  new URL("../supabase/migrations/202610300001_archivage_demandes_et_tickets.sql", import.meta.url),
  "utf8",
);

test("la file filtre par defaut les demandes actives et permet de consulter les archives", () => {
  assert.match(route, /archive:\s*z\.enum\(\["actifs",\s*"archives",\s*"tous"\][\s\S]*?\.default\("actifs"\)/);
  assert.match(route, /filtres\.archive === "actifs"[\s\S]*?\.is\("archived_at", null\)/);
  assert.match(route, /filtres\.archive === "archives"[\s\S]*?\.not\("archived_at", "is", null\)/);
  assert.match(composant, /<option value="archives">Demandes archivées<\/option>/);
  assert.match(composant, /<option value="tous">Toutes les demandes<\/option>/);
  assert.match(composant, /filtres\.archive === "archives" \|\| onglet === "toutes" \? triees : aTraiter/);
});

test("archiver ou restaurer exige agency.manage et borne lecture et ecriture au tenant", () => {
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /exigerEspaceAdmin\(request, "agency\.manage"\)/);
  assert.match(patch, /verification = verification\.in\("tenant_id", agent\.portee\)/);
  assert.match(patch, /miseAJour = miseAJour\.in\("tenant_id", agent\.portee\)/);
  assert.match(patch, /archived_at: archived \? new Date\(\)\.toISOString\(\) : null/);
  assert.match(composant, /action: "archiver", ids: \[demande\.id\], archived/);
  assert.match(composant, /demande\.archived_at \? "Restaurer dans la file active" : "Archiver la demande"/);
});

test("la migration conserve les demandes agence dans les deux files", () => {
  assert.match(migration, /alter table public\.agency_requests\s+add column if not exists archived_at timestamptz/);
  assert.match(migration, /agency_requests_actives_created_at_idx[\s\S]*?where archived_at is null/);
  assert.match(migration, /agency_requests_archives_created_at_idx[\s\S]*?where archived_at is not null/);
  assert.match(modele, /archived_at\?: string \| null/);
  assert.match(modele, /archived_at: demande\.archived_at \?\? null/);
});
