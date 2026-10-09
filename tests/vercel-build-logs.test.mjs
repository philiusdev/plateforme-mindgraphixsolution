import assert from "node:assert/strict";
import test from "node:test";

import { normaliserEvenementsBuild } from "../lib/vercel-build-logs.ts";

test("les logs de build masquent les credentials reconnues", () => {
  const logs = normaliserEvenementsBuild([
    {
      type: "stdout",
      created: 1_799_000_000_000,
      payload: { text: "GITHUB_TOKEN=ghp_123456789012345678901234567890123456" },
    },
    {
      type: "stderr",
      payload: { text: "Authorization: Bearer abc.def.ghi" },
    },
  ]);

  assert.equal(logs?.length, 2);
  assert.equal(logs?.[0].text, "GITHUB_TOKEN=[SECRET MASQUÉ]");
  assert.equal(logs?.[1].text, "Authorization: Bearer [SECRET MASQUE]");
  assert.equal(logs?.[0].created_at, 1_799_000_000_000);
});

test("les logs sont bornes en nombre et en taille par evenement", () => {
  const logs = normaliserEvenementsBuild(
    Array.from({ length: 70 }, (_, index) => ({
      type: "stdout",
      payload: { text: "x".repeat(5_000), date: index },
    })),
  );

  assert.equal(logs?.length, 50);
  assert.equal(logs?.[0].text?.length, 4_000);
  assert.equal(logs?.[0].created_at, 0);
});

test("une reponse non tabulaire des evenements est refusee", () => {
  assert.equal(normaliserEvenementsBuild(null), null);
  assert.equal(normaliserEvenementsBuild({ logs: [] }), null);
});
