import assert from "node:assert/strict";
import test from "node:test";

import { interrogerSite } from "../lib/site-readiness-probe.ts";

test("les diagnostics refusent les destinations locales et les URLs avec identifiants", async () => {
  assert.equal(await interrogerSite("http://127.0.0.1:8080", "/"), null);
  assert.equal(await interrogerSite("https://user:password@example.com", "/api/health"), null);
});
