import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { enregistrerNonce, purgerNoncesExpires } from "./nonce-store.mjs";

async function avecDossierNonce(action) {
  const dossier = await mkdtemp(path.join(tmpdir(), "mgs-nonce-test-"));
  try {
    await action(dossier);
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
}

test("un nonce reste rejete apres une nouvelle instance du worker", async () => {
  await avecDossierNonce(async (dossier) => {
    const nonce = randomUUID();

    assert.equal(await enregistrerNonce(dossier, nonce), true);
    assert.equal(await enregistrerNonce(dossier, nonce), false);
  });
});

test("deux requetes simultanees ne peuvent pas enregistrer le meme nonce", async () => {
  await avecDossierNonce(async (dossier) => {
    const nonce = randomUUID();
    const resultats = await Promise.all([
      enregistrerNonce(dossier, nonce),
      enregistrerNonce(dossier, nonce),
    ]);

    assert.deepEqual(resultats.sort(), [false, true]);
  });
});

test("la purge ne retire que les nonces expires", async () => {
  await avecDossierNonce(async (dossier) => {
    const expire = randomUUID();
    const actif = randomUUID();
    const maintenant = Date.now();
    await enregistrerNonce(dossier, expire);
    await enregistrerNonce(dossier, actif);
    await utimes(path.join(dossier, expire), (maintenant - 180_000) / 1_000, (maintenant - 180_000) / 1_000);

    await purgerNoncesExpires(dossier, maintenant - 120_000);

    assert.equal(await enregistrerNonce(dossier, expire), true);
    assert.equal(await enregistrerNonce(dossier, actif), false);
  });
});

test("un nonce mal forme est refuse avant de creer un fichier", async () => {
  await avecDossierNonce(async (dossier) => {
    await assert.rejects(enregistrerNonce(dossier, "../nonce"), /Nonce invalide/);
  });
});
