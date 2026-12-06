import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { compterAlertes, filtrerAlertes } from "../components/admin/alertes.ts";

const routeNotifications = readFileSync(
  new URL("../app/api/admin/notifications/route.ts", import.meta.url),
  "utf8",
);

const alertes = [
  { key: "t1", category: "support", read_at: null },
  { key: "t2", category: "support", read_at: "2026-10-23T10:00:00.000Z" },
  { key: "f1", category: "billing", read_at: null },
  { key: "d1", category: "development", read_at: "2026-10-23T09:00:00.000Z" },
];

test("alertes : le filtre de categorie conserve l'ordre d'origine", () => {
  assert.deepEqual(filtrerAlertes(alertes, "support").map((alerte) => alerte.key), ["t1", "t2"]);
  assert.deepEqual(filtrerAlertes(alertes, "billing").map((alerte) => alerte.key), ["f1"]);
});

test("alertes : non lues est un second axe, pas une categorie", () => {
  assert.deepEqual(filtrerAlertes(alertes, "toutes", true).map((alerte) => alerte.key), ["t1", "f1"]);
  assert.deepEqual(filtrerAlertes(alertes, "support", true).map((alerte) => alerte.key), ["t1"]);
});

test("alertes : les comptes suivent exactement le filtre affiche", () => {
  assert.equal(compterAlertes(alertes, "toutes"), 4);
  assert.equal(compterAlertes(alertes, "toutes", true), 2);
  assert.equal(compterAlertes(alertes, "development"), 1);
  assert.equal(compterAlertes(alertes, "support", true), 1);
  assert.equal(compterAlertes([], "billing"), 0);
});

test("alertes : la dérivation et le filtre des sites archivés sont faits par le service", () => {
  // `mgs-vps` interroge `sites` avec `archived_at is null` avant de produire
  // la moindre alerte ; la console ne lit plus la table et ne peut pas
  // réintroduire un site archivé par un filtre oublié.
  assert.match(routeNotifications, /chemin: "\/v1\/admin\/notifications"/);
  assert.doesNotMatch(routeNotifications, /\.from\("sites"\)|archived_at|reachable/);
});
