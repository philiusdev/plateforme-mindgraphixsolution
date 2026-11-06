import assert from "node:assert/strict";
import test from "node:test";

import { lirePageDeploiementsVercel } from "../components/admin/integrations.ts";

test("la pagination signale les erreurs Vercel au lieu d'avancer le curseur", () => {
  assert.throws(
    () => lirePageDeploiementsVercel({
      vercel: {
        deployments: [],
        pagination: { next: null },
        error: "Vercel ne peut pas fournir l’état des déploiements.",
      },
    }),
    /Vercel ne peut pas fournir l’état des déploiements/,
  );
});

test("la pagination accepte une page Vercel valide", () => {
  const page = {
    deployments: [{ id: "dpl_123" }],
    pagination: { next: 1_800_000_000_000 },
    error: null,
  };
  assert.equal(lirePageDeploiementsVercel({ vercel: page }), page);
});
