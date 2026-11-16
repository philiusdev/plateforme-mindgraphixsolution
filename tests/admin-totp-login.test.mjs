import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  chiffrerSecretTotp,
  codeTotp,
  genererSecretTotp,
} from "../lib/admin-totp.ts";
import { verifierTotpConnexion } from "../lib/admin-totp-connexion.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");
const CLE_TEST = "ab".repeat(32); // 32 octets en hexadecimal, comme en production

function avecCle(fn) {
  const ancienne = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  process.env.MGS_COMPTES_FOURNISSEURS_CLE = CLE_TEST;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (ancienne === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
      else process.env.MGS_COMPTES_FOURNISSEURS_CLE = ancienne;
    });
}

function clientStub({ data = null, erreur = null, lever = false } = {}) {
  const appels = [];
  return {
    appels,
    from(table) {
      appels.push(table);
      return {
        select() {
          return {
            eq(colonne, valeur) {
              appels.push([colonne, valeur]);
              return {
                async maybeSingle() {
                  if (lever) throw new Error("panne simulee");
                  return { data, error: erreur };
                },
              };
            },
          };
        },
      };
    },
  };
}

function ligneVerifiee(secret) {
  return { ...chiffrerSecretTotp(secret), verified: true };
}

test("un admin sans 2FA active traverse la connexion sans code (pass-through)", async () => {
  await avecCle(async () => {
    // Aucun authentificateur enregistre.
    const sansLigne = await verifierTotpConnexion(clientStub({ data: null }), "admin@example.com");
    assert.deepEqual(sansLigne, { statut: "non_requis" });
    // Enrolement commence mais jamais verifie : pas de 2FA active non plus.
    const nonVerifie = await verifierTotpConnexion(
      clientStub({ data: { ...chiffrerSecretTotp(genererSecretTotp()), verified: false } }),
      "admin@example.com",
    );
    assert.deepEqual(nonVerifie, { statut: "non_requis" });
  });
});

test("un admin avec 2FA verifiee est refuse tant qu'aucun code n'est soumis", async () => {
  await avecCle(async () => {
    const secret = genererSecretTotp();
    const sansCode = await verifierTotpConnexion(
      clientStub({ data: ligneVerifiee(secret) }),
      "admin@example.com",
    );
    assert.deepEqual(sansCode, { statut: "sans_code" });
  });
});

test("un admin avec 2FA verifiee est accepte avec le bon code", async () => {
  await avecCle(async () => {
    const secret = genererSecretTotp();
    const code = codeTotp(secret, Date.now());
    assert.match(code, /^\d{6}$/);
    const reponse = await verifierTotpConnexion(
      clientStub({ data: ligneVerifiee(secret) }),
      "admin@example.com",
      code,
    );
    assert.deepEqual(reponse, { statut: "code_valide" });
  });
});

test("un code faux ou mal forme est rejete, jamais le secret", async () => {
  await avecCle(async () => {
    const secret = genererSecretTotp();
    const data = ligneVerifiee(secret);
    const courant = codeTotp(secret, Date.now());
    const faux = courant === "000000" ? "000001" : "000000";
    assert.deepEqual(
      await verifierTotpConnexion(clientStub({ data }), "a@example.com", faux),
      { statut: "code_invalide" },
    );
    assert.deepEqual(
      await verifierTotpConnexion(clientStub({ data }), "a@example.com", "12345"),
      { statut: "code_invalide" },
    );
    assert.deepEqual(
      await verifierTotpConnexion(clientStub({ data }), "a@example.com", "abcdef"),
      { statut: "code_invalide" },
    );
  });
});

test("une table absente ne verrouille personne : personne n'a pu s'enroler", async () => {
  await avecCle(async () => {
    for (const code of ["42P01", "PGRST205"]) {
      const reponse = await verifierTotpConnexion(
        clientStub({ erreur: { code } }),
        "admin@example.com",
      );
      assert.deepEqual(reponse, { statut: "schema_absent" });
    }
  });
});

test("une erreur de lecture, une panne ou une ligne alteree ferment la porte", async () => {
  await avecCle(async () => {
    assert.deepEqual(
      await verifierTotpConnexion(clientStub({ erreur: { code: "XX001" } }), "a@example.com"),
      { statut: "indisponible", detail: "lecture" },
    );
    assert.deepEqual(
      await verifierTotpConnexion(clientStub({ lever: true }), "a@example.com"),
      { statut: "indisponible", detail: "lecture" },
    );
    const alteree = { secret_ciphertext: "zz", secret_iv: "12", secret_tag: "34", verified: true };
    assert.deepEqual(
      await verifierTotpConnexion(clientStub({ data: alteree }), "a@example.com", "123456"),
      { statut: "indisponible", detail: "cle" },
    );
  });
});

test("l'adresse est normalisee avant la lecture en base", async () => {
  await avecCle(async () => {
    const stub = clientStub({ data: null });
    await verifierTotpConnexion(stub, "  ADMIN@Example.COM ");
    assert.deepEqual(stub.appels.at(-1), ["admin_email", "admin@example.com"]);
  });
});

test("verify-login exige le second facteur avant toute activation", async () => {
  const route = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(route, /totp_code: z\.string\(\)/);
  assert.match(route, /requires_totp: true/);
  assert.match(route, /pending_totp: email/);
  assert.match(route, /totp_verification_login_succes/);
  assert.match(route, /totp_verification_login_echec/);
  // La branche « en attente de 2FA » rend la main avant le reset du compteur et
  // avant la pose du cookie d'activite : la session n'est pas activee.
  const indexAttente = route.indexOf("requires_totp: true");
  const indexReinitialisation = route.indexOf('reinitialiserLimiteConnexion("verification", email)');
  assert.ok(indexAttente > 0 && indexReinitialisation > indexAttente);
  // Le double appel reste possible : code personnel seul, puis code personnel + totp_code.
  assert.match(route, /finaliserAvecTotp\(admin, email, corps\.data\.totp_code, corps\.data\.recovery_code\)/);
});

test("la route session accepte totp_code et n'active jamais sans lui", async () => {
  const route = await lire("../app/api/admin/session/route.ts");
  assert.match(route, /totp_code/);
  assert.match(route, /verifierTotpConnexion/);
  assert.match(route, /requires_totp: true/);
  assert.match(route, /pending_totp: adresseConnectee/);
  assert.match(route, /totp_verification_login_succes/);
  assert.match(route, /totp_verification_login_echec/);
  // Cette route n'ouvre jamais la session : le cookie d'activite en sort efface.
  assert.doesNotMatch(route, /NOM_COOKIE_ACTIVITE, activite/);
});

test("le formulaire de connexion demande le code de l'application apres le code personnel", async () => {
  const formulaire = await lire("../components/admin-login-security-form.tsx");
  assert.match(formulaire, /requires_totp/);
  assert.match(formulaire, /totp_code/);
  assert.match(formulaire, /longueur=\{6\}/);
  assert.match(formulaire, /numerique/);
});

test("l'echappatoire « required sans enrolement » reste documentee dans le module", async () => {
  const aide = await lire("../lib/admin-totp-connexion.ts");
  assert.match(aide, /TOTP_ADMIN_POLICY=required/);
  assert.match(aide, /admin_authenticators\.verified/);
});
