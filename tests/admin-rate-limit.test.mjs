import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("la limitation de connexion est atomique et reservee au service", async () => {
  const migration = await lire(
    "../supabase/migrations/202611010001_limiter_connexions_administration.sql",
  );

  assert.match(migration, /create table if not exists public\.admin_auth_rate_limit_events/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /interval '15 minutes'/);
  assert.match(migration, /v_email_attempts >= 5 or v_ip_attempts >= 20/);
  assert.match(migration, /create or replace function public\.consume_admin_auth_rate_limit/);
  assert.match(migration, /create or replace function public\.reset_admin_auth_rate_limit/);
  assert.match(
    migration,
    /revoke all on function public\.consume_admin_auth_rate_limit\(text, text, text\) from public, anon, authenticated/,
  );
  assert.match(
    migration,
    /grant execute on function public\.consume_admin_auth_rate_limit\(text, text, text\) to service_role/,
  );
  // Aucune adresse en clair : seules des empreintes sont ecrites. Les colonnes
  // de la table sont `email_hash` et `ip_hash`, jamais `email` ni `ip`.
  assert.doesNotMatch(migration, /^\s*email\s+(text|varchar)/m);
  assert.doesNotMatch(migration, /^\s*ip\s+(text|varchar)/m);
});

test("les appels GitHub/Vercel sont limites par administrateur et adresse IP", async () => {
  const migration = await lire(
    "../supabase/migrations/202611070002_limiter_acces_fournisseurs_admin.sql",
  );
  const helper = await lire("../lib/admin-provider-rate-limit.ts");
  const inventaire = await lire("../app/api/admin/development/providers/route.ts");
  const deploiements = await lire("../app/api/admin/development/providers/deployments/route.ts");
  const depot = await lire("../app/api/admin/development/providers/github/repository/route.ts");
  const journaux = await lire(
    "../app/api/admin/development/providers/deployments/[deploymentId]/logs/route.ts",
  );
  const connexions = await lire("../app/api/admin/development/providers/connections/route.ts");

  assert.match(migration, /create table if not exists public\.admin_provider_rate_limit_events/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /v_tentatives_admin >= v_limite_admin or v_tentatives_ip >= v_limite_ip/);
  assert.match(migration, /revoke all on function public\.consume_admin_provider_rate_limit/);
  assert.match(migration, /grant execute on function public\.consume_admin_provider_rate_limit[\s\S]*to service_role/);
  assert.match(helper, /createHmac\("sha256", cle\)/);
  assert.match(helper, /empreinteIpRequete\(request\)/);
  assert.match(helper, /if \(error \|\| typeof data !== "boolean"\)[\s\S]*return "indisponible"/);
  assert.match(helper, /status: 429/);
  assert.match(helper, /status: 503/);
  assert.match(inventaire, /consommerLimiteFournisseur\(\s*"provider_inventory"/);
  assert.match(deploiements, /consommerLimiteFournisseur\(\s*"provider_deployments"/);
  assert.match(depot, /consommerLimiteFournisseur\(\s*"provider_repository"/);
  assert.match(journaux, /consommerLimiteFournisseur\(\s*"provider_logs"/);
  assert.equal((connexions.match(/verifierLimiteMutation\(request, authorization\.email\)/g) ?? []).length, 3);
  assert.match(connexions, /await journaliserAction\(admin, authorization\.email/);
  assert.doesNotMatch(connexions, /journaliserAction\([^;]*token/);
});

test("les routes de connexion comptent avant de parler au prestataire", async () => {
  const connexion = await lire("../app/api/admin/connexion/route.ts");
  assert.match(connexion, /consommerLimiteConnexion\("connexion", request, parsed\.data\.email\)/);
  assert.match(connexion, /reponseLimiteConnexion\(\)/);
  assert.match(connexion, /limite === "indisponible"[\s\S]*reponseLimiteConnexionIndisponible/);
  // Un envoi reussi n'est pas une authentification : il ne doit pas remettre
  // le compteur a zero, sinon l'attaquant le remet lui-meme a chaque envoi.
  assert.doesNotMatch(connexion, /reinitialiserLimiteConnexion/);

  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /consommerLimiteConnexion\(actionLimite, request, cleLimite\)/);
  assert.match(session, /reponseLimiteConnexion\(\)/);
  assert.match(session, /limite === "indisponible"[\s\S]*reponseLimiteConnexionIndisponible/);
  assert.match(session, /reinitialiserLimiteConnexion\(otpRequest \? "verification" : "session"/);
  // Le refus ne doit pas differer selon que l'adresse figure ou non au registre :
  // le controle du registre a lieu apres la verification du code, jamais avant.
  assert.doesNotMatch(session, /Vérification du registre avant OTP impossible/);

  const phrase = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(phrase, /limite === "indisponible"[\s\S]*reponseLimiteConnexionIndisponible/);

  const stepUp = await lire("../lib/admin-step-up-http.ts");
  assert.match(stepUp, /limite === "indisponible"[\s\S]*reponseLimiteConnexionIndisponible/);
});

test("le compteur ne stocke pas les adresses et journalise sans elles", async () => {
  const helper = await lire("../lib/admin-rate-limit.ts");
  assert.match(helper, /createHmac\("sha256", cle\)/);
  assert.match(helper, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(helper, /x-vercel-forwarded-for/);
  assert.match(helper, /Réessayez dans quinze minutes/);
  assert.match(helper, /Promise<ResultatLimiteConnexion>/);
  assert.match(helper, /return "indisponible"/);
  assert.match(helper, /status: 503/);
  assert.match(helper, /Retry-After": "60"/);
  assert.match(helper, /if \(typeof data !== "boolean"\)[\s\S]*return "indisponible"/);
  // Les erreurs ne doivent pas recopier l'adresse dans les journaux.
  const journaux = helper.match(/console\.error\([^;]+\);/g) ?? [];
  assert.ok(journaux.length >= 3);
  for (const ligne of journaux) {
    assert.doesNotMatch(ligne, /email|adresse/i, ligne);
  }
});

test("les reponses de la console ne restent pas en cache", async () => {
  const configuration = await lire("../next.config.ts");
  assert.match(configuration, /source: "\/api\/admin\/:path\*"/);
  assert.match(configuration, /"Cache-Control", value: "no-store, private, max-age=0"/);
  assert.match(configuration, /"Cross-Origin-Resource-Policy", value: "same-origin"/);
  assert.match(configuration, /source: "\/connexion\/:path\*"/);
});

test("la deconnexion efface aussi les donnees locales du poste", async () => {
  const deconnexion = await lire("../app/api/admin/deconnexion/route.ts");
  assert.match(deconnexion, /Clear-Site-Data/);
  assert.match(deconnexion, /"cache", "cookies", "storage"/);
});

test("la sonde de sante attend la migration du compteur", async () => {
  const sante = await lire("../app/api/health/route.ts");
  assert.match(sante, /DERNIERE_MIGRATION_ATTENDUE = "202611070002"/);
  assert.match(sante, /"admin_auth_rate_limit_events"/);
  assert.match(sante, /"admin_provider_rate_limit_events"/);
  assert.match(sante, /"admin_provider_connections"/);
  assert.match(sante, /"admin_provider_settings"/);
  assert.match(sante, /"admin_security_phrases"/);
  assert.match(sante, /"admin_security_events"/);
});
