# E-mails d'authentification personnalisables

Faso Mode, Royal Shop, MindGraphix Solution et les sites clients partagent le
projet Supabase Auth `cfzkeffycmwcigznmjgj`. Supabase SMTP n'accepte qu'un seul
modèle et un seul expéditeur par projet; il ne peut donc pas appliquer des
modèles différents selon la plateforme. L'envoi personnalisé passe par le Send
Email Hook Supabase et l'API Resend, qui utilise les modèles enregistrés dans le
centre de contrôle.

## Personnalisation dans le centre de contrôle

Dans **Clients & sites → Personnaliser les e-mails de connexion**, un
administrateur peut régler pour Faso Mode, Royal Shop et MGS :

- le nom de marque et le nom d'expéditeur affiché;
- l'adresse de réponse, l'objet, le titre, le texte du message et le pied de
  page;
- un logo public HTTPS, la couleur principale et la couleur d'accent.

Chaque client MGS peut avoir une variante propre; sinon il hérite du modèle MGS.
La recherche client s'effectue par préfixe de l'identifiant indexé et ne charge
pas les 10 000 clients dans le navigateur. Le bouton **Rétablir le modèle MGS**
supprime la variante et réactive l'héritage.

Les modèles sont stockés dans `public.auth_email_branding`, inaccessible aux
rôles `anon` et `authenticated`. Seules les routes serveur MGS avec la clé
`service_role` peuvent les lire ou les modifier. Les valeurs de modèle sont du
texte échappé; le HTML arbitraire n'est jamais accepté.

## Activation de l'envoi personnalisé avec Resend

L'éditeur peut être utilisé avant l'activation. Tant que le Send Email Hook
n'est pas configuré, Supabase continue d'envoyer avec l'ancien modèle global.
Une fois le hook activé, Supabase SMTP n'est plus utilisé pour les messages
d'authentification : une configuration Resend invalide ferait échouer
l'envoi, il faut donc suivre et vérifier toutes les étapes avant de l'activer.

1. Vérifier le domaine d'envoi dans Resend. Le domaine doit être validé par les
   enregistrements DNS (SPF/DKIM) et l'adresse d'expédition doit appartenir à ce
   domaine. Le dépôt contient `scripts/configurer-resend.mjs` pour préparer le
   domaine `mindgraphix.bf`; ne pas envoyer les clés dans le chat.
2. Dans **Supabase Dashboard → Edge Functions → Secrets**, enregistrer :
   `RESEND_API_KEY` et `RESEND_SENDER_EMAIL` (une adresse du domaine vérifié).
   L'Edge Function utilise cette clé pour les e-mails Auth; elle ne remplace pas
   et ne doit pas être copiée dans les modèles.
3. Générer une clé symétrique Standard Webhooks au format
   `v1,whsec_<secret-base64>`. Enregistrer la même valeur dans les secrets de la
   fonction sous `SEND_EMAIL_HOOK_SECRETS`.
4. Déployer le récepteur :

   Le workflow GitHub **Déployer le hook d’e-mail Auth** le déploie à chaque
   changement de `supabase/functions/auth-send-email/` sur `master`. Il exige
   `SUPABASE_ACCESS_TOKEN` et vérifie le projet cible. À défaut, lancer la
   commande suivante avec la CLI Supabase authentifiée :

   ```bash
   supabase functions deploy auth-send-email \
     --project-ref cfzkeffycmwcigznmjgj \
     --no-verify-jwt
   ```

   Ce déploiement ne configure pas les secrets et n’active pas le hook Auth;
   Supabase SMTP reste donc le chemin actif.

5. Dans **Supabase Dashboard → Authentication → Hooks → Send Email**, activer le
   hook HTTP vers
   `https://cfzkeffycmwcigznmjgj.supabase.co/functions/v1/auth-send-email`,
   avec la même clé Standard Webhooks. Ne pas désactiver le fournisseur email
   Auth.
6. Vérifier la signature, un code OTP, un lien PKCE web, le lien de
   l'application Faso Mode et l'héritage d'un client MGS avant d'annoncer
   l'activation. N'envoyer aucun message réel sans accord explicite.

Le hook classe la marque depuis le callback Auth signé; pour les sites clients,
il lit `site_id` dans le callback central et sélectionne la variante du tenant.
Il transmet le jeton et l'OTP reçus de Supabase sans les écrire dans les logs.
Les envois utilisent l'identifiant signé du webhook comme clé d'idempotence
Resend : une nouvelle tentative du même événement ne renvoie pas un second OTP.
L'appel Resend expire après dix secondes; une erreur reste explicite côté Auth.
Le nom affiché peut varier; l'adresse d'envoi reste celle du domaine vérifié
dans Resend.

## Limite d'envoi

Resend est conçu pour les envois transactionnels et évite de dépendre d'un
compte Gmail personnel, de son OAuth et de ses quotas quotidiens. Le plan
Resend choisi doit néanmoins couvrir le volume réel; surveiller les quotas et
la délivrabilité depuis son tableau de bord.

## Flux d'authentification conservé

La fonction `auth-email-start` continue de refuser les adresses non inscrites,
de vérifier les callbacks et d'appliquer les limites de tentatives. La
connexion appelle `signInWithOtp` avec `shouldCreateUser: false`. Les OTP
expirent après dix minutes; les callbacks conservent la compatibilité avec les
OTP et liens PKCE. L'invitation initiale d'un administrateur de site reste une
création explicite, séparée de la connexion normale.

Le hook est une nouvelle étape de livraison d'e-mail; il ne modifie ni
l'autorisation du compte ni la session PKCE. Les anciens gabarits natifs restent
en place comme modèle de secours avant activation.
