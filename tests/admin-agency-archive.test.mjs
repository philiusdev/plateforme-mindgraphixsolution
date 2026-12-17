import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const route = await readFile(new URL("../app/api/admin/agency/requests/route.ts", import.meta.url), "utf8");
const composant = await readFile(new URL("../components/admin-agency-requests.tsx", import.meta.url), "utf8");
const modele = await readFile(new URL("../lib/agency-requests.ts", import.meta.url), "utf8");

test("la file relaie le filtre d'archive ; le service applique les actifs par defaut", () => {
  // Le choix actifs / archives / tous et sa borne vivent dans `mgs-vps` :
  // la console transmet la query telle quelle et ne decide plus de la portee.
  assert.match(route, /chemin: "\/v1\/admin\/agency\/requests"/);
  assert.match(route, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(route, /\.is\("archived_at"|\.not\("archived_at"|z\.enum\(\["actifs"/);
  assert.match(composant, /<option value="archives">Demandes archivées<\/option>/);
  assert.match(composant, /<option value="tous">Toutes les demandes<\/option>/);
  assert.match(composant, /filtres\.archive === "archives" \|\| onglet === "toutes" \? triees : aTraiter/);
});

test("archiver ou restaurer exige agency.manage et laisse le service ecrire", () => {
  const patch = route.slice(route.indexOf("export async function PATCH"));
  assert.match(patch, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(patch, /proxyAdmin\(request, \{[\s\S]*?chemin: "\/v1\/admin\/agency\/requests"/);
  // L'archivage est un geste terminal : le relais exige le code personnel
  // (meme liste que les actions a montant), puis le service verifie la
  // permission et l'existence de chaque demande avant d'ecrire.
  assert.match(patch, /actionExigeCodePersonnel\(action\)/);
  assert.doesNotMatch(patch, /\.update\(|\.from\("agency_requests"\)|tenant_id|agent\.portee/);
  assert.match(composant, /action: "archiver", ids: \[demande\.id\], archived/);
  assert.match(composant, /demande\.archived_at \? "Restaurer dans la file active" : "Archiver la demande"/);
});

test("le modele conserve la date d'archivage des demandes agence", () => {
  assert.match(modele, /archived_at\?: string \| null/);
});
