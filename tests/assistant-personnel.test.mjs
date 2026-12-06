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
  assert.match(route, /chemin: "\/v1\/admin\/assistant-personnel"/);
  assert.doesNotMatch(route, /getAdminClient|@supabase/);
});

test("assistant-personnel : la console ne décide pas elle-même qui est propriétaire", () => {
  // Le 404 indistinguable est rendu par `mgs-vps`, qui seul connaît
  // `ADMIN_OWNER_EMAIL`. La console ne peut ni divulguer l'existence de
  // l'écran ni accorder un passe-droit en oubliant la comparaison.
  assert.doesNotMatch(route, /status: 404|ADMIN_PROPRIETAIRE_EMAIL|authorization\.email/);
  assert.match(route, /proxyAdmin\(request, \{/);
});

test("assistant-personnel : la réponse n'est jamais mise en cache", () => {
  // `proxyAdmin` pose `no-store, private` sur toute réponse qui n'en porte
  // pas déjà un ; le test unitaire du proxy le vérifie.
  assert.match(route, /proxyAdmin\(request, \{/);
});

test("assistant-personnel : la route ne reconstruit pas les indicateurs à la main", () => {
  // La route est un pur relais : elle n'appelle ni SQL ni RPC et ne lit plus
  // la table d'audit. La bibliothèque historique reste couverte ci-dessous
  // tant que d'autres écrans ne sont pas portés.
  assert.doesNotMatch(route, /\.rpc\(|\.from\(|presence_plateforme|admin_audit_log/);
  assert.match(lib, /admin\.rpc\("presence_plateforme"\)/);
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
  // La console ne construit plus l'objet de réponse : elle relaie celui de
  // `mgs-vps`, qui teste déjà l'absence d'empreinte et de champ technique.
  assert.doesNotMatch(route, /phrase_hash|\bsalt\b|credential_version|const reponse = \{/);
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

test("assistant-personnel : la consultation est journalisée par le service, sans ses données", () => {
  // `mgs-vps` écrit `assistant_personnel_consulte` avec un libellé générique,
  // jamais les actions ni les comptes renvoyés. La console ne journalise plus
  // cet appel elle-même : elle ne peut donc pas y glisser la réponse.
  assert.doesNotMatch(route, /journaliserAction|assistant_personnel_consulte|dernieres_actions|comptes_en_echec/);
  assert.match(route, /proxyAdmin\(request, \{/);
});

test("assistant-personnel : les comptes en échec excluent le propriétaire", () => {
  // Le filtre d'exclusion est appliqué sur l'adresse normalisée, pas sur la
  // casse brute renvoyée par la base.
  assert.match(lib, /brut === proprietaire/);
  assert.match(lib, /emailProprietaire\.trim\(\)\.toLowerCase\(\)/);
});
