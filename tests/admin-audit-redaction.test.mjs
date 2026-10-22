import assert from "node:assert/strict";
import test from "node:test";

import { masquerValeursAudit } from "../lib/admin-audit-redaction.ts";

test("masque les champs secrets à tous les niveaux sans effacer les autres données", () => {
  assert.deepEqual(
    masquerValeursAudit({
      status: "active",
      nested: { access_token: "hidden", authorization: "hidden", name: "visible" },
      list: [{ api_key: "hidden" }, { value: "visible" }],
    }),
    {
      status: "active",
      nested: { access_token: "[valeur masquée]", authorization: "[valeur masquée]", name: "visible" },
      list: [{ api_key: "[valeur masquée]" }, { value: "visible" }],
    },
  );
});

test("masque aussi les valeurs de variables identifiées par leur nom", () => {
  assert.deepEqual(
    masquerValeursAudit([
      { name: "SUPABASE_SERVICE_ROLE_KEY", value: "hidden" },
      { name: "PUBLIC_SITE_URL", value: "https://example.test" },
    ]),
    [
      { name: "SUPABASE_SERVICE_ROLE_KEY", value: "[valeur masquée]" },
      { name: "PUBLIC_SITE_URL", value: "https://example.test" },
    ],
  );
});
