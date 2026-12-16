import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const registre = readFileSync(
  new URL("../app/api/admin/registre/route.ts", import.meta.url),
  "utf8",
);
const health = readFileSync(
  new URL("../app/api/health/route.ts", import.meta.url),
  "utf8",
);
const reinitialisationTotp = readFileSync(
  new URL("../app/api/admin/securite/totp/reinitialiser/route.ts", import.meta.url),
  "utf8",
);
const ecranRegistre = readFileSync(
  new URL("../components/admin-registre.tsx", import.meta.url),
  "utf8",
);

test("les comptes admin sont provisionnes par mgs-vps, sans creation Supabase", () => {
  // Le registre ne cree plus de compte Auth Supabase : `mgs-vps` resout ou
  // cree le compte Better Auth, puis inscrit l'administrateur. La console ne
  // fait que relayer l'adresse et le role.
  assert.match(registre, /\/v1\/admin\/platform-admins/);
  assert.doesNotMatch(registre, /@supabase|createUser\(|user_metadata/);
  // La fonction Edge `auth-email-start` et sa migration ont ete supprimees
  // avec le dossier `supabase/` : plus rien ne peut les rappeler.
});

test("la sonde de sante ne lit plus les migrations Supabase (sonde mgs)", () => {
  assert.doesNotMatch(health, /DERNIERE_MIGRATION_ATTENDUE/);
  assert.match(health, /sonderMgs\(\)/);
});

test("la reinitialisation de la 2FA relaie l'adresse vers mgs-vps", () => {
  // La console ne detient ni secret TOTP ni acces SQL : elle resout l'adresse
  // dans le registre puis laisse mgs-vps appliquer ses quatre verrous
  // (permission, refus de soi-meme, code personnel, journalisation).
  assert.match(
    reinitialisationTotp,
    /requirePlatformPermission\(request, "platform_admins\.manage"\)/,
  );
  assert.match(reinitialisationTotp, /\/v1\/admin\/platform-admins/);
  assert.match(reinitialisationTotp, /\/two-factor\/reset/);
  assert.match(reinitialisationTotp, /proxyAdmin\(request/);
  assert.match(reinitialisationTotp, /raison/);
  assert.doesNotMatch(
    reinitialisationTotp,
    /@supabase|getAdminClient|createClient|backup_codes|two_factor\b/,
  );
});

test("l'ecran de registre expose la vérification en deux étapes et sa réinitialisation", () => {
  assert.match(registre, /two_factor_enabled: ligne\.twoFactorEnabled/);
  assert.match(ecranRegistre, /Réinitialiser la vérification en deux étapes/);
  assert.match(
    ecranRegistre,
    /fetchAvecReauthentification\("\/api\/admin\/securite\/totp\/reinitialiser", \{[\s\S]*?body: JSON\.stringify\(\{ email: aReinitialiserTotp\.email, raison \}\)/,
  );
  assert.match(ecranRegistre, /administrateur\.email !== registre\?\.moi/);
  assert.match(ecranRegistre, /La raison doit comporter au moins 20 caractères/);
});

test("le code personnel provisoire d'un autre compte n'est jamais propose par le navigateur", () => {
  // Meme patron que la reauthentification (`autoComplete="off"` sur les
  // `CodeSegmente` du code personnel) : `new-password` ferait suggerer ou
  // enregistrer le code par le gestionnaire de mots de passe de
  // l'administrateur, sous l'identite de celui-ci.
  assert.doesNotMatch(ecranRegistre, /autoComplete="new-password"/);
  assert.match(ecranRegistre, /Nouveau code personnel \(8 caractères\)/);
});
