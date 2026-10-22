import assert from "node:assert/strict";
import test from "node:test";

import { urlHttpExterne } from "../lib/http-url.ts";

test("autorise les URL web HTTP et HTTPS", () => {
  assert.equal(urlHttpExterne("https://example.test/shop"), "https://example.test/shop");
  assert.equal(urlHttpExterne("http://example.test"), "http://example.test/");
});

test("refuse les protocoles executables, les identifiants et les URL invalides", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "https://user:password@example.test/",
    "not a url",
    "",
    null,
  ]) {
    assert.equal(urlHttpExterne(value), null, `expected ${String(value)} to be rejected`);
  }
});
