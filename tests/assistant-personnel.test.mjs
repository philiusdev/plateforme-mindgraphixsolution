import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  ACTION_MAX_CARACTERES,
  masquerEmail,
  tronquerAction,
  jourLocalIso,
} from "../lib/assistant-personnel.ts";

const route = readFileSync(
  new URL("../app/api/admin/assistant-personnel/route.ts", import.meta.url),
  "utf8",
);

const lib = readFileSync(
  new URL("../lib/assistant-personnel.ts", import.meta.url),
  "utf8",
);

test("assistant-personnel : la route exige la permission dashboard.view", () => {
  assert.match(route, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  // La garde passe par le registre des permissions, jamais par un simple
  // cookie lu pour la forme.
  assert.match(route, /import \{ requirePlatformPermission \} from "@\/lib\/platform-admin-auth"/);
});

test("assistant-personnel : un non-propriétaire reçoit un 404 indistinguable", () => {
  // Pas 403 : un 403 confirmerait l'existence de la route au compte visé.
  assert.match(route, /status: 404/);
  assert.match(route, /\{ error: "Not found" \}/);
  assert.doesNotMatch(route, /status: 403/);
  // Sans adresse de session, pas de passe-droit non plus.
  assert.match(route, /authorization\.email\?\.trim\(\)\.toLowerCase\(\)/);
  assert.match(route, /ADMIN_PROPRIETAIRE_EMAIL/);
});

test("assistant-personnel : la réponse n'est jamais mise en cache", () => {
  assert.match(route, /"cache-control": "no-store, private"/);
});

test("assistant-personnel : la route ne reconstruit pas les indicateurs à la main", () => {
  // La présence vient de la même fonction SQL que le résumé exécutif.
  assert.match(lib, /admin\.rpc\("presence_plateforme"\)/);
  // Le journal lu est celui du propriétaire, la date et le libellé seuls.
  assert.match(lib, /\.from\("admin_audit_log"\)/);
  assert.match(lib, /\.select\("at,action"\)/);
  assert.match(lib, /\.eq\("acteur", emailProprietaire\.trim\(\)\.toLowerCase\(\)\)/);
});

test("assistant-personnel : le masquage d'email garde une lettre et le domaine", () => {
  assert.equal(masquerEmail("philippefaizsanon@gmail.com"), "p***@gmail.com");
  assert.equal(masquerEmail("Alice@Example.org"), "A***@Example.org");
  // Une entrée sans partie locale ou sans domaine ne laisse rien passer.
  assert.equal(masquerEmail("notanemail"), "***");
  assert.equal(masquerEmail("@gmail.com"), "***");
  assert.equal(masquerEmail(""), "***");
});

test("assistant-personnel : le masquage est bien défini côté module", () => {
  assert.match(lib, /export function masquerEmail\(/);
  // Aucun select de la bibliothèque ne lit une empreinte ou un champ technique.
  assert.match(lib, /\.select\("admin_email,failed_attempts,locked_until"\)/);
});

test("assistant-personnel : la réponse ne contient ni empreinte ni champ technique", () => {
  // On isole l'objet effectivement renvoyé par la route…
  const bloc = route.match(/const reponse = \{[\s\S]*?\n\s*\};/);
  assert.ok(bloc, "l'objet de réponse est construit dans la route");
  assert.doesNotMatch(bloc[0], /phrase_hash/);
  assert.doesNotMatch(bloc[0], /salt/);
  assert.doesNotMatch(bloc[0], /credential_version/);
  // …et la bibliothèque ne les lit pas non plus.
  assert.doesNotMatch(lib, /phrase_hash/);
  assert.doesNotMatch(lib, /\bsalt\b/);
  assert.doesNotMatch(lib, /credential_version/);
});

test("assistant-personnel : le libellé d'action est borné et normalisé", () => {
  assert.equal(ACTION_MAX_CARACTERES, 160);
  const long = "x".repeat(500);
  assert.equal(tronquerAction(long).length, 160);
  assert.equal(tronquerAction("  espaces   multiples\nligne  "), "espaces multiples ligne");
  assert.equal(tronquerAction(null), "");
});

test("assistant-personnel : le jour local est un ISO AAAA-MM-JJ", () => {
  assert.match(jourLocalIso(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(jourLocalIso(new Date(2026, 10, 18, 12, 0, 0)), "2026-11-18");
});

test("assistant-personnel : la route journalise l'appel sans ses données", () => {
  assert.match(route, /journaliserAction\(/);
  // Libellé générique : aucune donnée retournée ne part dans le journal.
  const bloc = route.match(/journaliserAction\([\s\S]*?\}\);/);
  assert.ok(bloc, "l'appel de journalisation est présent");
  assert.match(bloc[0], /assistant_personnel_consulte/);
  assert.doesNotMatch(bloc[0], /dernieres_actions/);
  assert.doesNotMatch(bloc[0], /comptes_en_echec/);
});

test("assistant-personnel : les comptes en échec excluent le propriétaire", () => {
  // Le filtre d'exclusion est appliqué sur l'adresse normalisée, pas sur la
  // casse brute renvoyée par la base.
  assert.match(lib, /brut === proprietaire/);
  assert.match(lib, /emailProprietaire\.trim\(\)\.toLowerCase\(\)/);
});
