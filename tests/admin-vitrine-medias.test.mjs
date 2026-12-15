import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  datesMedias,
  estCheminMediaValide,
  normaliserJoursMedias,
} from "../lib/vitrine-medias.ts";

test("les medias restent limites a une fenetre recente de 1 a 90 jours", () => {
  assert.equal(normaliserJoursMedias(null), 30);
  assert.equal(normaliserJoursMedias("0"), 1);
  assert.equal(normaliserJoursMedias("120"), 90);
  assert.deepEqual(datesMedias(3, new Date("2026-11-03T00:30:00.000Z")), [
    "2026-11-03",
    "2026-11-02",
    "2026-11-01",
  ]);
});

test("seuls les chemins de fichiers vitrine generes par l’envoi sont acceptes", () => {
  assert.equal(
    estCheminMediaValide("2026-11-03/123e4567-e89b-42d3-a456-426614174000.webp"),
    true,
  );
  for (const chemin of [
    "../2026-11-03/123e4567-e89b-42d3-a456-426614174000.webp",
    "autre/123e4567-e89b-42d3-a456-426614174000.webp",
    "2026-11-03/123e4567-e89b-42d3-a456-426614174000.svg",
    "2026-11-03/123e4567-e89b-42d3-a456-426614174000.webp/extra",
  ]) {
    assert.equal(estCheminMediaValide(chemin), false, chemin);
  }
});

test("la lecture des medias exige agency.view et relaie la fenêtre demandée", async () => {
  const route = await readFile(
    new URL("../app/api/admin/agency/vitrine/medias/route.ts", import.meta.url),
    "utf8",
  );
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function DELETE"));

  assert.match(get, /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(get, /proxyAdmin\(request, \{/);
  assert.match(get, /\/v1\/admin\/agency\/vitrine\/medias/);
  // `?jours=30` doit atteindre l'API : la borne et la liste y sont calculées.
  assert.match(get, /search: new URL\(request\.url\)\.search/);
  assert.doesNotMatch(get, /normaliserJoursMedias|MEDIAS_MAX|getPublicUrl|getAdminClient/);
});

test("la suppression de media est reservee aux administrateurs et protegee par le code", async () => {
  const route = await readFile(
    new URL("../app/api/admin/agency/vitrine/medias/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(route, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/vitrine\/medias" \}\)/);
  assert.doesNotMatch(route, /\.remove\(\[|estCheminMediaValide|media_vitrine_supprime|getAdminClient/);
});

test("en erreur de chargement, la bibliotheque n'affiche pas l'etat vide et propose de reessayer", async () => {
  const composant = await readFile(
    new URL("../components/admin-vitrine.tsx", import.meta.url),
    "utf8",
  );
  const bibliotheque = composant.slice(
    composant.indexOf("function BibliothequeMedias"),
    composant.indexOf("function ApercuVitrine"),
  );

  // setMedias([]) en erreur ne doit pas faire passer l'echec pour une
  // bibliotheque vide, et la modale doit garder une porte de sortie
  // autre que « Fermer » : relancer la lecture.
  assert.match(bibliotheque, /medias && medias\.length === 0 && !chargement && !erreur/);
  assert.match(bibliotheque, /onClick=\{\(\) => void charger\(\)\}[\s\S]*?Réessayer/);
});

test("l'envoi d'une image exige le code personnel avant de relayer le multipart octet par octet", async () => {
  const route = await readFile(
    new URL("../app/api/admin/agency/vitrine/media/route.ts", import.meta.url),
    "utf8",
  );

  assert.match(route, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(route, /await exigerReauthentification\(request, authorization\.email\)/);
  // Meme ordre que la suppression (medias/route.ts) : permission, puis code
  // personnel (428 sans code, avant tout relais), puis le proxy multipart.
  const permission = route.indexOf('requirePlatformPermission(request, "agency.manage")');
  const garde = route.indexOf("await exigerReauthentification(request, authorization.email)");
  const relais = route.indexOf("proxyAdmin(request, {");
  assert.ok(permission > -1 && permission < garde && garde < relais, "garde apres permission, avant relais");
  assert.match(route, /binaire: true/);
  assert.match(route, /\/v1\/admin\/agency\/vitrine\/media/);
  // Le corps multipart relayé reste celui de la requete d'origine, lu octet
  // par octet par le proxy : jamais `request.text()`. Les dimensions sont
  // relevees sur un clone (`request.clone().formData()`), qui laisse la
  // frontiere et les octets de la requete relayee intacts.
  assert.match(route, /binaire:\s*true/);
  assert.match(route, /request\.clone\(\)\.formData\(\)/);
  assert.doesNotMatch(route, /request\.text\(\)|await request\.arrayBuffer\(\)|new FormData\(request\)/);
  assert.doesNotMatch(route, /getAdminClient|supabase-admin|agency-showcase/);
});
