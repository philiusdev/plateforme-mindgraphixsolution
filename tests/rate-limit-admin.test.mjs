import assert from "node:assert/strict";
import test from "node:test";

import {
  PROFIL_MODEREE,
  PROFIL_STRICT,
  consommerLimite,
  creerMagasinLimite,
} from "../lib/rate-limit-admin.ts";

const T0 = 1_700_000_000_000;

test("le profil strict admet dix tentatives puis refuse la onzieme", () => {
  const magasin = creerMagasinLimite();
  for (let i = 0; i < 10; i += 1) {
    const decision = consommerLimite(PROFIL_STRICT, "test-strict", "a@exemple.test", "203.0.113.10", T0 + i, magasin);
    assert.equal(decision.autorisee, true, `tentative ${i + 1}`);
  }
  const onzieme = consommerLimite(PROFIL_STRICT, "test-strict", "a@exemple.test", "203.0.113.10", T0 + 11, magasin);
  assert.equal(onzieme.autorisee, false);
  assert.ok(onzieme.retryAfterSecondes > 0);
});

test("le profil strict bloque immediatement et progressivement", () => {
  const magasin = creerMagasinLimite();
  for (let i = 0; i < 10; i += 1) {
    consommerLimite(PROFIL_STRICT, "test-blocage", "b@exemple.test", "203.0.113.11", T0 + i, magasin);
  }
  // Premiere faute : blocage de quinze minutes.
  const depassement = consommerLimite(PROFIL_STRICT, "test-blocage", "b@exemple.test", "203.0.113.11", T0 + 20, magasin);
  assert.equal(depassement.autorisee, false);
  assert.ok(depassement.retryAfterSecondes >= 890, `retryAfter=${depassement.retryAfterSecondes}`);
  // Le blocage frappe encore a mi-chemin du delai.
  const pendantBlocage = consommerLimite(PROFIL_STRICT, "test-blocage", "b@exemple.test", "203.0.113.11", T0 + 10 * 60_000, magasin);
  assert.equal(pendantBlocage.autorisee, false);
  assert.ok(pendantBlocage.retryAfterSecondes > 0);
  // Une fois le blocage et la fenetre ecoules, le compteur repart.
  const apresBlocage = consommerLimite(PROFIL_STRICT, "test-blocage", "b@exemple.test", "203.0.113.11", T0 + 16 * 60_000, magasin);
  assert.equal(apresBlocage.autorisee, true);
  // Remplir la nouvelle fenetre puis depasser encore : le blocage double.
  for (let i = 0; i < 9; i += 1) {
    consommerLimite(PROFIL_STRICT, "test-blocage", "b@exemple.test", "203.0.113.11", T0 + 16 * 60_000 + 1000 + i, magasin);
  }
  const secondBlocage = consommerLimite(PROFIL_STRICT, "test-blocage", "b@exemple.test", "203.0.113.11", T0 + 16 * 60_000 + 2000, magasin);
  assert.equal(secondBlocage.autorisee, false);
  assert.equal(secondBlocage.strikes, 2);
  assert.ok(secondBlocage.retryAfterSecondes >= 1700, `retryAfter=${secondBlocage.retryAfterSecondes}`);
});

test("le profil modere tolere les rafales legitimes puis degrade", () => {
  const magasin = creerMagasinLimite();
  for (let i = 0; i < PROFIL_MODEREE.limiteCompte; i += 1) {
    const decision = consommerLimite(PROFIL_MODEREE, "test-modere", "c@exemple.test", "203.0.113.12", T0 + i, magasin);
    assert.equal(decision.autorisee, true, `requete ${i + 1}`);
  }
  // Deux depassements en graciete : refus sans blocage, puis le troisieme bloque.
  for (let i = 1; i <= PROFIL_MODEREE.seuilGrace; i += 1) {
    const refus = consommerLimite(PROFIL_MODEREE, "test-modere", "c@exemple.test", "203.0.113.12", T0 + 1000 + i, magasin);
    assert.equal(refus.autorisee, false);
  }
  const troisieme = consommerLimite(PROFIL_MODEREE, "test-modere", "c@exemple.test", "203.0.113.12", T0 + 1000 + PROFIL_MODEREE.seuilGrace + 1, magasin);
  assert.equal(troisieme.autorisee, false);
  assert.ok(troisieme.strikes >= 3);
  assert.ok(troisieme.retryAfterSecondes >= 60, "le troisieme depassement bloque pour plusieurs minutes");
});

test("le compteur par IP refuse une rafale repartie sur plusieurs comptes", () => {
  const magasin = creerMagasinLimite();
  const ip = "203.0.113.13";
  // Le quota par IP du profil strict est de 40 : quatre comptes de 10 each
  // l'epuisent, le cinquieme compte est refuse malgre un quota vierge.
  for (let compte = 0; compte < 4; compte += 1) {
    for (let i = 0; i < 10; i += 1) {
      consommerLimite(PROFIL_STRICT, "test-ip", `d${compte}@exemple.test`, ip, T0 + compte * 100 + i, magasin);
    }
  }
  const refuseSurIp = consommerLimite(PROFIL_STRICT, "test-ip", "nouveau@exemple.test", ip, T0 + 10_000, magasin);
  assert.equal(refuseSurIp.autorisee, false);
  // Depuis une autre IP, le meme compte est admis : c'est bien l'IP qui est pleine.
  const autreIp = consommerLimite(PROFIL_STRICT, "test-ip", "nouveau@exemple.test", "203.0.113.14", T0 + 10_001, magasin);
  assert.equal(autreIp.autorisee, true);
});

test("les fautes expirent apres l'horizon de conservation", () => {
  const magasin = creerMagasinLimite();
  for (let i = 0; i < 10; i += 1) {
    consommerLimite(PROFIL_STRICT, "test-horizon", "e@exemple.test", "203.0.113.15", T0 + i, magasin);
  }
  consommerLimite(PROFIL_STRICT, "test-horizon", "e@exemple.test", "203.0.113.15", T0 + 20, magasin);
  const auDela = T0 + PROFIL_STRICT.strikesHorizonMs + PROFIL_STRICT.fenetreMs + 60_000;
  const decision = consommerLimite(PROFIL_STRICT, "test-horizon", "e@exemple.test", "203.0.113.15", auDela, magasin);
  assert.equal(decision.autorisee, true);
  assert.equal(decision.strikes, 0);
});
