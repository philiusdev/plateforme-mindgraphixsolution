import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";

import {
  ALGORITHME_TOTP,
  CHIFFRES_TOTP,
  PERIODE_TOTP_SECONDES,
  chiffrerSecretTotp,
  chiffrementTotpDisponible,
  codeTotp,
  construireUrlOtpauth,
  decoderBase32,
  dechiffrerSecretTotp,
  encoderBase32,
  genererSecretTotp,
  normaliserSecretTotp,
  verifierCodeTotp,
} from "../lib/admin-totp.ts";

const SECRET_RFC = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890" ASCII, RFC 6238 SHA-1

test("l’algorithme annoncé est bien SHA-1, 6 chiffres, 30 secondes", () => {
  assert.equal(ALGORITHME_TOTP, "SHA1");
  assert.equal(CHIFFRES_TOTP, 6);
  assert.equal(PERIODE_TOTP_SECONDES, 30);
});

test("le Base32 d’un secret fait l’aller-retour sans perte", () => {
  const brut = randomBytes(20);
  const encode = encoderBase32(brut);
  assert.match(encode, /^[A-Z2-7]{32}$/);
  assert.deepEqual([...decoderBase32(encode)], [...brut]);
  assert.equal(decoderBase32("!!!"), null);
  assert.equal(decoderBase32("A"), null); // longueur insuffisante -> octets vides
});

test("les vecteurs RFC 6238 (SHA-1) sont reconnus à la précision de 6 chiffres", () => {
  // RFC 6238, App. B, mode SHA-1 : 94287082 / 07081804 / 14050471 / 89005924 / 69279037 / 65353130
  const vecteurs = [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ];
  for (const [temps, code] of vecteurs) {
    assert.equal(codeTotp(SECRET_RFC, temps * 1000), code, `vecteur T=${temps}`);
    assert.equal(verifierCodeTotp(SECRET_RFC, code, { maintenant: temps * 1000 }), true);
  }
});

test("le code à 6 chiffres change de fenêtre toutes les 30 secondes", () => {
  const a = codeTotp(SECRET_RFC, 59_000);
  const b = codeTotp(SECRET_RFC, 89_000);
  assert.notEqual(a, b);
});

test("la fenêtre de ± 1 période tolère la dérive d’horloge, et pas plus", () => {
  const code59 = codeTotp(SECRET_RFC, 59_000);
  assert.equal(verifierCodeTotp(SECRET_RFC, code59, { maintenant: 89_000 }), true);
  assert.equal(verifierCodeTotp(SECRET_RFC, code59, { maintenant: 119_000 }), false);
  assert.equal(verifierCodeTotp(SECRET_RFC, code59, { maintenant: 155_000 }), false);
});

test("un faux code, un code mal formé ou un secret invalide sont rejetés", () => {
  const maintenant = 59_000;
  assert.equal(verifierCodeTotp(SECRET_RFC, "000000", { maintenant }), codeTotp(SECRET_RFC, maintenant) === "000000");
  assert.equal(verifierCodeTotp(SECRET_RFC, "12345", { maintenant }), false);
  assert.equal(verifierCodeTotp(SECRET_RFC, "1234567", { maintenant }), false);
  assert.equal(verifierCodeTotp(SECRET_RFC, "abcdef", { maintenant }), false);
  assert.equal(verifierCodeTotp("pas-un-secret", "287082", { maintenant }), false);
  assert.equal(verifierCodeTotp("", "287082", { maintenant }), false);
});

test("un secret généré est aléatoire, Base32, et accepté par le vérificateur", () => {
  const secret = genererSecretTotp();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.equal(secret.length, 32);
  const maintenant = Date.now();
  const code = codeTotp(secret, maintenant);
  assert.equal(verifierCodeTotp(secret, code, { maintenant }), true);
  const autre = genererSecretTotp();
  assert.notEqual(autre, secret);
});

test("la normalisation accepte les espaces et la casse, refuse le reste", () => {
  assert.equal(normaliserSecretTotp("gezd gnbv gy3t qojq gezd gnbv gy3t qojq"), SECRET_RFC);
  assert.equal(normaliserSecretTotp(`  ${SECRET_RFC}  `), SECRET_RFC);
  assert.equal(normaliserSecretTotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ=="), SECRET_RFC);
  assert.equal(normaliserSecretTotp("SECRET_TROP_COURT"), null);
  assert.equal(normaliserSecretTotp(12345), null);
  assert.equal(normaliserSecretTotp("!!!!"), null);
});

test("l’URL otpauth porte les paramètres attendus par les applications", () => {
  const url = construireUrlOtpauth({ secret: SECRET_RFC, email: "Admin@Exemple.com", issuer: "MindGraphixSolution" });
  assert.equal(
    url,
    `otpauth://totp/MindGraphixSolution:admin%40exemple.com?secret=${SECRET_RFC}&issuer=MindGraphixSolution&algorithm=SHA1&digits=6&period=30`,
  );
  const secretSansIssuer = construireUrlOtpauth({ secret: SECRET_RFC, email: "a@b.c" });
  assert.match(secretSansIssuer, /^otpauth:\/\/totp\/MindGraphixSolution:a%40b\.c\?/);
  assert.match(secretSansIssuer, /issuer=MindGraphixSolution/);
  assert.match(url, /algorithm=SHA1/);
  assert.match(url, /digits=6/);
  assert.match(url, /period=30/);
});

test("le chiffrement exige la clé serveur et produit le format hexadécimal de la migration", () => {
  const cleSauvegardee = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  try {
    delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    assert.equal(chiffrementTotpDisponible(), false);
    assert.throws(() => chiffrerSecretTotp(SECRET_RFC), /MGS_COMPTES_FOURNISSEURS_CLE|chiffrement/i);

    process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("hex");
    assert.equal(chiffrementTotpDisponible(), true);
    const chiffre = chiffrerSecretTotp(SECRET_RFC);
    assert.match(chiffre.secret_ciphertext, /^[0-9a-f]+$/);
    assert.match(chiffre.secret_iv, /^[0-9a-f]{24}$/);
    assert.match(chiffre.secret_tag, /^[0-9a-f]{32}$/);
  } finally {
    if (cleSauvegardee === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = cleSauvegardee;
  }
});

test("une valeur mal formée de la clé désactive le chiffrement sans faux succès", () => {
  const cleSauvegardee = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  try {
    process.env.MGS_COMPTES_FOURNISSEURS_CLE = "trop-courte";
    assert.equal(chiffrementTotpDisponible(), false);
    assert.throws(() => chiffrerSecretTotp(SECRET_RFC));
  } finally {
    if (cleSauvegardee === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = cleSauvegardee;
  }
});

test("le secret chiffré ne se relit que côté serveur, et seulement intact", () => {
  const cleSauvegardee = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  try {
    process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("hex");
    const chiffre = chiffrerSecretTotp(SECRET_RFC);

    // Le secret en clair n'apparaît nulle part dans les colonnes persistées.
    assert.equal(chiffre.secret_ciphertext.includes(SECRET_RFC.toLowerCase()), false);
    assert.equal(chiffre.secret_ciphertext.includes(Buffer.from(SECRET_RFC).toString("hex")), false);
    assert.notEqual(createHash("sha256").update(SECRET_RFC).digest("hex"), chiffre.secret_ciphertext);

    // Le serveur peut relire le secret pour vérifier un code.
    const relu = dechiffrerSecretTotp(chiffre);
    assert.equal(relu, SECRET_RFC);
    assert.equal(verifierCodeTotp(relu, codeTotp(SECRET_RFC, 59_000), { maintenant: 59_000 }), true);

    // Toute altération invalide la lecture, jamais de valeur partielle.
    const tagAlteré = { ...chiffre, secret_tag: chiffre.secret_tag.replace(/^./, (c) => (c === "0" ? "1" : "0")) };
    assert.equal(dechiffrerSecretTotp(tagAlteré), null);
    const corpsAlteré = { ...chiffre, secret_ciphertext: chiffre.secret_ciphertext.replace(/^./, (c) => (c === "0" ? "1" : "0")) };
    assert.equal(dechiffrerSecretTotp(corpsAlteré), null);
    assert.equal(dechiffrerSecretTotp({ ...chiffre, secret_iv: "zz" }), null);
  } finally {
    if (cleSauvegardee === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = cleSauvegardee;
  }
});

test("avec une autre clé, le secret devient illisible sans lever d’exception", () => {
  const cleSauvegardee = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  try {
    process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("hex");
    const chiffre = chiffrerSecretTotp(SECRET_RFC);
    process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("hex");
    assert.equal(dechiffrerSecretTotp(chiffre), null);
  } finally {
    if (cleSauvegardee === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = cleSauvegardee;
  }
});

test("après vérification d’enrôlement, le secret en clair n’est plus relisible que via le serveur", () => {
  const cleSauvegardee = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  const secret = genererSecretTotp();
  const maintenant = Date.now();
  try {
    process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("hex");

    // 1. L'enrôlement vérifie un code SANS persister le secret.
    const code = codeTotp(secret, maintenant);
    assert.equal(verifierCodeTotp(secret, code, { maintenant }), true);

    // 2. Seule la copie chiffrée devient relisible, par le serveur, via la clé.
    const chiffre = chiffrerSecretTotp(secret);
    const relu = dechiffrerSecretTotp(chiffre);
    assert.equal(relu, secret);

    // 3. Le secret d'enrôlement est à usage unique : un nouvel enrôlement
    //    repart d'un secret frais, invérifiable avec l'ancien.
    const nouvelEnrolement = genererSecretTotp();
    assert.notEqual(nouvelEnrolement, secret);
    assert.equal(verifierCodeTotp(nouvelEnrolement, code, { maintenant }), false);

    // 4. Deux chiffrements du même secret donnent deux IV distincts
    //    (pas de motif exploitable entre deux enrôlements).
    const second = chiffrerSecretTotp(secret);
    assert.notEqual(second.secret_iv, chiffre.secret_iv);
    assert.equal(dechiffrerSecretTotp(second), secret);
  } finally {
    if (cleSauvegardee === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = cleSauvegardee;
  }
});
