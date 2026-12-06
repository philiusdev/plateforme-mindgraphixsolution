import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("la connexion utilise le lien magique puis le second facteur", async () => {
  const styles = await lire("../app/globals.css");
  assert.match(styles, /main\.auth-shell\s*\{[\s\S]*?width:\s*100vw;[\s\S]*?max-width:\s*none;[\s\S]*?margin-inline:\s*calc\(50% - 50vw\)/);

  // La console echange le jeton du lien magique cote serveur, puis presente la
  // session a l'API. Aucun secret Supabase n'entre plus dans ce parcours.
  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /\/api\/auth\/magic-link\/verify/);
  assert.match(session, /\/v1\/admin\/session/);
  assert.match(session, /recopierCookies/);
  assert.match(session, /requires_totp/);
  assert.match(session, /requires_enrollment/);
  assert.doesNotMatch(session, /security_phrase_required|security_phrase_configured/);
  assert.doesNotMatch(session, /verifyOtp\(/);
  assert.doesNotMatch(session, /supabase/i);

  const formulaire = await lire("../components/admin-login-form.tsx");
  assert.match(formulaire, /auth-login-step--email-link/);
  assert.match(formulaire, /Un lien sécurisé a été envoyé/);
  assert.doesNotMatch(formulaire, /AdminLoginSecurityForm|CodeSegmente|Vérifier le code|token:/);

  // Le second facteur est celui de Better Auth : TOTP et codes de secours.
  const secondFacteur = await lire("../components/admin-login-totp.tsx");
  assert.match(secondFacteur, /\/api\/auth\/two-factor\/verify-totp/);
  assert.match(secondFacteur, /\/api\/auth\/two-factor\/verify-backup-code/);
  assert.match(secondFacteur, /\/api\/auth\/two-factor\/enable/);
  assert.match(secondFacteur, /<CodeSegmente/);
  assert.doesNotMatch(secondFacteur, /security-phrase|security_phrase/);

  const callback = await lire("../app/connexion/termine/page.tsx");
  assert.match(callback, /query\.get\("token"\)/);
  assert.match(callback, /<AdminLoginTotp/);
  assert.match(callback, /requires_totp/);
  assert.match(callback, /requires_enrollment/);
  assert.doesNotMatch(callback, /AdminLoginSecurityForm|security_phrase/);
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
  assert.match(cockpit, /--hud-cyan:\s*#6f5a26/i);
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
  assert.match(callback, /<AdminLoginTotp/);
  assert.doesNotMatch(callback, /<AdminLoginSecurityForm/);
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

  // La console ne tient plus le compteur : elle envoie le code et la session
  // a mgs-vps, qui applique les trois echecs et le verrou.
  const confirmationSensible = await lire("../lib/admin-step-up-http.ts");
  assert.match(confirmationSensible, /\/v1\/admin\/security-phrase\/verifier/);
  assert.match(confirmationSensible, /entetesRelayes\(request\.headers\)/);
  assert.doesNotMatch(confirmationSensible, /failed_attempts|locked_at|locked_until|463|423/);

  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.match(garde, /select\("locked_at,locked_until"\)/);
  assert.match(garde, /status: 423/);

  const reauth = await lire("../lib/admin-step-up-http.ts");
  assert.doesNotMatch(reauth, /p_ip_hash|p_user_agent|empreinteIpRequete/);
});

test("le verrouillage du second facteur est delegue a l'API", async () => {
  // Better Auth limite les tentatives (5 echecs, 15 minutes) et ne verrouille
  // jamais definitivement. La console ne reimplemente ni compteur ni exemption :
  // elle affiche l'erreur renvoyee par l'API.
  const session = await lire("../app/api/admin/session/route.ts");
  assert.doesNotMatch(session, /ADMIN_PROPRIETAIRE_EMAIL/);
  assert.doesNotMatch(session, /failed_attempts|locked_at|locked_until/);

  const totp = await lire("../components/admin-login-totp.tsx");
  assert.match(totp, /messageErreur\(corps/);
  assert.doesNotMatch(totp, /failed_attempts|locked_at|locked_until/);

  // La route historique reste en place jusqu'a son retrait, avec son exemption.
  const migration = await lire(
    "../supabase/migrations/202611030001_exemption_verrouillage_proprietaire.sql",
  );
  assert.match(migration, /v_echecs >= 3 and v_email <> 'philippefaizsanon@gmail\.com'/);
  const verificationLogin = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(verificationLogin, /email !== ADMIN_PROPRIETAIRE_EMAIL/);
});

test("un autre administrateur autorisé peut remplacer le code et débloquer le compte", async () => {
  const routeDeblocage = await lire("../app/api/admin/security-phrase/unlock/route.ts");
  assert.match(routeDeblocage, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(routeDeblocage, /exigerReauthentification\(request, autorisation\.email\)/);
  assert.match(routeDeblocage, /deverrouiller_compte_admin/);
  assert.match(routeDeblocage, /action: "compte_administrateur_deverrouille"/);
  const routeReset = await lire("../app/api/admin/security-phrase/reset/route.ts");
  assert.match(routeReset, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(routeReset, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/security-phrase\/reset" \}\)/);
  assert.doesNotMatch(routeReset, /deverrouiller_compte_admin|phrase_securite_reinitialisee|getAdminClient/);

  const journal = await lire("../components/admin-journal.tsx");
  assert.match(journal, /compte_administrateur_verrouille: "Compte administrateur verrouillé"/);
  assert.match(journal, /compte_administrateur_deverrouille: "Compte administrateur déverrouillé"/);
});

test("les autres administrateurs reçoivent une alerte et peuvent restaurer le compte", async () => {
  // La source `admin_security_events`, la sévérité et l'onglet `registre` sont
  // dérivés par `mgs-vps` dans sa cloche ; la console relaie la réponse et son
  // écran affiche la famille `security`.
  const notifications = await lire("../app/api/admin/notifications/route.ts");
  assert.match(notifications, /chemin: "\/v1\/admin\/notifications"/);
  assert.doesNotMatch(notifications, /admin_security_events|empreinteIp/);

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

test("la deconnexion revoque la session aupres de l'API", async () => {
  const route = await lire("../app/api/admin/deconnexion/route.ts");
  assert.match(route, /\/v1\/admin\/deconnexion/);
  assert.match(route, /recopierCookies/);
  assert.match(route, /Clear-Site-Data/);
  assert.doesNotMatch(route, /@supabase\/|createClient|getAdminClient/);

  // Les libelles restent lisibles dans le journal de la console ; l'ecriture
  // elle-meme est faite par `mgs-vps`, seul detenteur de `admin_audit_log`.
  const journal = await lire("../components/admin-journal.tsx");
  assert.match(journal, /administrateur_connecte: "Connexion d’un administrateur"/);
  assert.match(journal, /administrateur_deconnecte: "Déconnexion d’un administrateur"/);
});
