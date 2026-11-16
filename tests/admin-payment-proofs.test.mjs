import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";

import {
  decoderPreuve,
  detecterMimeParMagicBytes,
  TAILLE_PREUVE_MAX_OCTETS,
} from "../lib/payment-proofs.ts";

function makeJpeg() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
}

function makePng() {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
}

function makePdf() {
  return Buffer.from("%PDF-1.4\n");
}

function bufferToBase64(buf) {
  return buf.toString("base64");
}

test("detection par magic bytes : JPEG, PNG, PDF", () => {
  assert.equal(detecterMimeParMagicBytes(makeJpeg()), "image/jpeg");
  assert.equal(detecterMimeParMagicBytes(makePng()), "image/png");
  assert.equal(detecterMimeParMagicBytes(makePdf()), "application/pdf");
  assert.equal(detecterMimeParMagicBytes(Buffer.from("MZ")), null);
  assert.equal(detecterMimeParMagicBytes(Buffer.alloc(0)), null);
});

test("decoderPreuve accepte un JPEG valide et refuse un file vide", () => {
  const jpeg = makeJpeg();
  const decode = decoderPreuve(bufferToBase64(jpeg));
  assert.equal(decode.ok, true);
  if (decode.ok) {
    assert.equal(decode.fichier.mime, "image/jpeg");
    assert.equal(decode.fichier.hash, createHash("sha256").update(jpeg).digest("hex"));
  }
  const rejete = decoderPreuve("");
  assert.equal(rejete.ok, false);
});

test("decoderPreuve refuse les formats non autorises (eux verifies au contenu)", () => {
  const gif = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  const decode = decoderPreuve(bufferToBase64(gif));
  assert.equal(decode.ok, false);
});

test("decoderPreuve refuse les fichiers trop volumineux", () => {
  const tropGros = randomBytes(TAILLE_PREUVE_MAX_OCTETS + 1);
  const decode = decoderPreuve(bufferToBase64(tropGros));
  assert.equal(decode.ok, false);
});
