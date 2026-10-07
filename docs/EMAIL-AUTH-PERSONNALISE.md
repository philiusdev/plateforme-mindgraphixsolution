# E-mails d'authentification

Faso Mode, Royal Shop, MindGraphix Solution et les sites clients partagent le
projet Supabase Auth `cfzkeffycmwcigznmjgj`. Le transport Gmail SMTP natif
utilise un modèle et un expéditeur communs à ces plateformes. Il est rétabli en
production après que les messages issus du hook personnalisé ont été placés dans
le spam. Les prochains e-mails utilisent le modèle natif, court et sobre. Cette
option retire la personnalisation par plateforme, mais évite de continuer avec
le mode de livraison récemment associé aux signalements. Aucun changement de
transport ne peut garantir la décision du filtre Gmail.

## Gestion des modèles

L'éditeur de modèles a été retiré du centre de contrôle. Les modèles déjà
enregistrés restent dans `public.auth_email_branding` et peuvent toujours être
lus par le hook d'envoi; leur gestion n'est plus disponible dans l'interface
administrateur.

Les modèles sont stockés dans `public.auth_email_branding`, inaccessible aux
rôles `anon` et `authenticated`. Seules les routes serveur MGS avec la clé
`service_role` peuvent les lire ou les modifier. Les valeurs de modèle sont du
texte échappé; le HTML arbitraire n'est jamais accepté.

Chaque action Auth possède un objet, un texte, un libellé de code et, lorsqu'il
y a un lien, un bouton qui nomme précisément l'action : « Me connecter à Faso
Mode », « Confirmer mon adresse e-mail », « Accepter l'invitation à Boutique
Faso » ou « Réinitialiser mon mot de passe ». Les notifications de sécurité
n'affichent pas de bouton d'action hors sujet. Le code et le lien disposent
d'une version texte équivalente.

## SMTP Gmail et alias d'expédition

Le transport Gmail SMTP natif de Supabase Auth est configuré sur le port 587.
Le Send Email Hook et son transport SMTP direct sur le port 465 restent déployés
pour un éventuel diagnostic, mais le hook est désactivé en production. Les
modèles natifs sont communs à Faso Mode, Royal Shop et MGS; le nom d'expéditeur
est « MindGraphix Solution ». Modifier le texte seul ne garantit pas l'arrivée
en boîte de réception.
Recommandations de délivrabilité : [exigences Google pour les expéditeurs](https://support.google.com/mail/answer/81126) et [guide SMTP et délivrabilité Supabase](https://supabase.com/docs/guides/auth/auth-smtp).

Le workflow de déploiement copie le compte et
le mot de passe depuis les secrets GitHub Actions `SUPABASE_SMTP_USER` et
`SUPABASE_SMTP_PASS` vers les secrets de l'Edge Function; il vérifie aussi que
l'hôte, le port et le compte correspondent à la configuration Gmail attendue.
Le hook ne bascule pas automatiquement vers le transport Auth natif en cas
d'échec SMTP.

Le hook se connecte à `smtp.gmail.com:465` avec TLS implicite. Supabase bloque
les ports sortants 25 et 587 des Edge Functions; le port 465 est utilisé pour
rester compatible avec ces restrictions. Le compte Google doit autoriser
l'envoi pour chacune des trois adresses configurées : un alias Gmail ou une
adresse « Envoyer des e-mails en tant que » vérifiée. Sans cette validation,
Gmail peut réécrire l'expéditeur, rejeter le message ou afficher un expéditeur
non souhaité.

Le workflow configure ces deux secrets SMTP depuis les secrets GitHub déjà
utilisés par le transport Auth natif; ne pas les recopier dans le dépôt, une
variable `NEXT_PUBLIC_*` ou un message :

| Secret | Valeur |
| --- | --- |
| `AUTH_EMAIL_SMTP_USER` | Adresse complète du compte Google utilisé pour le SMTP |
| `AUTH_EMAIL_SMTP_PASS` | Mot de passe d'application Google, jamais le mot de passe de connexion |

L'adresse `mgsweb.services@gmail.com` est configurée comme expéditeur commun des
plateformes et des sites clients. Le fournisseur natif utilise le nom
« MindGraphix Solution »; le hook utilise le nom de la plateforme dans l'en-tête
From. Tous les envois restent issus du même compte Google. Si un alias vérifié
doit être utilisé ultérieurement pour une plateforme, l'ajouter dans le secret
optionnel `AUTH_EMAIL_FROM_FASOMODE`, `AUTH_EMAIL_FROM_ROYALSHOP` ou
`AUTH_EMAIL_FROM_MGS` (adresse seule, sans nom ni chevrons).

Le mot de passe utilisé est celui du secret `SUPABASE_SMTP_PASS`, et non le mot
de passe de connexion Google. Le révoquer ou le remplacer exige de mettre à jour
ce secret GitHub puis de redéployer la fonction.

## Hook personnalisé (désactivé en production)

Le hook a déjà été réactivé pour tester la personnalisation par plateforme,
mais les courriels ont ensuite été classés comme spam par Gmail. Il est donc
désactivé; le transport Auth natif reste actif. Ne pas réactiver le hook pour
résoudre un problème de classement en spam.

1. Générer une clé symétrique Standard Webhooks au format
   `v1,whsec_<secret-base64>`. Enregistrer la même valeur dans les secrets de la
   fonction sous `SEND_EMAIL_HOOK_SECRETS`.
2. Déployer le récepteur et synchroniser les identifiants Gmail :

   Le workflow GitHub **Déployer le hook d’e-mail Auth** le déploie à chaque
   changement de `supabase/functions/auth-send-email/` sur `master`. Il exécute
   le contrôle TypeScript et les tests SMTP, vérifie la cible et les secrets
   Gmail, configure les secrets de l’Edge Function puis déploie le récepteur.
   À défaut, déployer la fonction avec la CLI Supabase authentifiée et
   configurer les deux secrets SMTP depuis un fichier `.env` non commité :

   ```bash
   supabase functions deploy auth-send-email \
     --project-ref cfzkeffycmwcigznmjgj \
     --no-verify-jwt
   ```

   Ce déploiement ne configure aucun secret et n’active pas le hook Auth.

3. Le hook reste désactivé dans **Supabase Dashboard → Authentication → Hooks
   → Send Email**. Son activation remplacerait l'envoi Auth natif par le
   transport direct Gmail du hook.
4. Toute réactivation nécessite une décision explicite et un test autorisé;
   elle n'est pas une mesure anti-spam et ne garantit pas la boîte de réception.

Le hook classe la marque depuis le callback Auth signé; pour les sites clients,
il lit `site_id` dans le callback central et sélectionne la variante du tenant.
Le trigger `tenants_creer_modele_email` prépare cette variante dans la même
transaction que la création de tout nouvel espace client. Les espaces déjà
créés sont initialisés par la migration et les identités Faso Mode/Royal Shop
ne sont pas remplacées.
Il transmet le jeton et l'OTP reçus de Supabase sans les écrire dans les logs.
Le message porte un `Message-ID` stable dérivé de l'identifiant signé du
webhook. Le protocole SMTP ne fournit pas de clé d'idempotence : une reprise
après une coupure survenue juste après l'acceptation Gmail peut produire un
doublon. Le délai d'envoi est limité à dix secondes; les échecs restent
explicites côté Auth.

## Limite d'envoi

Gmail est un compte grand public, pas un service transactionnel. Les quotas
quotidiens, les limites anti-abus et la délivrabilité de Google s'appliquent;
l'envoi d'e-mails d'authentification peut être suspendu si ces limites sont
atteintes. Suivre les erreurs des Edge Functions et tester les trois alias
avant la mise en production.

## Flux d'authentification conservé

La fonction `auth-email-start` vérifie les callbacks et applique les limites de
tentatives. FasoMode utilise le même parcours pour une adresse déjà connue et
pour un nouveau client. Pour une nouvelle adresse, la fonction crée l'identité
Auth non confirmée et son profil client incomplet, puis demande explicitement
à Auth de renvoyer le courriel de confirmation (`resend` de type `signup`).
Après vérification, l'application dirige ce client vers la complétion de son
profil. Les profils dont l'adresse est déjà confirmée reçoivent un lien de
connexion; l'envoi reste côté navigateur afin de conserver le vérificateur PKCE.
L'envoi de confirmation côté serveur permet aussi aux anciennes versions de
l'application de recevoir leur courriel. Les contrôles d'accès Royal Shop, MGS
et sites clients restent inchangés. Les OTP expirent après dix minutes; les
callbacks conservent la compatibilité avec les OTP et liens PKCE.
L'invitation initiale d'un administrateur de site reste une création explicite,
séparée de la connexion normale.

Le hook est une étape de livraison d'e-mail; il ne modifie ni l'autorisation du
compte ni la session PKCE. Les gabarits natifs restent en place si le hook est
désactivé.

Le retour natif FasoMode doit aussi rester autorisé dans la liste des URL de
redirection Auth : `fasomode://auth/callback` et
`fasomode://auth/callback\?**` (ce dernier couvre le paramètre `returnTo`).
Sans ces entrées, Auth peut renvoyer le lien vers l'URL de site par défaut au
lieu de rouvrir l'application; une session PKCE demandée sur le téléphone ne
peut alors pas être finalisée dans l'application.

Depuis le centre de contrôle, nommer un administrateur ou un client à un espace
attribue d'abord son rôle, puis demande un lien à usage unique au service
`auth-email-start` pour ce site. Le parcours est le même pour un compte déjà
existant et un compte créé à la nomination. L'espace doit avoir une adresse
HTTPS enregistrée; sinon la nomination est refusée avant toute modification.
Si l'envoi échoue après l'attribution, la console le signale explicitement et
trace l'état d'envoi dans le journal; l'administrateur peut renvoyer le lien en
nommant de nouveau la personne. La configuration ou le déploiement du code
n'envoie aucun message.
