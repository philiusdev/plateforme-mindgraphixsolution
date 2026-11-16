import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("la liste admin exige le niveau administrateur et n'expose aucun hash", async () => {
  const route = await lire("../app/api/admin/securite/cles-api/route.ts");
  assert.match(route, /requirePlatformAdmin\(request,\s*"administrator"\)/);
  assert.match(route, /listerClesApi\(admin\)/);
  assert.match(route, /evaluerAncienneteCleApi/);
  assert.match(route, /siteName/);
  assert.match(route, /lastUsedAt/);
  assert.match(route, /compteurUtilisation/);
  assert.match(route, /statut: cle\.active \? "active" : "revoquee"/);
  assert.doesNotMatch(route, /key_hash/);
});

test("l'API liste ne selectionne jamais le hash et porte le compteur", async () => {
  const source = await lire("../lib/api-keys.ts");
  const debutListe = source.indexOf("export async function listerClesApi");
  assert.ok(debutListe !== -1, "listerClesApi introuvable");
  const finListe = source.indexOf("\n}", debutListe);
  const corps = source.slice(debutListe, finListe);
  const selection = corps.match(/\.select\(\s*"([^"]+)"/);
  assert.ok(selection, "select introuvable dans listerClesApi");
  assert.doesNotMatch(selection[1], /key_hash/);
  assert.match(selection[1], /last_usage_request_count/);
  assert.match(selection[1], /last_used_at/);
});

test("la rotation admin exige la double confirmation et lit la cle avant toute ecriture", async () => {
  const route = await lire("../app/api/admin/securite/cles-api/rotating-wanted/route.ts");
  assert.match(route, /requirePlatformAdmin\(request,\s*"administrator"\)/);
  assert.match(route, /confirmation:\s*z\.literal\(true\)/);
  assert.match(route, /confirmationSite/);
  assert.match(route, /rotaterCleApi\(admin/);
  assert.match(route, /journaliserAction\(admin/);

  // Aucune reponse ne transporte le secret ni son empreinte en clair.
  assert.doesNotMatch(route, /resultat\.cle\.key\b/);
  assert.doesNotMatch(route, /key_hash/);

  // Une cle non identifiee n'a aucun effet : la lecture precede toute ecriture,
  // les refus 404 et 409 remontent avant l'appel de rotation.
  const lecture = route.indexOf('.from("api_keys")');
  const rotation = route.indexOf("rotaterCleApi(admin");
  const refus404 = route.indexOf("404");
  const refus409 = route.indexOf("409");
  const confirmationSite400 = route.indexOf("400");
  assert.ok(lecture !== -1 && rotation !== -1 && lecture < rotation, "la cle doit etre lue avant toute ecriture");
  for (const refus of [refus404, refus409, confirmationSite400]) {
    assert.ok(refus !== -1 && refus < rotation, "les refus doivent preceder la rotation");
  }
});

test("la rotation admin est journalisee sur la cle revoquee et la nouvelle cle", async () => {
  const route = await lire("../app/api/admin/securite/cles-api/rotating-wanted/route.ts");
  assert.match(route, /action:\s*"cle_api_site_rotationnee"/);
  assert.match(route, /cible:\s*"api_keys"/);
  assert.match(route, /cle_id_revoquee/);
  assert.match(route, /nouvelle_cle_id/);
});

test("la console affiche le prefixe public, le compteur et un avertissement de rotation", async () => {
  const composant = await lire("../components/admin-securite-keys.tsx");
  assert.match(composant, /Rotationner maintenant/);
  assert.match(composant, /rotating-wanted/);
  assert.match(composant, /confirmationSite/);
  assert.match(composant, /compteurUtilisation/);
  assert.match(composant, /lastUsedAt/);
  assert.match(composant, /anciennete\.statut === "ancienne"/);
  assert.match(composant, /cle\.prefixe/);
  assert.doesNotMatch(composant, /cle\.key_hash|cle\.key\b|keyHash|resultat\.cle\.key/);
});

test("le panneau est monte dans le centre de securite", async () => {
  const section = await lire("../components/admin-securite.tsx");
  assert.match(section, /AdminSecuriteKeys/);
  assert.match(section, /admin-securite-keys/);
});

test("les deux routes restent en no-store et ne journalisent pas de lecture", async () => {
  for (const chemin of [
    "../app/api/admin/securite/cles-api/route.ts",
    "../app/api/admin/securite/cles-api/rotating-wanted/route.ts",
  ]) {
    const source = await lire(chemin);
    assert.match(source, /no-store/);
    assert.doesNotMatch(source, /console\.log/);
  }
  // Le GET n'ecrit pas dans le journal d'audit (les lectures n'y figurent pas).
  const liste = await lire("../app/api/admin/securite/cles-api/route.ts");
  assert.doesNotMatch(liste, /journaliserAction/);
});

test("la sonde sante attend la nouvelle migration", async () => {
  const sonde = await lire("../app/api/health/route.ts");
  assert.match(sonde, /DERNIERE_MIGRATION_ATTENDUE = "202611160009"/);
});
