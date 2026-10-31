import assert from "node:assert/strict";
import test from "node:test";

import { inventorierVariables } from "../lib/secret-inventory.ts";
import {
  cookieReauthentificationDureeSecondes,
  reauthentificationRecente,
  valeurCookieReauthentification,
} from "../lib/admin-step-up.ts";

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

test("la reauthentification est courte, signee et liee a l'administrateur", () => {
  const precedent = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key-for-step-up";
  try {
    const maintenant = 1_800_000_000_000;
    const email = "admin@example.com";
    const valeur = valeurCookieReauthentification(email, maintenant);
    assert.ok(valeur);
    const request = (cookie) => new Request("https://example.invalid", {
      headers: { cookie: `mgs-admin-step-up=${cookie}` },
    });

    assert.equal(reauthentificationRecente(request(valeur), email, maintenant + 1_000), true);
    assert.equal(reauthentificationRecente(request(valeur), "autre@example.com", maintenant + 1_000), false);
    assert.equal(reauthentificationRecente(request(valeur), email, maintenant + 300_001), false);
    assert.equal(reauthentificationRecente(request(`${valeur}x`), email, maintenant + 1_000), false);
    assert.equal(cookieReauthentificationDureeSecondes(), 300);
  } finally {
    if (precedent === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = precedent;
  }
});
