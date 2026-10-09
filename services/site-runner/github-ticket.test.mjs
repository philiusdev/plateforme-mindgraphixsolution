import assert from "node:assert/strict";
import test from "node:test";

import {
  creerTicketSnapshot,
  signerDemandeSnapshot,
  verifierDemandeSnapshot,
  verifierTicketSnapshot,
} from "./github-ticket.ts";

const SECRET = "runner-signing-secret-01234567890123456789";
const SITE_ID = "123e4567-e89b-42d3-a456-426614174000";
const REQUEST_ID = "123e4567-e89b-42d3-a456-426614174001";
const BRANCH = `mgs/development/${SITE_ID}/test`;

test("snapshot tickets are signed, scoped, and short lived", () => {
  const now = 1_800_000_000_000;
  const token = creerTicketSnapshot({ secret: SECRET, requestId: REQUEST_ID, siteId: SITE_ID, branch: BRANCH, now });
  const ticket = verifierTicketSnapshot({ secret: SECRET, token, now });

  assert.equal(ticket?.request_id, REQUEST_ID);
  assert.equal(ticket?.site_id, SITE_ID);
  assert.equal(ticket?.branch, BRANCH);
  assert.equal(verifierTicketSnapshot({ secret: SECRET, token, now: now + 5 * 60_000 + 1 }), null);
});

test("snapshot tickets reject tampering, invalid secrets, and malformed data", () => {
  const token = creerTicketSnapshot({ secret: SECRET, requestId: REQUEST_ID, siteId: SITE_ID, branch: BRANCH });
  const [payload, signature] = token.split(".");

  assert.equal(verifierTicketSnapshot({ secret: `${SECRET}x`, token }), null);
  assert.equal(verifierTicketSnapshot({ secret: SECRET, token: `${payload}x.${signature}` }), null);
  assert.equal(verifierTicketSnapshot({ secret: "short", token }), null);
  assert.throws(() => creerTicketSnapshot({
    secret: "short",
    requestId: REQUEST_ID,
    siteId: SITE_ID,
    branch: BRANCH,
  }), /32 octets/);
  assert.equal(verifierTicketSnapshot({ secret: SECRET, token: "malformed" }), null);
});

test("runner snapshot requests require a signed, recent, one-use request identity", () => {
  const now = 1_800_000_000_000;
  const timestamp = String(now);
  const nonce = "123e4567-e89b-42d3-a456-426614174002";
  const signature = signerDemandeSnapshot({
    secret: SECRET,
    requestId: REQUEST_ID,
    timestamp,
    nonce,
  });

  assert.equal(verifierDemandeSnapshot({
    secret: SECRET,
    requestId: REQUEST_ID,
    timestamp,
    nonce,
    signature,
    now,
  }), true);
  assert.equal(verifierDemandeSnapshot({
    secret: SECRET,
    requestId: SITE_ID,
    timestamp,
    nonce,
    signature,
    now,
  }), false);
  assert.equal(verifierDemandeSnapshot({
    secret: SECRET,
    requestId: REQUEST_ID,
    timestamp,
    nonce,
    signature,
    now: now + 60_001,
  }), false);
  assert.equal(verifierDemandeSnapshot({
    secret: "short",
    requestId: REQUEST_ID,
    timestamp,
    nonce,
    signature,
    now,
  }), false);
});
