# Courriels de connexion du backend partagé

Faso Mode, Royal Shop, MindGraphix Solution et les sites clients utilisent le
même projet Supabase Auth (`cfzkeffycmwcigznmjgj`). Pour éviter d'exiger un
domaine Resend vérifié, l'envoi passe par le SMTP Gmail déjà configuré dans
Supabase Auth. Ce choix utilise un modèle d'e-mail commun, sans personnalisation
visuelle par plateforme.

## Parcours de connexion

1. Le navigateur envoie l'adresse, la plateforme et son callback autorisé à
   `auth-email-start`.
2. La fonction vérifie l'inscription existante (profil ou registre admin),
   l'identité Auth, le site actif pour les clients MGS et le limiteur d'envoi.
   Elle ne crée pas de compte et ne génère pas de jeton.
3. Les clients actuels déclarent `clientSendsEmail: true`; après autorisation,
   le navigateur appelle `signInWithOtp` avec `shouldCreateUser: false`. Cet
   appel navigateur garde le vérificateur PKCE sur l'appareil qui ouvrira le
   lien. Les anciennes versions qui omettent ce champ reçoivent l'e-mail via
   un appel serveur Supabase Auth, toujours avec `shouldCreateUser: false`.
4. Supabase Auth remet le modèle global via son SMTP Gmail : code à 8 chiffres
   et lien. L'OTP se vérifie avec `type: "email"`; les callbacks acceptent aussi
   les codes historiques `magiclink` pendant la transition.

Les demandes sont limitées à cinq par adresse et vingt par IP sur quinze
minutes, via `royal_shop.consume_auth_rate_limit`. Les inscriptions sont
vérifiées dans le registre avant l'envoi et la création implicite reste
désactivée par `shouldCreateUser: false`.

| Plateforme | Callback | Vérification OTP |
| --- | --- | --- |
| Faso Mode | Web ou `fasomode://auth/callback` | `type: "email"` |
| Royal Shop | `/auth/callback` | `type: "email"` |
| MGS admin et sites clients | Callback MGS ou relais central | `type: "email"` |

Les OTP et liens expirent après dix minutes (`otp_expiry = 600`). Les invitations
initiales d'administrateurs MGS restent distinctes : elles créent explicitement
le premier compte d'un site.

## Ordre de déploiement

Les nouvelles interfaces déclarent `clientSendsEmail: true` et n'appellent
`signInWithOtp` que si la fonction renvoie `delivery: "supabase_auth_smtp"`.
Une réponse réussie sans `delivery` indique que le courriel a déjà été envoyé.
La nouvelle fonction conserve cette compatibilité : les anciennes versions
mobiles qui omettent le champ reçoivent leur courriel par SMTP côté serveur.
Les clients web peuvent donc être publiés avant ou après la fonction.

## Modèle Auth partagé

Le sujet et le modèle global sont définis par
`supabase/config.toml` et `supabase/templates/magic_link.html`. Ne pousse pas
depuis les dépôts clients leurs fichiers Auth locaux vers le backend commun :
cela remplacerait le modèle utilisé par toutes les plateformes.

Pour synchroniser une modification du modèle avec le projet partagé, inspecte
d'abord le diff, puis confirme le changement :

```bash
npx supabase config diff --project-ref cfzkeffycmwcigznmjgj
npx supabase config push --project-ref cfzkeffycmwcigznmjgj
```

La seule fonction partagée est la garde d'autorisation et de limitation
`supabase/functions/auth-email-start/index.ts` :

```bash
npx supabase functions deploy auth-email-start \
  --project-ref cfzkeffycmwcigznmjgj \
  --no-verify-jwt
```

`RESEND_API_KEY`, `EMAIL_FROM`, un domaine Resend et un Send Email Hook ne sont
pas utilisés par ce parcours. Le SMTP Gmail Auth est un réglage partagé du
projet Supabase et conserve les limites d'envoi et de délivrabilité propres à
Gmail.

Les tests de compilation ne remplacent pas un test autorisé de réception, de
validation OTP et d'échange PKCE. Ne lance pas de test d'e-mail réel sans
autorisation explicite.
