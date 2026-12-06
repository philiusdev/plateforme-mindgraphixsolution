import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { dureeAffichage } from "../components/ui/bandeau-delai.ts";

const route = readFileSync(
  new URL("../app/api/admin/notifications/route.ts", import.meta.url),
  "utf8",
);

const panneau = readFileSync(
  new URL("../components/admin/centre-notifications.tsx", import.meta.url),
  "utf8",
);

test("notifications : un message informatif part seul, une alerte rouge reste", () => {
  assert.equal(dureeAffichage({ ton: "rouge", texte: "Une erreur" }), 0);
  assert.equal(dureeAffichage({ ton: "neutre", texte: "Lien copié" }), 4000);
  assert.equal(dureeAffichage({ ton: "orange", texte: "Attention" }), 6000);
});

test("notifications : un texte long gagne du temps de lecture, sans depasser 12 s", () => {
  const court = "a".repeat(60);
  const long = "a".repeat(90);
  assert.equal(dureeAffichage({ ton: "vert", texte: court }), 4000);
  assert.equal(dureeAffichage({ ton: "vert", texte: long }), 4000 + 30 * 45);
  assert.equal(dureeAffichage({ ton: "vert", texte: "a".repeat(600) }), 12_000);
});

test("notifications : la cloche est lue et écrite par le service", () => {
  // Les sources, les sévérités, les permissions par famille, les préférences
  // et l'état de lecture vivent dans `mgs-vps`. La console ne joint plus
  // `admin_notification_*`, `tickets`, `leads` ni `sites`.
  assert.match(route, /chemin: "\/v1\/admin\/notifications"/);
  assert.match(route, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function PATCH/);
  assert.doesNotMatch(route, /getAdminClient|@supabase|\.from\(|roleAutorisePermission/);
});

test("notifications : une source en panne n'efface pas la cloche et reste nommée", () => {
  // Le service renvoie les alertes lisibles avec `sources_indisponibles` ;
  // l'écran affiche cette liste au lieu de remplacer la cloche par une erreur.
  assert.match(panneau, /sources_indisponibles/);
  assert.match(panneau, /indisponibles/);
});

test("notifications : l'ecran ne devine pas la severite a partir du titre", () => {
  assert.match(panneau, /function lireSeverite/);
  assert.match(panneau, /data-severite=\{notification\.severite\}/);
  assert.doesNotMatch(panneau, /title\.includes|titre\.includes/);
});

test("notifications : les actions de lecture ne declenchent pas l'ouverture de la ligne", () => {
  assert.match(panneau, /stopPropagation\(\)[\s\S]*marquerLu\(\[notification\.key\]\)/);
  assert.match(panneau, /stopPropagation\(\)[\s\S]*marquerLu\(aTraiter\.map\(\(item\) => item\.key\)\)/);
});

test("notifications : les alertes de sécurité restent visibles quelles que soient les préférences", () => {
  // Le filtrage par préférences est fait par `mgs-vps` ; l'écran ne réapplique
  // pas une seconde règle qui pourrait masquer une alerte de sécurité.
  assert.doesNotMatch(panneau, /preferences\.security/);
  assert.match(panneau, /categorie|category/);
});
