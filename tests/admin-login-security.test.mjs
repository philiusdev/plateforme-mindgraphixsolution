import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("la connexion utilise le lien magique puis le code personnel", async () => {
  const styles = await lire("../app/globals.css");
  assert.match(styles, /main\.auth-shell\s*\{[\s\S]*?width:\s*100vw;[\s\S]*?max-width:\s*none;[\s\S]*?margin-inline:\s*calc\(50% - 50vw\)/);

  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /security_phrase_required: true/);
  assert.match(session, /security_phrase_configured: codePersonnelConfigure/);
  assert.doesNotMatch(session, /step_up|demandeStepUp|step_up_confirmed/);
  assert.match(session, /credential_version/);
  assert.match(session, /verifyOtp\(\{ token_hash: tokenHash, type: "magiclink" \}\)/);
  assert.doesNotMatch(session, /otpRequest|charge\.email|charge\.token\s|type: "email"/);

  const formulaire = await lire("../components/admin-login-form.tsx");
  assert.match(formulaire, /auth-login-step--email-link/);
  assert.match(formulaire, /Un lien sécurisé a été envoyé/);
  assert.doesNotMatch(formulaire, /AdminLoginSecurityForm|CodeSegmente|Vérifier le code|token:/);

  const interfaceCode = await lire("../components/admin-login-security-form.tsx");
  const codeSegmente = await lire("../components/admin/code-segmente.tsx");
  assert.match(interfaceCode, /<CodeSegmente[\s\S]*?label="Saisissez votre code personnel dans les huit cases du terminal"/);
  assert.match(codeSegmente, /<span className=\{styles\.cases\}>\{cases\}<\/span>/);
  assert.match(codeSegmente, /className=\{styles\.saisie\}/);
  assert.match(interfaceCode, /Cliquez dans les cases ci-dessus et tapez votre code/);
  assert.match(interfaceCode, /Lien de connexion confirmé\. Entrez votre code personnel pour continuer/);
  assert.doesNotMatch(interfaceCode, /code maître/);
  assert.match(interfaceCode, /Votre code personnel est obligatoire après le lien de connexion à chaque connexion/);

  const lien = await lire("../supabase/templates/magic_link.html");
  const confirmation = await lire("../supabase/templates/confirmation.html");
  assert.match(lien, /\{\{ \.ConfirmationURL \}\}/);
  assert.doesNotMatch(lien, /\{\{ \.Token \}\}|saisissez le code/i);
  assert.doesNotMatch(confirmation, /\{\{ \.Token \}\}|saisissez le code/i);

  const callback = await lire("../app/connexion/termine/page.tsx");
  assert.match(callback, /security_phrase_required === true/);
  assert.match(callback, /security_phrase_configured\?: boolean/);
  assert.match(callback, /setupRequired=\{codePersonnelAConfigurer\}/);
  assert.match(callback, /<AdminLoginSecurityForm/);

  const secondFacteur = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(secondFacteur, /CODE_PHRASE_SECURITE_A_CONFIGURER/);
  assert.match(secondFacteur, /const \{ data: session, error: erreurSession \} = await supabase\.auth\.getUser\(\)/);
  assert.doesNotMatch(secondFacteur, /corps\.data\.purpose/);
  assert.match(secondFacteur, /\.eq\("admin_email", email\)/);
  assert.match(secondFacteur, /if \(!codePersonnelConfigure\)/);
  assert.match(secondFacteur, /confirmation !== phrase/);
  assert.match(secondFacteur, /hacherPhraseSecurite\(phrase\)/);
  assert.doesNotMatch(secondFacteur, /const maitre =/);
  assert.match(secondFacteur, /CODE_PHRASE_SECURITE_REQUISE/);
  assert.match(secondFacteur, /consommerLimiteConnexion\("verification", request, email\)/);
  assert.match(secondFacteur, /noter_echec_code_securite_admin/);
  assert.match(secondFacteur, /select\("failed_attempts,locked_at"\)/);
  assert.match(secondFacteur, /etatApresEchec\.failed_attempts >= 3/);
  assert.match(secondFacteur, /reinitialiserLimiteConnexion\("verification", email\)/);
  assert.match(secondFacteur, /reponseSucces\(email\)/);
});

test("la console garde un accent or et des jetons neutres accessibles", async () => {
  const styles = await lire("../components/admin/reauthentification.module.css");
  assert.doesNotMatch(styles, /#ff9a42/i);
  assert.doesNotMatch(styles, /#64f59d|#a7ffca|#64f59d/i);

  const global = await lire("../app/globals.css");
  assert.match(global, /--primary:\s*#c9a24b/i);
  assert.match(global, /--primary-vif:\s*#e0b95c/i);
  assert.match(global, /--primary-texte:\s*#e6c87a/i);
  assert.match(global, /--primary:\s*#8a6d33/i);
  assert.match(global, /--warning:\s*#e0b95c/i);
  assert.match(global, /--fond:\s*#0e1420/i);
  assert.match(global, /--halo-page:\s*rgba\(201,\s*162,\s*75,\s*0\.1\)/i);
  assert.match(global, /\[data-theme="light"\][\s\S]*?--halo-page:\s*rgba\(138,\s*109,\s*51,\s*0\.08\)/i);

  const cockpit = await lire("../app/cockpit-design.css");
  assert.match(cockpit, /--hud-cyan:\s*#c9a24b/i);
  assert.match(cockpit, /--hud-cyan:\s*#8a6d33/i);
  assert.match(cockpit, /--hud-violet:\s*#e0b95c/i);
  assert.doesNotMatch(cockpit, /#c4b5fd|#6d28d9/i);

  const vitrine = await lire("../components/admin-vitrine.module.css");
  assert.doesNotMatch(vitrine, /#8ab4f8/i);

  const stylesBleus = await lire("../components/admin/sante-plateforme.module.css");
  assert.doesNotMatch(stylesBleus, /56,\s*189,\s*248/i);

  const vues = await lire("../components/admin/vues.module.css");
  assert.doesNotMatch(vues, /56,\s*189,\s*248/i);

  const editeur = await lire("../components/admin/editeur-code.module.css");
  assert.doesNotMatch(editeur, /--(?:primary|surface|ink):\s*#/i);
  assert.match(editeur, /background:\s*var\(--surface\)/);
  assert.match(cockpit, /--hud-cyan:\s*#c9a24b/i);
  assert.match(cockpit, /security-matrix-fall/);

  const cases = await lire("../components/admin/code-segmente.module.css");
  assert.match(cases, /--terminal-orange:\s*#ff7900/);
  assert.match(cases, /@keyframes curseur-terminal/);
  assert.match(cases, /grid-template-columns:\s*repeat\(8,/);
  assert.doesNotMatch(cases, /#(?:00[89a-f][0-9a-f]{3}|[0-9a-f]{2}00ff|(?:00f|0af|39f))/i);

  const matrice = await lire("../components/admin/security-matrix.tsx");
  assert.match(matrice, /aria-hidden="true"/);
  assert.match(matrice, /<svg className="security-circuit-lines"/);
  assert.match(matrice, /security-circuit-pulse/);
  assert.match(matrice, /createPortal/);
  assert.match(matrice, /document\.querySelector<HTMLElement>\("main\.auth-shell"\)/);
  assert.match(cockpit, /grid-template-columns:\s*repeat\(10,/);
  assert.match(cockpit, /@keyframes security-circuit-travel/);
  assert.match(cockpit, /@keyframes security-matrix-glow/);
  assert.match(cockpit, /prefers-reduced-motion:\s*reduce[\s\S]*?security-matrix span/);
  assert.match(cockpit, /prefers-reduced-motion:\s*reduce[\s\S]*?security-circuit-pulse/);
  assert.match(cockpit, /main\.auth-shell\.auth-shell--security::before[\s\S]*?background:\s*radial-gradient/);
});

test("l’écran de connexion conserve le formulaire sans animation en arrière-plan", async () => {
  const connexion = await lire("../app/connexion/page.tsx");
  const formulaire = await lire("../components/admin-login-form.tsx");
  const secondFacteur = await lire("../components/admin-login-security-form.tsx");
  const styles = await lire("../app/cockpit-design.css");
  assert.match(connexion, /className="auth-shell auth-shell--security"/);
  assert.doesNotMatch(connexion, /SecurityMatrix/);
  assert.match(connexion, /<AdminLoginForm\s*\/>/);
  assert.doesNotMatch(formulaire, /modeConnexion/);
  assert.doesNotMatch(formulaire, /afficherMatrice/);
  assert.doesNotMatch(secondFacteur, /SecurityMatrix|afficherMatrice/);
  assert.match(styles, /main\.auth-shell\.auth-shell--security::after,[\s\S]*?display:\s*none;/);
  assert.match(secondFacteur, /MGS · CODE CONFIDENTIEL/);
  assert.match(secondFacteur, /ÉTAPE 2 · CODE PERSONNEL/);
  assert.match(secondFacteur, /variante=\{modeConnexion \? "matrix" : "standard"\}/);
  assert.match(secondFacteur, /"Code requis à chaque connexion · 3 erreurs verrouillent l’accès\."/);
  assert.match(secondFacteur, /const statutTerminal = modeConnexion\s+\?\s+phrase\.length === 8 \? "CODE PRÊT" : "EN ATTENTE"/);
  assert.match(secondFacteur, /!\s*modeConnexion && \(\s*<p className=\{styles\.instruction\}/);
  assert.match(secondFacteur, /modeConnexion && \(\s*<p className=\{styles\.terminalAide\}/);
  const callback = await lire("../app/connexion/termine/page.tsx");
  assert.match(callback, /<AdminLoginSecurityForm[\s\S]*?modeConnexion/);
});

test("les étapes de connexion distinguent le lien magique du terminal confidentiel", async () => {
  const formulaire = await lire("../components/admin-login-form.tsx");
  const codePersonnel = await lire("../components/admin-login-security-form.tsx");
  const cockpit = await lire("../app/cockpit-design.css");

  assert.match(formulaire, /auth-login-step--email/);
  assert.match(formulaire, /auth-login-step--email-link/);
  assert.match(formulaire, /auth-login-code-kicker">ÉTAPE 1 · E-MAIL/);
  assert.doesNotMatch(formulaire, /auth-login-code-count|auth-login-code-field|one-time-code/);
  assert.doesNotMatch(formulaire, /variante="matrix"/);
  assert.match(formulaire, /auth-login-restart/);
  assert.match(codePersonnel, /auth-login-step--security/);
  assert.match(codePersonnel, /auth-login-terminal/);
  assert.match(codePersonnel, /ÉTAPE 2 · CODE PERSONNEL/);
  assert.match(codePersonnel, /variante=\{modeConnexion \? "matrix" : "standard"\}/);
  assert.match(codePersonnel, /variante=\{modeConnexion \? "matrix" : "standard"\}\s+legende="Confirmez votre code personnel"/);

  assert.match(cockpit, /main\.auth-shell\.auth-shell--security \.auth-card::before,[\s\S]*?display: none;/);
  assert.match(cockpit, /main\.auth-shell\.auth-shell--security \.auth-card,[\s\S]*?background: transparent;[\s\S]*?box-shadow: none;/);
  assert.match(cockpit, /\.auth-login-step--email-link\s*\{/);
  assert.doesNotMatch(cockpit, /auth-login-code-field|auth-login-code-count|auth-login-step--email-code/);
  assert.match(cockpit, /auth-login-step--security \.auth-login-terminal/);
});

test("les comptes administrateurs ordinaires sont verrouillés après trois codes faux", async () => {
  const migration = await lire(
    "../supabase/migrations/202611020005_verification_finale_et_verrouillage_admin.sql",
  );
  assert.match(migration, /v_echecs >= 3/);
  assert.match(migration, /event_type[\s\S]*?account_locked/);
  assert.match(migration, /locked_at = v_verrouille_le/);
  assert.match(migration, /admin_security_events/);
  assert.match(migration, /deverrouiller_compte_admin/);
  assert.match(migration, /v_email = v_acteur/);

  const verificationLogin = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(verificationLogin, /if \([\s\S]*?etatApresEchec\.failed_attempts >= 3[\s\S]*?423[\s\S]*?COMPTE_ADMIN_VERROUILLE/);
  assert.match(verificationLogin, /action: "compte_administrateur_verrouille"/);

  const confirmationSensible = await lire("../lib/admin-step-up-http.ts");
  assert.match(confirmationSensible, /etatApresEchec\.failed_attempts >= 3/);

  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.match(garde, /select\("locked_at,locked_until"\)/);
  assert.match(garde, /status: 423/);

  const reauth = await lire("../lib/admin-step-up-http.ts");
  assert.match(reauth, /p_ip_hash: empreinteIpRequete\(request\)/);
  assert.match(reauth, /p_user_agent: request\.headers\.get\("user-agent"\)/);
});

test("le propriétaire évite le verrouillage permanent mais reste protégé par une limite temporaire", async () => {
  const migration = await lire(
    "../supabase/migrations/202611030001_exemption_verrouillage_proprietaire.sql",
  );
  assert.match(migration, /v_echecs >= 3 and v_email <> 'philippefaizsanon@gmail\.com'/);
  assert.match(migration, /locked_at = null/);
  assert.match(migration, /Le propriétaire fondateur est exempté du verrouillage permanent/);

  const verificationLogin = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(verificationLogin, /consommerLimiteConnexion\("verification", request, email\)/);
  assert.match(verificationLogin, /if \(reinitialise !== true && email !== ADMIN_PROPRIETAIRE_EMAIL\)/);
  assert.match(verificationLogin, /email !== ADMIN_PROPRIETAIRE_EMAIL/);

  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /adresseConnectee !== ADMIN_PROPRIETAIRE_EMAIL/);

  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.match(garde, /emailConnecte !== ADMIN_PROPRIETAIRE_EMAIL/);

  const reauth = await lire("../lib/admin-step-up-http.ts");
  assert.match(reauth, /consommerLimiteConnexion\("verification", request, adresse\)/);
  assert.match(reauth, /limite === "indisponible"[\s\S]*reponseLimiteConnexionIndisponible/);
  assert.match(reauth, /await reinitialiserLimiteConnexion\("verification", adresse\)/);
  assert.match(reauth, /const proprietaire = adresse === ADMIN_PROPRIETAIRE_EMAIL/);
  assert.match(reauth, /!proprietaire[\s\S]*etatApresEchec\.failed_attempts >= 3/);
});

test("un autre administrateur autorisé peut remplacer le code et débloquer le compte", async () => {
  const routeDeblocage = await lire("../app/api/admin/security-phrase/unlock/route.ts");
  assert.match(routeDeblocage, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(routeDeblocage, /exigerReauthentification\(request, autorisation\.email\)/);
  assert.match(routeDeblocage, /deverrouiller_compte_admin/);
  assert.match(routeDeblocage, /action: "compte_administrateur_deverrouille"/);
  const routeReset = await lire("../app/api/admin/security-phrase/reset/route.ts");
  assert.match(routeReset, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(routeReset, /exigerCodePersonnel\(request, autorisation\.email\)/);
  assert.match(routeReset, /deverrouiller_compte_admin/);
  assert.match(routeReset, /phrase_securite_reinitialisee_par_administrateur/);

  const journal = await lire("../components/admin-journal.tsx");
  assert.match(journal, /compte_administrateur_verrouille: "Compte administrateur verrouillé"/);
  assert.match(journal, /compte_administrateur_deverrouille: "Compte administrateur déverrouillé"/);
});

test("les autres administrateurs reçoivent une alerte et peuvent restaurer le compte", async () => {
  const notifications = await lire("../app/api/admin/notifications/route.ts");
  assert.match(notifications, /admin_security_events/);
  assert.match(notifications, /category: "security"/);
  assert.match(notifications, /tab: "registre"/);
  assert.match(notifications, /empreinteIp/);

  const interfaceNotifications = await lire("../components/admin/centre-notifications.tsx");
  assert.match(interfaceNotifications, /"security"/);
  const registre = await lire("../components/admin-registre.tsx");
  assert.match(registre, /\/api\/admin\/security-phrase\/reset/);
  assert.match(registre, /Réinitialiser et débloquer/);
  assert.match(registre, /failed_attempts/);
});

test("les connexions ne sont journalisées qu’après le second facteur validé", async () => {
  const route = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.equal((route.match(/await journaliserConnexion\(admin, email, request\)/g) ?? []).length, 2);
  assert.match(route, /async function journaliserConnexion[\s\S]*?action: "administrateur_connecte"[\s\S]*?ip_hash: empreinteIpRequete\(request\)/);
  assert.match(route, /await reinitialiserLimiteConnexion\("verification", email\);[\s\S]*?const reponse = reponseSucces\(email\);[\s\S]*?if \(reponse\.ok\) await journaliserConnexion\(admin, email, request\);/);
  assert.match(route, /if \(!codePersonnelConfigure\)[\s\S]*?return reponse;[\s\S]*?reinitialise !== true[\s\S]*?return reponse;/);
});

test("la déconnexion confirmée est journalisée pour le compte administrateur", async () => {
  const route = await lire("../app/api/admin/deconnexion/route.ts");
  const signOut = route.indexOf("await supabase.auth.signOut()");
  const audit = route.indexOf('action: "administrateur_deconnecte"');

  assert.match(route, /roleAdministrationPlateforme\(supabase, acteur\)/);
  assert.ok(signOut > 0, "la session doit être invalidée par Supabase");
  assert.ok(audit > signOut, "la déconnexion doit être journalisée après confirmation");
  assert.match(route, /ip_hash: empreinteIpRequete\(request\)/);

  const journal = await lire("../components/admin-journal.tsx");
  assert.match(journal, /administrateur_connecte: "Connexion d’un administrateur"/);
  assert.match(journal, /administrateur_deconnecte: "Déconnexion d’un administrateur"/);
});
