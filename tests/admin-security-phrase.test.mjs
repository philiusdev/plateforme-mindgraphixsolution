import assert from "node:assert/strict";
import test from "node:test";

import {
  hacherPhraseSecurite,
  phraseSecuriteValide,
  verifierPhraseSecurite,
} from "../lib/admin-security-phrase.ts";

test("les codes personnels doivent contenir exactement huit chiffres", () => {
  assert.equal(phraseSecuriteValide("1234567"), false);
  assert.equal(phraseSecuriteValide("1234abcd"), false);
  assert.equal(phraseSecuriteValide("12345678"), true);
  assert.equal(phraseSecuriteValide(" 12345678"), false);
  assert.equal(phraseSecuriteValide("１２３４５６７８"), false);
  assert.equal(phraseSecuriteValide("123456789"), false);
});

test("une phrase est conservée sous empreinte salée et vérifiée sans comparaison naïve", async () => {
  const phrase = "01234567";
  const empreinte = await hacherPhraseSecurite(phrase);

  assert.notEqual(empreinte.hash, phrase);
  assert.equal(await verifierPhraseSecurite(phrase, empreinte.salt, empreinte.hash), true);
  assert.equal(await verifierPhraseSecurite("01234568", empreinte.salt, empreinte.hash), false);

  const autreEmpreinte = await hacherPhraseSecurite(phrase);
  assert.notEqual(autreEmpreinte.salt, empreinte.salt);
  assert.notEqual(autreEmpreinte.hash, empreinte.hash);
});
