import assert from "node:assert/strict";
import test from "node:test";

import { inventorierVariables } from "../lib/secret-inventory.ts";

test("l'inventaire ne renvoie jamais de valeur d'environnement", () => {
  const variables = inventorierVariables({
    SUPABASE_SERVICE_ROLE_KEY: "ne-pas-renvoyer",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
  });

  const serviceRole = variables.find((variable) => variable.nom === "SUPABASE_SERVICE_ROLE_KEY");
  assert.equal(serviceRole?.configuree, true);
  assert.equal("valeur" in (serviceRole ?? {}), false);
  assert.equal(variables.some((variable) => Object.values(variable).includes("ne-pas-renvoyer")), false);
});
