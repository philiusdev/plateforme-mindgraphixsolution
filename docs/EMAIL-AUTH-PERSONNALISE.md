# Emails de connexion personnalisés par plateforme

Faso Mode, Royal Shop et MindGraphix Solution conservent le même projet
Supabase Auth (`cfzkeffycmwcigznmjgj`). Le modèle Auth natif est global au
projet; il ne peut donc pas choisir une marque par application. Le parcours de
connexion utilise désormais une fonction serveur partagée qui prépare le
message, puis l'envoie avec Resend sans Send Email Hook.

## Fonctionnement

1. Le client envoie son adresse, sa marque et une URL de retour.
2. `auth-email-start` vérifie que l'adresse est inscrite pour la plateforme,
   que le compte Auth existe déjà, que l'URL de retour est autorisée et que la
   limite d'envoi n'est pas dépassée.
3. Supabase `auth.admin.generateLink({ type: "magiclink" })` génère un lien
   vérifiable (`hashed_token`) et un OTP à 8 chiffres. Cette API ne transmet
   pas elle-même de courriel.
4. La fonction construit un courriel portant le nom et le style de la marque,
   puis l'envoie par l'API Resend depuis l'adresse existante `EMAIL_FROM`.
5. Le code et le lien sont tous deux vérifiés par Supabase avec le type
   `magiclink`. L'adresse n'est jamais créée implicitement par le parcours
   de connexion.

Les demandes sont limitées à cinq par adresse et par période de quinze minutes
et vingt par IP sur la même période, via le limiteur SQL partagé
`royal_shop.consume_auth_rate_limit`. La vérification de l'existence d'un
compte MGS utilise une fonction SQL qui ne peut être appelée que par
`service_role`.

| Marque | Contenu délivré | Callback |
| --- | --- | --- |
| Faso Mode | Un OTP à 8 chiffres et un lien | Callback web ou `fasomode://auth/callback` |
| Royal Shop | Un OTP à 8 chiffres et un lien | `/auth/callback` du site |
| MGS | Un OTP à 8 chiffres et un lien | `/connexion/termine` ou relais central vers le site client |

Le projet Supabase partagé expire les OTP et liens après dix minutes
(`otp_expiry = 600`). Les invitations initiales d'administrateurs sont un
parcours distinct : MGS utilise encore `inviteUserByEmail` pour créer et
inviter explicitement le premier compte d'un nouveau site.

## Déploiement

La source de référence de la fonction partagée est
`supabase/functions/auth-email-start/index.ts` dans ce dépôt. Le projet
Supabase doit d'abord appliquer la migration
`202610090001_auth_user_lookup_for_email_delivery.sql`, puis déployer la
fonction :

```bash
npx supabase db push --project-ref cfzkeffycmwcigznmjgj
npx supabase functions deploy auth-email-start \
  --project-ref cfzkeffycmwcigznmjgj \
  --no-verify-jwt
```

`RESEND_API_KEY` et `EMAIL_FROM` sont nécessaires, mais ne suffisent pas seuls :
le domaine de l'adresse `EMAIL_FROM` doit être vérifié dans Resend. Sans domaine
enregistré et vérifié, Resend refuse l'envoi, même si la clé API est présente.
Un domaine vérifié peut servir les trois marques; leur nom et leur style sont
appliqués au contenu de chaque message. N'utilise pas un domaine Vercel
`.vercel.app` comme expéditeur. Les erreurs de l'Edge Function journalisent
maintenant l'étape en échec (`verification_compte`, `limite_envoi`,
`generation_lien` ou `livraison_resend`) sans écrire l'adresse du destinataire.

Pour préparer l'expéditeur :

1. Enregistrer un domaine que tu contrôles auprès d'un registrar.
2. Ajouter ce domaine à Resend et publier les enregistrements DNS que Resend
   fournit.
3. Attendre que son statut soit `verified`, puis configurer `EMAIL_FROM` avec
   une adresse de ce domaine et vérifier `RESEND_API_KEY`.
4. Déployer la fonction et faire un test autorisé de réception et d'échange OTP
   ou lien.

Aucun `SEND_EMAIL_HOOK_SECRET` ni Send Email Hook n'est requis. Au 3 octobre
2026, les domaines documentés `mindgraphix.bf`, `mindgraphixsolution.com` et
`fasomode.sn` n'existent pas dans le DNS; les courriels Resend ne peuvent donc
pas être confirmés en production tant qu'un domaine contrôlé et vérifié n'est
pas configuré. Les paramètres SMTP Gmail de Supabase sont distincts et ne
configurent pas l'API Resend utilisée ici.

Le tableau de bord de production ne bascule sur le nouvel envoi qu'après le
déploiement de la migration et de la fonction. Tester ensuite un OTP et un lien
depuis chaque plateforme; les tests de compilation ne remplacent pas l'envoi
réel et l'échange avec Supabase Auth.
