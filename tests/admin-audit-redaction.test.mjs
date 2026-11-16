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

test("masque les cles service_role et cle API, en cle nue et en paire { name, value }", () => {
  assert.deepEqual(
    masquerValeursAudit({ service_role: "clair", SERVICE_ROLE: "clair", cle_api: "clair", "cle-api": "clair" }),
    { service_role: "[valeur masquée]", SERVICE_ROLE: "[valeur masquée]", cle_api: "[valeur masquée]", "cle-api": "[valeur masquée]" },
  );
  assert.deepEqual(
    masquerValeursAudit([{ name: "SERVICE_ROLE", value: "clair" }]),
    [{ name: "SERVICE_ROLE", value: "[valeur masquée]" }],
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
