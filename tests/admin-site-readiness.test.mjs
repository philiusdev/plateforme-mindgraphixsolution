import assert from "node:assert/strict";
import test from "node:test";

import { verifierBoutonAgencePourSite } from "../lib/site-health-contract.ts";
import { interrogerSite } from "../lib/site-readiness-probe.ts";

test("la santé visible du Centre signale le bouton absent uniquement pour Royal Shop", () => {
  const absent = verifierBoutonAgencePourSite(
    "boutique",
    "Royal Shop",
    "https://friperie-app.vercel.app",
    { status: 200, body: "<main>Accueil</main>" },
  );
  const present = verifierBoutonAgencePourSite(
    "boutique",
    "Royal Shop",
    "https://friperie-app.vercel.app",
    { status: 200, body: '<button data-agency-floating-button="true"></button>' },
  );
  const autreSite = verifierBoutonAgencePourSite(
    "boutique",
    "Autre boutique",
    "https://example.com",
    { status: 200, body: "<main>Accueil</main>" },
  );

  assert.equal(absent?.ok, false);
  assert.match(absent?.detail ?? "", /bouton Mon agence est absent/);
  assert.equal(present?.ok, true);
  assert.equal(autreSite, null);
});

test("les diagnostics refusent les destinations locales et les URLs avec identifiants", async () => {
  assert.equal(await interrogerSite("http://127.0.0.1:8080", "/"), null);
  assert.equal(await interrogerSite("https://user:password@example.com", "/api/health"), null);
});
