import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import test from "node:test";

import {
  NOMBRE_CODES_RECUPERATION,
  empreintesCodesRecuperation,
  empreinteCodeRecuperation,
  enregistrerCodesRecuperation,
  formaterCodeRecuperation,
  genererCodesRecuperation,
  lireSyntheseRecuperation,
  normaliserCodeRecuperation,
  previsualiserCodeRecuperation,
  verifierEtConsommerCodeRecuperation,
} from "../lib/admin-totp-recovery.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

const EMAIL = "admin@example.com";

function clientRecuperationStub({ lignes = [], erreur = null, rpcErreur = null } = {}) {
  const etat = {
    lignes: lignes.map((ligne) => ({ ...ligne })),
    appelsRpc: [],
  };
  return {
    etat,
    from(table) {
      assert.equal(table, "admin_recovery_codes");
      return {
        select() {
          return {
            async eq(_colonne, valeur) {
              return {
                data: etat.lignes.filter((ligne) => ligne.admin_email === valeur),
                error: erreur,
              };
            },
          };
        },
        update(values) {
          return {
            eq(colonne, valeur) {
              assert.equal(colonne, "admin_email");
              return {
                eq(colonne2, valeur2) {
                  assert.equal(colonne2, "code_hash");
                  return {
                    is(colonne3, valeur3) {
                      assert.equal(colonne3, "utilise_le");
                      assert.equal(valeur3, null);
                      return {
                        async select() {
                          const touchee = etat.lignes.filter(
                            (ligne) => ligne.admin_email === valeur
                              && ligne.code_hash === valeur2
                              && ligne.utilise_le == null,
                          );
                          for (const ligne of touchee) ligne.utilise_le = values.utilise_le;
                          return { data: touchee.map((ligne) => ({ admin_email: ligne.admin_email })), error: erreur };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
        delete() {
          return {
            async eq(_colonne, valeur) {
              etat.lignes = etat.lignes.filter((ligne) => ligne.admin_email !== valeur);
              return { data: null, error: erreur };
            },
          };
        },
      };
    },
    async rpc(nom, args) {
      etat.appelsRpc.push([nom, args]);
      if (rpcErreur) return { data: null, error: rpcErreur };
      // Rotation transactionnelle : delete du lot precedent puis insert du bon.
      etat.lignes = etat.lignes.filter((ligne) => ligne.admin_email !== args.p_email);
      const maintenant = new Date().toISOString();
      for (const empreinte of args.p_empreintes) {
        etat.lignes.push({ admin_email: args.p_email, code_hash: empreinte, utilise_le: null, cree_le: maintenant });
      }
      return { data: args.p_empreintes.length, error: null };
    },
  };
}

async function lotEnregistre(stub, email = EMAIL) {
  const codes = genererCodesRecuperation();
  const empreintes = empreintesCodesRecuperation(codes);
  const resultat = await enregistrerCodesRecuperation(stub, email, empreintes);
  assert.equal(resultat, "ok");
  return codes;
}

test("les codes generes sont dix, uniques et au format XXXX-XXXX-XXXX-XXXX", () => {
  const codes = genererCodesRecuperation();
  assert.equal(codes.length, NOMBRE_CODES_RECUPERATION);
  assert.equal(new Set(codes).size, NOMBRE_CODES_RECUPERATION);
  for (const code of codes) {
    assert.match(code, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  }
});

test("la normalisation tolere casse, espaces et tirets, et rejette le reste", () => {
  assert.equal(normaliserCodeRecuperation("a1b2-c3d4-e5f6-a7b8"), "A1B2C3D4E5F6A7B8");
  assert.equal(normaliserCodeRecuperation("  A1B2 C3D4 E5F6 A7B8 "), "A1B2C3D4E5F6A7B8");
  assert.equal(normaliserCodeRecuperation("A1B2C3D4E5F6A7B8"), "A1B2C3D4E5F6A7B8");
  assert.equal(normaliserCodeRecuperation("A1B2C3D4E5F6A7B"), null);
  assert.equal(normaliserCodeRecuperation("A1B2C3D4E5F6A7B8FF"), null);
  assert.equal(normaliserCodeRecuperation("G1B2C3D4E5F6A7B8"), null);
  assert.equal(normaliserCodeRecuperation(""), null);
  assert.equal(normaliserCodeRecuperation(null), null);
  assert.equal(normaliserCodeRecuperation(12345678), null);
});

test("l'empreinte est le SHA-256 du code normalise, jamais du code formate", () => {
  const empreinte = empreinteCodeRecuperation("A1B2C3D4E5F6A7B8");
  assert.match(empreinte, /^[a-f0-9]{64}$/);
  assert.equal(empreinte, createHash("sha256").update("A1B2C3D4E5F6A7B8", "utf8").digest("hex"));
  assert.deepEqual(empreintesCodesRecuperation(["a1b2-c3d4-e5f6-a7b8"]), [empreinte]);
});

test("formaterCodeRecuperation regroupe par quatre", () => {
  assert.equal(formaterCodeRecuperation("A1B2C3D4E5F6A7B8"), "A1B2-C3D4-E5F6-A7B8");
});

test("aller-retour : generer, stocker, verifier, consommer une fois", async () => {
  const stub = clientRecuperationStub();
  const codes = await lotEnregistre(stub);
  // Premier usage : accepte et consomme atomiquement.
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[3]), "valide");
  // Reutilisation : refusee.
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[3]), "invalide");
  // Un autre code du lot fonctionne encore.
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[4]), "valide");
});

test("deux presentations simultanees du meme code ne passent pas toutes les deux", async () => {
  const stub = clientRecuperationStub();
  const codes = await lotEnregistre(stub);
  const [a, b] = await Promise.all([
    verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[0]),
    verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[0]),
  ]);
  // Le stub serialise les ecritures ; la base garantit l'unicite pareille.
  // Ici un seul peut valoir "valide".
  assert.deepEqual([a, b].sort(), ["invalide", "valide"]);
});

test("la regeneration revoque les anciens codes avant d'en creer de nouveaux", async () => {
  const stub = clientRecuperationStub();
  const premierLot = await lotEnregistre(stub);
  const secondLot = await lotEnregistre(stub);
  assert.equal(stub.etat.appelsRpc.length, 2);
  // L'ancien lot est mort.
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, premierLot[0]), "invalide");
  // Le nouveau lot est vivant.
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, secondLot[0]), "valide");
});

test("la generation echoue sans toucher a la base quand le RPC refuse", async () => {
  const stub = clientRecuperationStub({ rpcErreur: { code: "PGRST202" } });
  const resultat = await enregistrerCodesRecuperation(stub, EMAIL, Array(10).fill("ab".repeat(32)));
  assert.equal(resultat, "indisponible");
  assert.equal(stub.etat.lignes.length, 0);
});

test("une table absente ferme le parcours sans passeport : indisponible", async () => {
  const stub = clientRecuperationStub({ erreur: { code: "42P01" } });
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, "A1B2-C3D4-E5F6-A7B8"), "indisponible");
  assert.equal(await previsualiserCodeRecuperation(stub, EMAIL, "A1B2-C3D4-E5F6-A7B8"), "indisponible");
  assert.equal(await lireSyntheseRecuperation(stub, EMAIL), "indisponible");
});

test("le previsualiseur ne consomme pas le code", async () => {
  const stub = clientRecuperationStub();
  const codes = await lotEnregistre(stub);
  assert.equal(await previsualiserCodeRecuperation(stub, EMAIL, codes[2]), "valide");
  assert.equal(await previsualiserCodeRecuperation(stub, EMAIL, codes[2]), "valide");
  // Le code est toujours consommable ensuite, une seule fois.
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[2]), "valide");
  assert.equal(await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[2]), "invalide");
});

test("la synthese compte les restants sans jamais exposer les codes", async () => {
  const stub = clientRecuperationStub();
  const codes = await lotEnregistre(stub);
  const initiale = await lireSyntheseRecuperation(stub, EMAIL);
  assert.equal(initiale.restants, 10);
  assert.equal(initiale.total, 10);
  assert.match(initiale.generes_le, /^\d{4}-\d{2}-\d{2}T/);
  await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[0]);
  await verifierEtConsommerCodeRecuperation(stub, EMAIL, codes[1]);
  const apres = await lireSyntheseRecuperation(stub, EMAIL);
  assert.equal(apres.restants, 8);
  assert.equal(apres.total, 10);
  assert.ok(!("code_hash" in apres) && !("codes" in apres));
});

test("la synthese d'un compte sans code est un zero explicite", async () => {
  const stub = clientRecuperationStub();
  assert.deepEqual(await lireSyntheseRecuperation(stub, EMAIL), { generes_le: null, restants: 0, total: 0 });
});

test("la migration 202611160010 cree la table, la verrouille et documente le retour arriere", async () => {
  const migration = await lire("../supabase/migrations/202611160010_recovery_codes_admin.sql");
  assert.match(migration, /create table if not exists public\.admin_recovery_codes/);
  assert.match(migration, /admin_email text not null/);
  assert.match(migration, /code_hash text not null unique/);
  assert.match(migration, /utilise_le timestamptz/);
  assert.match(migration, /cree_le timestamptz not null default now\(\)/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all on table public\.admin_recovery_codes from public, anon, authenticated/);
  assert.match(migration, /grant select, insert, update, delete on table public\.admin_recovery_codes to service_role/);
  assert.match(migration, /regenerer_codes_recuperation_admin/);
  // Rotation transactionnelle : delete puis insert dans la meme fonction.
  assert.match(migration, /delete from public\.admin_recovery_codes where admin_email = p_email/);
  assert.match(migration, /insert into public\.admin_recovery_codes \(admin_email, code_hash\)/);
  assert.match(migration, /RETOUR ARRIERE/);
  assert.match(migration, /drop table if exists public\.admin_recovery_codes/);
  // La consommation atomique vit dans le module applicatif : update ...
  // where ... and utilise_le is null, en une seule ecriture.
  const moduleTs = await lire("../lib/admin-totp-recovery.ts");
  assert.match(moduleTs, /\.is\("utilise_le", null\)/);
  assert.match(moduleTs, /\.eq\("code_hash", empreinte\)/);
  assert.equal(existsSync(new URL("../supabase/migrations/202611160010_recovery_codes_admin.sql", import.meta.url)), true);
});

test("la sonde de sante attend la derniere migration livree (202611200001)", async () => {
  const sonde = await lire("../app/api/health/route.ts");
  assert.match(sonde, /DERNIERE_MIGRATION_ATTENDUE = "202611200001"/);
  assert.match(sonde, /admin_recovery_codes/);
});

test("l'activation enrole les codes et ne les renvoie jamais deux fois", async () => {
  const route = await lire("../app/api/admin/securite/totp/route.ts");
  // Les codes partent dans la reponse d'activation, une seule fois.
  assert.match(route, /codes_recuperation: codesRecuperation/);
  // Le stockage se fait AVANT l'authentificateur (fail-closed).
  const indexRecuperation = route.indexOf("enregistrerCodesRecuperation");
  const indexUpsert = route.indexOf(".upsert(");
  assert.ok(indexRecuperation > 0 && indexUpsert > indexRecuperation);
  // La regeneration exige le code personnel du titulaire.
  assert.match(route, /recovery_regenerate/);
  assert.match(route, /RECUPERATION_REQUIERT_2FA/);
  assert.match(route, /totp_recuperation_regenere/);
});

test("la desactivation purge les codes de recuperation de la cible", async () => {
  const route = await lire("../app/api/admin/securite/totp/route.ts");
  // La desactivation purge les codes de recuperation de la cible.
  const indexDesactivation = route.indexOf("const cible = corps.target");
  const section = route.slice(indexDesactivation);
  assert.match(section, /purgerCodesRecuperation\(admin, cible\)/);
});

test("verify-login accepte recovery_code et le consomme une seule fois", async () => {
  const route = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(route, /recovery_code: z\.string\(\)/);
  assert.match(route, /verifierEtConsommerCodeRecuperation/);
  assert.match(route, /totp_recovery_utilise/);
  assert.match(route, /totp_recovery_echec/);
  assert.match(route, /RECUPERATION_CODE_INCORRECT/);
  // Le code personnel reste obligatoire : la finalisation est appelee avec
  // les deux seconds facteurs, et la fonction exige le code personnel en amont.
  const appels = route.match(/finaliserAvecTotp\(admin, email, corps\.data\.totp_code, corps\.data\.recovery_code\)/g) ?? [];
  assert.equal(appels.length, 2);
  assert.match(route, /recoveryCode\?: string/);
});

test("le code de secours est verifie par Better Auth, jamais par la console", async () => {
  // Le jeton du lien magique est echange par `/api/admin/session` ; le code de
  // secours part vers l'endpoint natif de Better Auth, relaye par le proxy.
  const route = await lire("../app/api/admin/session/route.ts");
  assert.doesNotMatch(route, /recovery_code|previsualiserCodeRecuperation/);
  assert.doesNotMatch(route, /verifierEtConsommerCodeRecuperation/);

  const proxy = await lire("../app/api/auth/[...chemin]/route.ts");
  assert.match(proxy, /\/api\/auth\//);
  assert.match(proxy, /recopierCookies/);

  const totp = await lire("../components/admin-login-totp.tsx");
  assert.match(totp, /\/api\/auth\/two-factor\/verify-backup-code/);
});

test("la reinitialisation owner exige la permission owner et le code personnel", async () => {
  const route = await lire("../app/api/admin/securite/totp/reinitialiser/route.ts");
  assert.match(route, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(route, /exigerReauthentification/);
  assert.match(route, /TOTP_REINITIALISATION_SOI_MEME/);
  assert.match(route, /min\(20/);
  assert.match(route, /totp_reinitialise_par/);
  assert.match(route, /admin_authenticators/);
  assert.match(route, /admin_recovery_codes/);
  // Aucun secret, aucun code dans la trace.
  assert.doesNotMatch(route, /codes_recuperation:/);
  assert.doesNotMatch(route, /secret_ciphertext/);
  // Refus de se reinitialiser soi-meme, explicite.
  assert.match(route, /cible === authorization\.email/);
  // Aucune reinitialisation fictive d'un compte sans 2FA.
  assert.match(route, /TOTP_INEXISTANT/);
});
