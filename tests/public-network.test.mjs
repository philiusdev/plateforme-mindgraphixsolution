import assert from "node:assert/strict";
import test from "node:test";

import { adresseEstPublique, nomHoteEstLocal, urlEstTestable } from "../lib/public-network.ts";

test("only globally routable IP addresses are accepted", () => {
  for (const address of [
    "8.8.8.8",
    "203.0.114.1",
    "2606:4700:4700::1111",
  ]) {
    assert.equal(adresseEstPublique(address), true, `${address} should be public`);
  }

  for (const address of [
    "0.1.2.3",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.20.0.1",
    "192.168.1.1",
    "192.0.2.1",
    "198.18.0.1",
    "203.0.113.1",
    "224.0.0.1",
    "::",
    "::1",
    "fc00::1",
    "fe80::1",
    "2001:db8::1",
    "::ffff:127.0.0.1",
  ]) {
    assert.equal(adresseEstPublique(address), false, `${address} should not be public`);
  }
});

test("local-only DNS suffixes and unsafe site URLs are rejected", () => {
  for (const hostname of ["localhost", "printer.local", "db.internal", "app.localhost"]) {
    assert.equal(nomHoteEstLocal(hostname), true);
  }
  for (const url of [
    "http://localhost/",
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://[fd00::1]/",
    "https://user:pass@example.com/",
  ]) {
    assert.equal(urlEstTestable(url), false, `${url} should not be probed`);
  }
  assert.equal(urlEstTestable("https://example.com/"), true);
});
