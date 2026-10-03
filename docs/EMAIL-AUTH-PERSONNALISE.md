# E-mails d'authentification personnalisables

Faso Mode, Royal Shop, MindGraphix Solution et les sites clients partagent le
projet Supabase Auth `cfzkeffycmwcigznmjgj`. Supabase SMTP n'accepte qu'un seul
modèle et un seul expéditeur par projet; il ne peut donc pas appliquer des
modèles différents selon la plateforme. L'envoi Gmail personnalisé passe par
le Send Email Hook Supabase et l'API Gmail, avec le même compte d'envoi actuel.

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

## Activation de Gmail API

L'éditeur peut être utilisé avant l'activation. Tant que le Send Email Hook
n'est pas configuré, Supabase continue d'envoyer avec l'ancien modèle global.
Une fois le hook activé, Supabase SMTP n'est plus utilisé pour les messages
d'authentification : une configuration Gmail API invalide ferait échouer
l'envoi, il faut donc suivre et vérifier toutes les étapes avant de l'activer.

1. Créer/configurer un client OAuth Google pour la boîte Gmail d'expédition et
   obtenir un refresh token hors ligne avec le scope minimal
   `https://www.googleapis.com/auth/gmail.send`. La boîte doit correspondre à
   l'adresse expéditrice déjà utilisée dans Supabase SMTP.
2. Dans **Supabase Dashboard → Edge Functions → Secrets**, enregistrer sans les
   committer :
   `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` et
   `GMAIL_SENDER_EMAIL`.
3. Générer une clé symétrique Standard Webhooks au format
   `v1,whsec_<secret-base64>`. Enregistrer la même valeur dans les secrets de la
   fonction sous `SEND_EMAIL_HOOK_SECRETS`.
4. Déployer le récepteur :

   ```bash
   npx supabase functions deploy auth-send-email \
     --project-ref cfzkeffycmwcigznmjgj \
     --no-verify-jwt
   ```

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
Le nom affiché peut varier; l'adresse d'envoi reste la boîte Gmail autorisée.

## Limite d'envoi

L'API Gmail utilise les limites du compte Google. Un compte Gmail personnel est
limité à environ 500 messages envoyés par jour selon la documentation Google.
Cela convient aux premiers essais, mais pas nécessairement à 10 000 clients
actifs. Si le volume quotidien approche cette limite, il faudra migrer vers un
fournisseur transactionnel et vérifier un domaine d'envoi avant d'activer le
nouveau chemin.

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
