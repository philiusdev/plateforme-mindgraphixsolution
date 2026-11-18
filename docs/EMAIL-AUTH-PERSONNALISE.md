# E-mails d'authentification

Faso Mode, Royal Shop, MindGraphix Solution et les sites clients partagent le
projet Supabase Auth `cfzkeffycmwcigznmjgj`. Le hook d'e-mail est actif en
production. Il utilise des identites fixes definies dans le code : aucun nom
d'expediteur, sujet, logo ou contenu ne vient de la base ni d'un ecran
d'administration. Le message reste sobre : fond blanc, texte noir, code et
liens sans soulignement. Aucun changement de modele ne peut garantir la
decision du filtre Gmail.

## Modeles fixes

Les sujets, textes et couleurs sont definis dans
`supabase/functions/auth-send-email/templates.ts` et dans les identites
statiques de `supabase/functions/auth-send-email/index.ts`. Aucun modele n'est
lu en base; l'ancienne table `public.auth_email_branding` n'est plus utilisee
par le hook et ne recoit plus de nouvelle ligne.

Chaque action Auth possede un objet, un texte et un libelle de code; les liens
sont des boutons sobres, sans soulignement. Le rendu n'utilise ni logo ni
couleur decorative, seulement une palette noire et grise. Le code et le lien
disposent d'une version texte equivalente.

Les courriels de confirmation precisent qu'une inscription a ete demandee et
que le destinataire peut ignorer le message s'il n'en est pas a l'origine; les
autres liens d'authentification donnent la meme consigne. Cela peut limiter les
signalements par erreur, mais ne garantit pas le classement en boite de
reception.

## SMTP Gmail et alias d'expédition

Le transport Gmail SMTP natif de Supabase Auth est configuré sur le port 587.
Le hook utilise le même compte par connexion TLS au port 465. Le nom
d'expéditeur est fixé par plateforme dans le code; l'adresse d'envoi Gmail reste
commune. Le rendu reste limité au noir, au blanc et au gris; aucun lien n'est
souligné. Il n'y a ni bouton décoratif, ni logo, ni couleur de marque.
Modifier le texte seul ne garantit pas l'arrivée en boîte de réception.
Recommandations de délivrabilité : [exigences Google pour les expéditeurs](https://support.google.com/mail/answer/81126) et [guide SMTP et délivrabilité Supabase](https://supabase.com/docs/guides/auth/auth-smtp).

L'adresse expéditrice `mgsweb.services@gmail.com` est une adresse Gmail, pas un
domaine DNS géré par MGS. Les enregistrements SPF, DKIM et DMARC de `gmail.com`
sont gérés par Google; ne pas tenter d'ajouter des enregistrements DNS pour
`gmail.com` ou `mgsweb.services@gmail.com`. Pour obtenir une authentification et
une réputation d'expéditeur maîtrisables, il faudra un domaine dont MGS contrôle
la zone DNS. Tant que l'envoi utilise Gmail, limiter les envois aux actions
d'authentification réellement demandées, conserver la même identité et éviter
les renvois répétés.

## Préparer SendGrid avec une adresse Gmail

Le hook prend en charge l'API Mail Send v3 de SendGrid. Tant que
`AUTH_EMAIL_PROVIDER` n'est pas défini, le fournisseur reste Gmail; une erreur
SendGrid ne déclenche jamais un envoi de secours par Gmail, afin d'éviter les
doubles messages.

Pour tenter SendGrid sans nom de domaine :

1. Créer un compte Twilio SendGrid et vérifier un expéditeur individuel à
   l'adresse Gmail qui sert actuellement d'expéditeur : `mgsweb.services@gmail.com`.
   SendGrid demande les coordonnées de l'expéditeur et envoie un message de
   vérification à cette boîte. Une adresse Gmail peut être acceptée pour cette
   vérification individuelle, mais SendGrid avertit que les domaines de grands
   fournisseurs peuvent échouer DMARC; l'envoi peut donc être refusé ou moins
   bien distribué qu'avec un domaine authentifié.
2. Créer une clé API avec seulement le droit **Mail Send**, puis l'enregistrer
   comme secret GitHub Actions `SENDGRID_API_KEY` du dépôt. Ne jamais l'inscrire
   dans le dépôt, `.env.example`, un journal ou un message.
3. Définir la variable GitHub Actions `AUTH_EMAIL_PROVIDER=sendgrid`. Le
   workflow vérifie la présence de la clé, configure le secret de l'Edge
   Function et déploie le hook. Tant que cette variable n'est pas changée,
   Gmail reste le fournisseur actif.
4. Vérifier dans SendGrid que le message de vérification de l'expéditeur a été
   accepté et que l'identité est confirmée avant de sélectionner SendGrid.
   Aucune demande de connexion ne doit servir de test sans autorisation
   explicite.

La configuration SendGrid conserve la même adresse `From`, les mêmes identités
fixes et les alternatives texte/HTML. Une réponse HTTP d'acceptation SendGrid
confirme seulement la prise en charge, pas la livraison en boîte principale.
Gmail peut encore classer le message en spam; l'authentification DKIM/DMARC d'un
domaine contrôlé reste la solution robuste.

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

| Secret                 | Valeur                                                                 |
| ---------------------- | ---------------------------------------------------------------------- |
| `AUTH_EMAIL_SMTP_USER` | Adresse complète du compte Google utilisé pour le SMTP                 |
| `AUTH_EMAIL_SMTP_PASS` | Mot de passe d'application Google, jamais le mot de passe de connexion |

L'adresse `mgsweb.services@gmail.com` est configurée comme expéditeur commun des
plateformes et des sites clients. Le nom visible est fixé par plateforme dans le
code : « Faso Mode », « Royal Shop » ou « MindGraphix Solution ». Aucun espace
client ne choisit son nom ni son contenu. Tous les envois restent issus du même
compte Google. Si un alias vérifié doit être utilisé ultérieurement pour une
plateforme, l'ajouter dans le secret optionnel `AUTH_EMAIL_FROM_FASOMODE`,
`AUTH_EMAIL_FROM_ROYALSHOP` ou `AUTH_EMAIL_FROM_MGS` (adresse seule, sans nom ni
chevrons).

Le mot de passe utilisé est celui du secret `SUPABASE_SMTP_PASS`, et non le mot
de passe de connexion Google. Le révoquer ou le remplacer exige de mettre à jour
ce secret GitHub puis de redéployer la fonction.

## Hook personnalisé (actif en production)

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

3. Dans **Supabase Dashboard → Authentication → Hooks → Send Email**, activer
   le hook HTTP vers
   `https://cfzkeffycmwcigznmjgj.supabase.co/functions/v1/auth-send-email`
   avec la même clé Standard Webhooks. Le hook remplace le transport d'envoi
   natif par le transport Gmail direct de l'Edge Function.
4. Un test réel envoie un e-mail et doit être expressément autorisé. Le modèle
   noir et blanc ne garantit pas la boîte de réception ni n'empêche les filtres
   anti-spam.

Le hook classe la marque depuis le callback Auth signé et choisit une identité
fixe définie dans le code. Il ne lit ni `site_id` ni aucune table de modèles, et
aucun trigger ne prépare de contenu par espace client.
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
atteintes. Suivre les erreurs des Edge Functions et tester les trois identités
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
