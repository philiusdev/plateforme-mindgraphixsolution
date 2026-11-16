import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  ACTION_HISTORIQUE_VITRINE,
  ACTION_RESTAURATION_VITRINE,
  sectionsModifiees,
  versionDepuisLigne,
} from "../lib/vitrine-historique.ts";

const route = await readFile(
  new URL("../app/api/admin/agency/vitrine/historique/route.ts", import.meta.url),
  "utf8",
);
const modele = await readFile(new URL("../lib/vitrine-historique.ts", import.meta.url), "utf8");

test("les constantes d'action nomment les deux evenements de la vitrine", () => {
  assert.equal(ACTION_HISTORIQUE_VITRINE, "contenu_vitrine_modifie");
  assert.equal(ACTION_RESTAURATION_VITRINE, "contenu_vitrine_restaure");
  assert.match(modele, /ACTION_HISTORIQUE_VITRINE = "contenu_vitrine_modifie"/);
  assert.match(modele, /ACTION_RESTAURATION_VITRINE = "contenu_vitrine_restaure"/);
});

test("sectionsModifiees compare les cles de premier niveau, meme imbriquees", () => {
  assert.deepEqual(
    sectionsModifiees(
      { agency: { name: "Avant", city: "Ouaga" }, services: [{ id: "a" }] },
      { agency: { name: "Apres", city: "Ouaga" }, services: [{ id: "a" }] },
    ),
    ["agency"],
  );
  assert.deepEqual(
    sectionsModifiees({ textes: { heroTitle: [{ texte: "Un" }] } }, { textes: { heroTitle: [{ texte: "Deux" }] } }),
    ["textes"],
  );
  assert.deepEqual(sectionsModifiees({ liste: [1, 2] }, { liste: [2, 1] }), ["liste"]);
});

test("sectionsModifiees voit les ajouts et les suppressions de cles", () => {
  assert.deepEqual(sectionsModifiees({ a: 1 }, { a: 1, b: 2 }), ["b"]);
  assert.deepEqual(sectionsModifiees({ a: 1, b: 2 }, { a: 1 }), ["b"]);
  assert.deepEqual(sectionsModifiees({ a: 1 }, { b: 2 }), ["a", "b"]);
});

test("sectionsModifiees ignore undefined et trie les cles", () => {
  assert.deepEqual(sectionsModifiees({ z: 1, a: 1, b: undefined }, { z: 2, a: 3 }), ["a", "z"]);
  assert.deepEqual(sectionsModifiees({ a: undefined }, { a: undefined }), []);
  assert.deepEqual(sectionsModifiees({ a: undefined }, { a: 1 }), ["a"]);
});

test("sectionsModifiees ne compare pas l'ordre d'insertion des cles", () => {
  assert.deepEqual(
    sectionsModifiees({ agency: { name: "MGS", city: "Ouaga" } }, { agency: { city: "Ouaga", name: "MGS" } }),
    [],
  );
});

test("sectionsModifiees renvoie une liste vide si un document n'est pas un objet", () => {
  assert.deepEqual(sectionsModifiees(null, { a: 1 }), []);
  assert.deepEqual(sectionsModifiees({ a: 1 }, null), []);
  assert.deepEqual(sectionsModifiees([{ a: 1 }], { a: 1 }), []);
  assert.deepEqual(sectionsModifiees("texte", { a: 1 }), []);
});

test("versionDepuisLigne convertit l'identifiant et calcule les sections", () => {
  assert.deepEqual(
    versionDepuisLigne({
      id: "42",
      at: "2026-11-02T10:00:00.000Z",
      acteur: "admin@mgs.test",
      avant: { agency: { name: "Avant" }, services: [] },
      apres: { agency: { name: "Apres" }, services: [] },
    }),
    {
      id: 42,
      at: "2026-11-02T10:00:00.000Z",
      acteur: "admin@mgs.test",
      sections: ["agency"],
    },
  );
  assert.equal(
    versionDepuisLigne({ id: 7, at: "2026-11-02T10:00:00.000Z", acteur: "a", avant: {}, apres: {} }).id,
    7,
  );
});

test("le GET exige agency.view, ne renvoie ni document complet ni contenu brut", () => {
  assert.match(route, /requirePlatformPermission\(request, "agency\.view"\)/);
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  // Source de verite : la table des versions bornees aux 50 dernieres ; repli
  // journal d'audit tant que la migration 202611160005 n'est pas appliquee.
  assert.match(get, /agency_site_content_versions/);
  assert.match(get, /select\("id,published_at,published_by,sections"\)/);
  assert.match(get, /\.eq\("action", ACTION_HISTORIQUE_VITRINE\)/);
  assert.match(get, /\.order\("at", \{ ascending: false \}\)/);
  assert.match(get, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(get, /\.limit\(limite\)/);
  assert.match(get, /select\("id,at,acteur,avant,apres"\)/);

  const retour = get.match(/return NextResponse\.json\(([\s\S]*?)\);/)?.[1] ?? "";
  assert.match(retour, /versions/);
  assert.doesNotMatch(retour, /avant|apres/);
});

test("le POST exige agency.manage et refuse une version absente", () => {
  assert.match(route, /requirePlatformPermission\(request, "agency\.manage"\)/);
  const post = route.slice(route.indexOf("export async function POST"));
  assert.match(post, /ligneJournal\.action === ACTION_HISTORIQUE_VITRINE/);
  assert.match(post, /Cette version n’est plus disponible\./);
  assert.match(post, /responseIndisponible\("Cette version n’est plus disponible\.", 404\)/);
});

test("la restauration fusionne le snapshot, borne sa taille, journalise et ecrit DANS LE BROUILLON", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  assert.match(post, /Buffer\.byteLength\(JSON\.stringify\(snapshot\), "utf8"\) > TAILLE_SNAPSHOT_MAX/);
  assert.match(route, /const TAILLE_SNAPSHOT_MAX = TAILLE_CONTENU_MAX/);
  assert.match(post, /fusionnerProfond\(avant\.content, snapshot\)/);
  // Jamais d'ecriture de la version publiee : la restauration vise le brouillon.
  assert.doesNotMatch(post, /update\(\{\s*content:/);
  assert.match(post, /draft_content: brouillon/);
  assert.match(
    post,
    /journaliserAction\(supabase, autorisation\.email\.trim\(\), \{[\s\S]*?action: ACTION_RESTAURATION_VITRINE[\s\S]*?cible: "agency_site_content"[\s\S]*?cible_id: "true"[\s\S]*?avant: avant\.content[\s\S]*?apres: brouillon[\s\S]*?detail: \{ version_id: id, cible: "brouillon" \}/,
  );
  assert.match(post, /cible: "brouillon"/);
});
