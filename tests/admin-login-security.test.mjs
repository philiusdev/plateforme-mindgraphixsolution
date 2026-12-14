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
  assert.match(formulaire, /Si cette adresse est autorisée, un lien vient d’être envoyé/);
  assert.doesNotMatch(formulaire, /Un lien sécurisé a été envoyé à/);
  assert.match(formulaire, /FOURNISSEUR_EMAIL_ABSENT/);
  assert.match(formulaire, /Service momentanément indisponible/);
  assert.doesNotMatch(formulaire, /Réessayer avec une autre adresse/);
  assert.doesNotMatch(formulaire, /AdminLoginSecurityForm|CodeSegmente|Vérifier le code|token:/);
  // L'erreur d'arrivee (?erreur=) vit dans un seul etat, efface a la frappe
  // et a la soumission, sans doubler l'erreur locale de la tentative.
  assert.match(formulaire, /const \[erreurArrivee, setErreurArrivee\] = useState/);
  assert.match(formulaire, /window\.history\.replaceState\(null, "", url\.toString\(\)\)/);
  assert.match(formulaire, /setErreur\(null\);\s+effacerErreurArrivee\(\);/);
  assert.match(formulaire, /if \(erreurArrivee\) effacerErreurArrivee\(\)/);

  const connexion = await lire("../app/api/admin/connexion/route.ts");
  assert.match(connexion, /error\.code/);
  assert.match(connexion, /code \? \{ code \}/);

  // Le second facteur est celui de Better Auth : TOTP et codes de secours.
  const secondFacteur = await lire("../components/admin-login-totp.tsx");
  assert.match(secondFacteur, /\/api\/auth\/two-factor\/verify-totp/);
  assert.match(secondFacteur, /\/api\/auth\/two-factor\/verify-backup-code/);
  assert.match(secondFacteur, /\/api\/auth\/two-factor\/enable/);
  assert.match(secondFacteur, /<CodeSegmente/);
  assert.doesNotMatch(secondFacteur, /security-phrase|security_phrase/);
  // Verify accepte mais session refusee : le code deja valide est efface.
  assert.match(secondFacteur, /if \(await confirmerSession\(\)\) \{[\s\S]*?\} else \{[\s\S]*?setCode\(""\)/);
  assert.match(secondFacteur, /setCodeRecuperation\(""\)/);

  const callback = await lire("../app/connexion/termine/page.tsx");
  assert.match(callback, /query\.get\("token"\)/);
  assert.match(callback, /<AdminLoginTotp/);
  assert.match(callback, /requires_totp/);
  assert.match(callback, /requires_enrollment/);
  assert.doesNotMatch(callback, /AdminLoginSecurityForm|security_phrase/);
});

test("les cibles tactiles du perimetre auth font 44px", async () => {
  const cockpit = await lire("../app/cockpit-design.css");
  assert.match(cockpit, /\.auth-login-step \.text-button\s*\{\s*min-height:\s*var\(--cible-tactile\);/);
  assert.match(cockpit, /main\.auth-shell \.button-secondary\s*\{\s*min-height:\s*var\(--cible-tactile\);/);
  const reauth = await lire("../components/admin/reauthentification.module.css");
  assert.match(reauth, /\.ecranSecurite button\.boutonTerminal\s*\{\s*min-height:\s*var\(--cible-tactile\);/);
});

test("la console adopte les jetons de la vitrine, clair par defaut et sombre sous data-theme", async () => {
  const styles = await lire("../components/admin/reauthentification.module.css");
  assert.doesNotMatch(styles, /#ff9a42/i);
  assert.doesNotMatch(styles, /#64f59d|#a7ffca|#64f59d/i);

  const global = await lire("../app/globals.css");
  // Jetons de la vitrine : clair par defaut dans :root, sombre sous
  // html[data-theme="sombre"] (et l'ancienne valeur "dark" du bouton de
  // theme existant). Les noms historiques sont des alias de ces jetons.
  assert.match(global, /:root \{[\s\S]*?--console-fond:\s*#f5efe5/i);
  assert.match(global, /--console-surface:\s*#ece4d6/i);
  assert.match(global, /--console-surface-2:\s*#e2d8c6/i);
  assert.match(global, /--console-encre:\s*#14161c/i);
  assert.match(global, /--console-doux:\s*#55534c/i);
  assert.match(global, /--console-accent:\s*#ff6b00/i);
  assert.match(global, /--console-accent-texte:\s*#a63600/i);
  assert.match(global, /--console-bord:\s*rgb\(20 22 28\/\.14\)/i);
  assert.match(global, /--console-succes:\s*#177245/i);
  assert.match(global, /--console-danger:\s*#b3261e/i);
  assert.match(global, /html\[data-theme="sombre"\],\s*html\[data-theme="dark"\] \{[\s\S]*?--console-fond:\s*#14161c/i);
  assert.match(global, /--console-surface:\s*#1b1e26/i);
  assert.match(global, /--console-surface-2:\s*#232733/i);
  assert.match(global, /--console-encre:\s*#ece4d6/i);
  assert.match(global, /--console-doux:\s*#a9a498/i);
  assert.match(global, /--console-accent-texte:\s*#ff8c42/i);
  assert.match(global, /--console-bord:\s*rgb\(236 228 214\/\.14\)/i);
  assert.match(global, /--primary:\s*var\(--console-encre\)/i);
  assert.match(global, /--primary-vif:\s*var\(--console-accent\)/i);
  assert.match(global, /--primary-texte:\s*var\(--console-accent-texte\)/i);
  assert.match(global, /--fond:\s*var\(--console-fond\)/i);
  assert.match(global, /--halo-page:\s*transparent/i);
  assert.match(global, /--line:\s*var\(--console-bord\)/i);

  const cockpit = await lire("../app/cockpit-design.css");
  assert.match(cockpit, /--hud-cyan:\s*var\(--primary\)/i);
  assert.match(cockpit, /--hud-violet:\s*var\(--warning\)/i);
  assert.doesNotMatch(cockpit, /#c4b5fd|#6d28d9/i);
  // La direction sobre retire balayages, grilles et matrice animee : le
  // cockpit ne porte plus aucune de ces animations decoratives.
  assert.doesNotMatch(cockpit, /@keyframes hud-|security-matrix-fall|security-matrix-glow|security-circuit-travel/);
  assert.match(cockpit, /\.security-matrix,\s*\.security-circuit-lines\s*\{\s*display:\s*none;/s);

  const vitrine = await lire("../components/admin-vitrine.module.css");
  assert.doesNotMatch(vitrine, /#8ab4f8/i);

  const stylesBleus = await lire("../components/admin/sante-plateforme.module.css");
  assert.doesNotMatch(stylesBleus, /56,\s*189,\s*248/i);

  const vues = await lire("../components/admin/vues.module.css");
  assert.doesNotMatch(vues, /56,\s*189,\s*248/i);

  const editeur = await lire("../components/admin/editeur-code.module.css");
  assert.doesNotMatch(editeur, /--(?:primary|surface|ink):\s*#/i);
  assert.match(editeur, /background:\s*var\(--surface\)/);
  assert.match(cockpit, /--hud-cyan:\s*var\(--primary\)/i);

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
  // La matrice historique n'est plus stylee ni animee : ses classes sont
  // neutralisees, et l'ecran de securite ne recoit aucun degrade decoratif.
  assert.doesNotMatch(cockpit, /grid-template-columns:\s*repeat\(10,/);
  assert.doesNotMatch(cockpit, /@keyframes security-circuit-travel/);
  assert.doesNotMatch(cockpit, /@keyframes security-matrix-glow/);
  assert.doesNotMatch(cockpit, /radial-gradient/);
  assert.match(cockpit, /main\.auth-shell,\s*main\.chargement-route,\s*\.auth-transition\s*\{[\s\S]*?background-color:\s*var\(--fond\)/);
});

test("l’écran de connexion conserve le formulaire sans animation en arrière-plan", async () => {
  const connexion = await lire("../app/connexion/page.tsx");
  const formulaire = await lire("../components/admin-login-form.tsx");
  const styles = await lire("../app/cockpit-design.css");
  assert.match(connexion, /className="auth-shell auth-shell--security"/);
  assert.doesNotMatch(connexion, /SecurityMatrix/);
  assert.match(connexion, /<AdminLoginForm\s*\/>/);
  assert.doesNotMatch(formulaire, /modeConnexion/);
  assert.doesNotMatch(formulaire, /afficherMatrice/);
  assert.match(styles, /main\.auth-shell\.auth-shell--security::after,[\s\S]*?display:\s*none;/);
  const callback = await lire("../app/connexion/termine/page.tsx");
  assert.match(callback, /<AdminLoginTotp/);
  assert.doesNotMatch(callback, /<AdminLoginSecurityForm/);
});

test("les étapes de connexion distinguent le lien magique du second facteur", async () => {
  const formulaire = await lire("../components/admin-login-form.tsx");
  const secondFacteur = await lire("../components/admin-login-totp.tsx");
  const cockpit = await lire("../app/cockpit-design.css");

  assert.match(formulaire, /auth-login-step--email/);
  assert.match(formulaire, /auth-login-step--email-link/);
  assert.match(formulaire, /auth-login-code-kicker">ÉTAPE 1 · E-MAIL/);
  assert.doesNotMatch(formulaire, /auth-login-code-count|auth-login-code-field|one-time-code/);
  assert.doesNotMatch(formulaire, /variante="matrix"/);
  assert.match(formulaire, /auth-login-restart/);
  assert.match(secondFacteur, /auth-login-step--security/);
  assert.match(secondFacteur, /Code à 6 chiffres/);
  assert.match(secondFacteur, /code de secours/i);
  // Redesign OTP du 12/12 : le second facteur de connexion passe en variante
  // standard sobre ; la variante matrix reste reservee au dialogue step-up,
  // dont le rendu est verrouille par `admin-step-up`.
  assert.doesNotMatch(secondFacteur, /variante="matrix"/);
  assert.match(secondFacteur, /Code à 6 chiffres de votre application d’authentification/);

  assert.match(cockpit, /main\.auth-shell\.auth-shell--security \.auth-card::before,[\s\S]*?display: none;/);
  // La carte transparente laissait le formulaire flotter hors de toute boite
  // (constat du 12/12) : elle reprend les jetons de carte du theme, comme les
  // autres ecrans de connexion, mais plate (aucune ombre au repos depuis le
  // redesign shell/connexion). Le ::before reste masque ci-dessus.
  assert.match(cockpit, /main\.auth-shell\.auth-shell--security \.auth-card,\s*main\.auth-shell:has\(\.auth-login-step\) \.auth-card\s*\{[\s\S]*?border:\s*1px solid var\(--carte-border\);[\s\S]*?border-radius:\s*var\(--carte-rayon\);[\s\S]*?background:\s*var\(--carte\);[\s\S]*?box-shadow:\s*none;/);
  assert.match(cockpit, /\.auth-login-step--email-link\s*\{/);
  assert.doesNotMatch(cockpit, /auth-login-code-field|auth-login-code-count|auth-login-step--email-code/);
});

test("le verrouillage du code personnel est delegue a mgs-vps", async () => {
  // La console ne tient plus le compteur : elle envoie le code et la session
  // a mgs-vps, qui applique les trois echecs et le verrou.
  const confirmationSensible = await lire("../lib/admin-step-up-http.ts");
  assert.match(confirmationSensible, /\/v1\/admin\/security-phrase\/verifier/);
  assert.match(confirmationSensible, /entetesRelayes\(request\.headers\)/);
  assert.doesNotMatch(confirmationSensible, /failed_attempts|locked_at|locked_until|463|423/);

  // La garde ne relit plus la table des tentatives (compteur delegue
  // ci-dessus) : l'ancien controle de verrouillage refuse explicitement
  // 503, jamais un acces accorde sur un etat inconnu.
  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.doesNotMatch(garde, /select\("locked_at,locked_until"\)|admin_security_attempts/);
  assert.match(garde, /VERROUILLAGE_ADMIN_NON_PORTE/);
  assert.match(garde, /status: 503/);

  const reauth = await lire("../lib/admin-step-up-http.ts");
  assert.doesNotMatch(reauth, /p_ip_hash|p_user_agent|empreinteIpRequete/);

  // Compte verrouille (423) : la redirection part immediatement, sans
  // continuer le rejeu de la requete sensible.
  const stepUp = await lire("../components/admin/step-up.ts");
  assert.match(stepUp, /window\.location\.replace\("\/connexion\?erreur=compte-verrouille"\);\s+return reponse;/);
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
});

test("un autre administrateur autorisé peut remplacer le code et débloquer le compte", async () => {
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
