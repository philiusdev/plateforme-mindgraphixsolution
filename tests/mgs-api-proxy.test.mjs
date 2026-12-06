import assert from "node:assert/strict";
import test from "node:test";

import {
  cookiePourConsole,
  entetesRelayes,
  recopierCookies,
} from "../lib/mgs-api/server.ts";

test("les en-tetes de saut HTTP ne sont pas relayes a l'API", () => {
  const source = new Headers({
    host: "plateforme.example",
    connection: "keep-alive",
    "content-length": "42",
    "transfer-encoding": "chunked",
    cookie: "session_token=abc",
    origin: "https://plateforme.example",
    "x-forwarded-for": "203.0.113.7",
  });

  const relayes = entetesRelayes(source);
  assert.equal(relayes.get("host"), null);
  assert.equal(relayes.get("connection"), null);
  assert.equal(relayes.get("content-length"), null);
  assert.equal(relayes.get("transfer-encoding"), null);
  assert.equal(relayes.get("cookie"), "session_token=abc");
  assert.equal(relayes.get("origin"), "https://plateforme.example");
  assert.equal(relayes.get("x-forwarded-for"), "203.0.113.7");
});

test("un cookie d'API devient un cookie de la console, sans Domain", () => {
  const valeur =
    "session_token=abc123; Path=/; HttpOnly; Secure; SameSite=Lax; Domain=api.example";
  const console = cookiePourConsole(valeur);
  assert.doesNotMatch(console, /domain=/i);
  assert.match(console, /session_token=abc123/);
  assert.match(console, /HttpOnly/);
  assert.match(console, /SameSite=Lax/);
});

test("tous les Set-Cookie sont recopies, y compris la suppression", () => {
  const source = new Headers();
  source.append("set-cookie", "session_token=abc; Path=/; HttpOnly");
  source.append("set-cookie", "session_token=; Path=/; Max-Age=0");
  source.append("set-cookie", "two_factor=def; Path=/; HttpOnly");

  const destination = new Headers();
  recopierCookies(source, destination);

  const cookies = destination.getSetCookie();
  assert.equal(cookies.length, 3);
  assert.match(cookies[0], /^session_token=abc/);
  assert.match(cookies[1], /^session_token=; Path=\/; Max-Age=0/);
  assert.match(cookies[2], /^two_factor=def/);
});
