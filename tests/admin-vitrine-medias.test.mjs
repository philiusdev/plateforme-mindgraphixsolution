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

test("la suppression de media est reservee aux administrateurs et protegee par le code", async () => {
  const route = await readFile(
    new URL("../app/api/admin/agency/vitrine/medias/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /requirePlatformPermission\(request, "agency\.manage"\)/);
  assert.match(route, /await exigerReauthentification\(request, autorisation\.email\)/);
  assert.match(route, /\.remove\(\[corps\.data\.chemin\]\)/);
  assert.match(route, /estCheminMediaValide\(corps\.data\.chemin\)/);
});
