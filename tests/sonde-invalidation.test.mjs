import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Contrat de la sonde apres un changement d'URL publique.
 *
 * La console recycle un verdict de joignabilite pendant cinq minutes ; tant
 * que la route ne remet pas `sites.probed_at` a NULL, une URL modifiee continue
 * d'afficher le verdict de l'ANCIENNE adresse. Ces tests lisent la route en
 * source : ils verifient la presence et la position de l'invalidation, pas un
 * comportement simule.
 */
const route = readFileSync(new URL("../app/api/admin/route.ts", import.meta.url), "utf8");

/** Extrait le corps de `export async function <nom>` jusqu'au prochain export. */
function extraireFonction(source, nom) {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.notEqual(debut, -1, `La route doit exporter ${nom}.`);
  const suivante = source.indexOf("export async function", debut + 1);
  return source.slice(debut, suivante === -1 ? source.length : suivante);
}

const patch = extraireFonction(route, "PATCH");
const invalidation = patch.indexOf("probed_at: null");

test("sur la branche site+url, le PATCH invalide le cache de sonde apres la mise a jour", () => {
  // (a) l'invalidation existe, et efface bien les deux colonnes du cache.
  assert.match(
    patch,
    /\.update\(\{\s*probed_at:\s*null,\s*reachable:\s*null\s*\}\)/,
    "La branche site+url doit remettre probed_at et reachable a NULL.",
  );
  assert.notEqual(invalidation, -1, "Le cache de sonde est invalide dans le PATCH.");
  // Position : apres la mise a jour metier et apres le journal — un changement
  // valide avant annulation ne doit rien invalider.
  const miseAJourMetier = patch.indexOf(".update(cleanValues)");
  assert.notEqual(miseAJourMetier, -1, "La mise a jour metier doit avoir lieu avant l'invalidation.");
  const journal = patch.indexOf("journaliserAction(supabase", miseAJourMetier);
  assert.notEqual(journal, -1, "Le journal doit etre ecrit avant l'invalidation.");
  assert.ok(invalidation > journal, "L'invalidation suit la mise a jour et le journal.");
});

test("l'invalidation cible le bon site, dans la table sites", () => {
  assert.notEqual(invalidation, -1);
  const bloc = patch.slice(Math.max(0, invalidation - 1500), invalidation + 200);
  assert.match(bloc, /\.from\("sites"\)/, "L'invalidation porte sur la table sites.");
  assert.match(bloc, /\.eq\("id", id\)/, "L'invalidation vise le site modifie.");
});

test("l'invalidation est conditionnee au changement d'URL d'un site, pas aux autres ecritures", () => {
  assert.notEqual(invalidation, -1);
  const garde = patch.slice(Math.max(0, invalidation - 1500), invalidation);
  assert.match(
    garde,
    /if \(kind === "site" && cleanValues\.url !== undefined\)/,
    "Le renvoi a NULL ne vaut que pour un site dont l'URL change.",
  );
});

test("le PATCH renvoie ok: true quand l'invalidation a lieu (la sonde se relance a la lecture suivante)", () => {
  assert.match(patch, /return NextResponse\.json\(\{ ok: true \}/);
  assert.notEqual(invalidation, -1);
  const reponse = patch.indexOf("ok: true", invalidation);
  assert.notEqual(reponse, -1, "La reponse ok: true suit l'invalidation.");
});
