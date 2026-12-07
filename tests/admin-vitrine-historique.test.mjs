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

test("le GET exige agency.view et relaie l'historique à mgs-vps", () => {
  assert.match(route, /requirePlatformPermission\(request, "agency\.view"\)/);
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(get, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/vitrine\/historique" \}\)/);
  // La table des versions, la borne des 50 entrées et le repli journal sont
  // lus par l'API ; la console n'en garde aucune requête.
  assert.doesNotMatch(get, /agency_site_content_versions|admin_audit_log|getAdminClient/);
});

test("le POST exige agency.manage et le code personnel avant de relayer", () => {
  assert.match(route, /requirePlatformPermission\(request, "agency\.manage"\)/);
  const post = route.slice(route.indexOf("export async function POST"));
  assert.match(post, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(post, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/vitrine\/historique" \}\)/);
});

test("la fusion, la borne et la journalisation de la restauration vivent dans mgs-vps", () => {
  const post = route.slice(route.indexOf("export async function POST"));
  // La console ne peut plus écrire une version ni fusionner un document :
  // elle ne connaît même pas la taille maximale ni le nom de l'action.
  assert.doesNotMatch(post, /fusionnerProfond|draft_content|TAILLE_SNAPSHOT_MAX/);
  assert.doesNotMatch(post, /ACTION_RESTAURATION_VITRINE|journaliserAction|getAdminClient/);
  // Preuve métier : `mgs-vps/tests/admin-agence-vitrine.test.ts` vérifie la
  // restauration dans le brouillon, la borne de taille et la trace.
});
