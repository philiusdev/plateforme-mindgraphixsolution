import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

// La limitation de connexion atomique vivait dans une migration du dossier
// `supabase/`, supprime depuis : elle est appliquee par mgs-vps.

test("les routes de connexion relaient la limitation a l'API", async () => {
  // La console ne compte plus les tentatives elle-meme : `mgs-vps` applique
  // une limite par IP sur `/v1/admin/connexion` (5 par minute) et Better Auth
  // limite ses propres endpoints. La console ne parle jamais au prestataire
  // email et n'ouvre aucune session avant l'echange cote serveur.
  const connexion = await lire("../app/api/admin/connexion/route.ts");
  assert.match(connexion, /\/v1\/admin\/connexion/);
  assert.match(connexion, /entetesRelayes/);
  assert.doesNotMatch(connexion, /@supabase\/|createClient/);
  assert.doesNotMatch(connexion, /resend|sendgrid|smtp/i);

  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /\/api\/auth\/magic-link\/verify/);
  assert.match(session, /\/v1\/admin\/session/);
  assert.match(session, /recopierCookies/);
  assert.doesNotMatch(session, /consommerLimiteConnexion/);

  // La verification du code personnel est faite par mgs-vps : la console ne
  // tient plus de compteur local pour cette garde, elle relaie la session et
  // le code. Le verrou de trois echecs est teste dans mgs-vps.
  const stepUp = await lire("../lib/admin-step-up-http.ts");
  assert.match(stepUp, /\/v1\/admin\/security-phrase\/verifier/);
  assert.doesNotMatch(stepUp, /consommerLimiteConnexion|reponseLimiteConnexion/);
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

test("la sonde de sante ne sonde plus les tables Supabase (sonde mgs)", async () => {
  const sante = await lire("../app/api/health/route.ts");
  assert.doesNotMatch(sante, /DERNIERE_MIGRATION_ATTENDUE/);
  assert.doesNotMatch(sante, /admin_auth_rate_limit_events|admin_provider_rate_limit_events|admin_security_phrases|TABLE_SANTE/);
  assert.match(sante, /sonderMgs\(\)/);
  assert.match(sante, /"api mgs"/);
  assert.match(sante, /"base de donnees"/);
});

