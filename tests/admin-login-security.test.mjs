import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("le code e-mail ouvre une vérification finale avant toute session active", async () => {
  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /security_phrase_required: codeConfigure/);
  assert.match(session, /if \(codeConfigure\)[\s\S]*?NOM_COOKIE_ACTIVITE, "",/);
  assert.match(session, /credential_version/);

  const formulaire = await lire("../components/admin-login-form.tsx");
  assert.match(formulaire, /security_phrase_required\?: boolean/);
  assert.match(formulaire, /<AdminLoginSecurityForm/);

  const interfaceCode = await lire("../components/admin-login-security-form.tsx");
  assert.match(interfaceCode, /className=\{styles\.ecranCases\}[\s\S]*?className=\{styles\.saisieTerminal\}/);
  assert.doesNotMatch(interfaceCode, /<label className=\{styles\.champ\}>/);
  assert.match(interfaceCode, /aria-label="Code de sécurité, 8 caractères"/);

  const callback = await lire("../app/connexion/termine/page.tsx");
  assert.match(callback, /security_phrase_required === true/);
  assert.match(callback, /<AdminLoginSecurityForm/);

  const secondFacteur = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(secondFacteur, /CODE_PHRASE_SECURITE_REQUISE/);
  assert.match(secondFacteur, /if \(!personnel && !maitre\) return reponseSucces\(email\)/);
  assert.match(secondFacteur, /consommerLimiteConnexion\("verification", request, email\)/);
  assert.match(secondFacteur, /reinitialiserLimiteConnexion\("verification", email\)/);
  assert.match(secondFacteur, /reponseSucces\(email\)/);
});

test("le terminal de code utilise une accentuation orange", async () => {
  const styles = await lire("../components/admin/reauthentification.module.css");
  assert.match(styles, /#ff9a42/i);
  assert.doesNotMatch(styles, /#64f59d|#a7ffca|#64f59d/i);
});

test("trois codes faux verrouillent les API jusqu’au déblocage par un autre administrateur", async () => {
  const migration = await lire(
    "../supabase/migrations/202611020005_verification_finale_et_verrouillage_admin.sql",
  );
  assert.match(migration, /v_echecs >= 3/);
  assert.match(migration, /locked_at = v_verrouille_le/);
  assert.match(migration, /admin_security_events/);
  assert.match(migration, /deverrouiller_compte_admin/);
  assert.match(migration, /v_email = v_acteur/);

  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.match(garde, /select\("locked_at,locked_until"\)/);
  assert.match(garde, /status: 423/);

  const reauth = await lire("../lib/admin-step-up-http.ts");
  assert.match(reauth, /p_ip_hash: empreinteIpRequete\(request\)/);
  assert.match(reauth, /p_user_agent: request\.headers\.get\("user-agent"\)/);

  const routeDeblocage = await lire("../app/api/admin/security-phrase/unlock/route.ts");
  assert.match(routeDeblocage, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(routeDeblocage, /exigerReauthentification\(request, autorisation\.email\)/);
  assert.match(routeDeblocage, /deverrouiller_compte_admin/);
});

test("les autres administrateurs reçoivent une alerte et peuvent débloquer le compte", async () => {
  const notifications = await lire("../app/api/admin/notifications/route.ts");
  assert.match(notifications, /admin_security_events/);
  assert.match(notifications, /category: "security"/);
  assert.match(notifications, /tab: "registre"/);
  assert.match(notifications, /empreinteIp/);

  const interfaceNotifications = await lire("../components/admin/centre-notifications.tsx");
  assert.match(interfaceNotifications, /"security"/);
  const registre = await lire("../components/admin-registre.tsx");
  assert.match(registre, /\/api\/admin\/security-phrase\/unlock/);
  assert.match(registre, /Débloquer/);
  assert.match(registre, /failed_attempts/);
});
