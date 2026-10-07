# E-mails d'authentification personnalisables

Faso Mode, Royal Shop, MindGraphix Solution et les sites clients partagent le
projet Supabase Auth `cfzkeffycmwcigznmjgj`. Supabase SMTP n'accepte qu'un seul
modèle et un seul expéditeur par projet. Le Send Email Hook choisit l'identité de
la plateforme et le modèle adapté à l'action, puis envoie par le compte Gmail
SMTP existant sur TLS (port 465). Chaque plateforme a une adresse d'expédition
« envoyer en tant que » vérifiée dans le compte Google. À la création d'un
espace client, le backend initialise automatiquement son modèle avec le nom,
logo, couleurs et adresse de réponse MGS; les textes et boutons utilisent
ensuite le nom de l'espace.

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
n'affichent pas de bouton d'action hors sujet. Le corps, le code et le bouton
sont centrés dans le HTML et disposent d'une version texte équivalente.

## SMTP Gmail et alias d'expédition

Le transport SMTP Gmail natif de Supabase Auth est actuellement utilisé en
production. Le Send Email Hook est désactivé à la suite d'un problème de
délivrabilité; ne pas le réactiver sans autorisation et test contrôlé. La
configuration du projet conserve le SMTP Gmail et les modèles natifs de lien
de connexion et de confirmation. Comme les plateformes partagent un projet
Auth, ces modèles natifs sont communs.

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

L'adresse `mgsweb.services@gmail.com` est déjà configurée comme expéditeur par
défaut des trois plateformes; aucun alias supplémentaire n'est requis si c'est
bien l'adresse du compte Google authentifié. Le nom affiché vient du modèle de
la plateforme (Faso Mode, Royal Shop ou MGS), même si l'adresse d'envoi reste
commune. Les sites clients héritent de l'expéditeur MGS. Si un alias vérifié
doit être utilisé ultérieurement pour une plateforme, l'ajouter dans le secret
optionnel `AUTH_EMAIL_FROM_FASOMODE`, `AUTH_EMAIL_FROM_ROYALSHOP` ou
`AUTH_EMAIL_FROM_MGS` (adresse seule, sans nom ni chevrons).

Le mot de passe utilisé est celui du secret `SUPABASE_SMTP_PASS`, et non le mot
de passe de connexion Google. Le révoquer ou le remplacer exige de mettre à jour
ce secret GitHub puis de redéployer la fonction.

## Activer ou mettre à jour le hook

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

3. Dans **Supabase Dashboard → Authentication → Hooks → Send Email**, activer le
   hook HTTP vers
   `https://cfzkeffycmwcigznmjgj.supabase.co/functions/v1/auth-send-email`,
   avec la même clé Standard Webhooks. Ne pas désactiver le fournisseur email
   Auth : les modèles natifs sont remplacés par le hook uniquement après son
   activation.
4. Envoyer un message de test vers une boîte contrôlée pour chaque alias et
   plateforme, puis vérifier le code OTP, le lien PKCE web, le callback mobile
   Faso Mode et l'héritage d'un client MGS. Un test réel envoie un e-mail et
   doit être expressément autorisé.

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

Le hook est une nouvelle étape de livraison d'e-mail; il ne modifie ni
l'autorisation du compte ni la session PKCE. Les anciens gabarits natifs restent
en place comme modèle de secours avant activation.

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
