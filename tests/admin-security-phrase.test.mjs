import assert from "node:assert/strict";
import test from "node:test";

import {
  hacherPhraseSecurite,
  phraseSecuriteValide,
  verifierPhraseSecurite,
} from "../lib/admin-security-phrase.ts";

test("les codes personnels acceptent 8 lettres, chiffres et symboles sans espace", () => {
  assert.equal(phraseSecuriteValide("1234567"), false);
  assert.equal(phraseSecuriteValide("12345678"), true);
  assert.equal(phraseSecuriteValide("aB4!xY2?"), true);
  assert.equal(phraseSecuriteValide("!@#$%^&*"), true);
  assert.equal(phraseSecuriteValide(" 2345678"), false);
  assert.equal(phraseSecuriteValide("１２３４５６７８"), false);
  assert.equal(phraseSecuriteValide("abcd12345"), false);
});

test("une phrase est conservée sous empreinte salée et vérifiée sans comparaison naïve", async () => {
  const phrase = "aB4!xY2?";
  const empreinte = await hacherPhraseSecurite(phrase);

  assert.notEqual(empreinte.hash, phrase);
  assert.equal(await verifierPhraseSecurite(phrase, empreinte.salt, empreinte.hash), true);
  assert.equal(await verifierPhraseSecurite("01234568", empreinte.salt, empreinte.hash), false);

  const autreEmpreinte = await hacherPhraseSecurite(phrase);
  assert.notEqual(autreEmpreinte.salt, empreinte.salt);
  assert.notEqual(autreEmpreinte.hash, empreinte.hash);
});
