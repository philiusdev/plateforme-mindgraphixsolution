# Emails d’authentification personnalisés par plateforme

## Pourquoi il faut un Send Email Hook

FasoMode et MindGraphix Solution utilisent le même projet Auth Supabase
(`cfzkeffycmwcigznmjgj`). Les modèles intégrés à Supabase sont globaux au
projet : un modèle FasoMode publié directement remplacerait celui de MGS.

La fonction `supabase/functions/auth-send-email` sélectionne le nom, le sujet,
les couleurs et l’expéditeur depuis le domaine de `redirect_to`. Elle garde les
liens et codes générés par Supabase, mais remet chaque email avec son identité
de marque via Resend. Les trois routes reconnues sont FasoMode, Royal
Shop/Friperie et MGS. Le template HTML Royal Shop est aussi conservé dans
`friperie-app/supabase/templates/magic_link.html` pour l'ancien projet dédié.
Les sites clients créés par MGS utilisent le callback fixe de la plateforme :
leurs emails sont donc personnalisés comme MGS, sans wildcard Vercel.

## Parcours OTP et lien

| Plateforme | Ce que reçoit l’utilisateur | Vérification |
| --- | --- | --- |
| Faso Mode | Un code à 8 chiffres et un lien | L’application vérifie le code OTP ou ouvre le lien dans le callback Faso Mode. L’email n’est pas créé implicitement. |
| Royal Shop / Friperie | Un code à 8 chiffres et un lien | Le formulaire permet de choisir le code ou le lien ; les deux sont envoyés par le même appel Supabase. |
| MGS et sites clients | Un code à 8 chiffres et un lien | Le lien fonctionne déjà. Le formulaire administrateur MGS accepte aussi maintenant le code et vérifie l’adresse dans le registre avant d’ouvrir la session. |

La durée d’expiration reste celle du projet Auth partagé (`otp_expiry = 3600`,
soit une heure). Elle s’applique aux liens et OTP tant que cette valeur n’est
pas modifiée dans la configuration Auth.

## Configuration avant activation

Ne pas activer le hook tant que les prérequis suivants ne sont pas en place :

1. Vérifier que `EMAIL_FROM` utilise une adresse autorisée par Resend. Cette
   adresse existante sert de repli, avec le nom de marque adapté. Pour utiliser
   des adresses distinctes, définir aussi les remplacements facultatifs
   `AUTH_EMAIL_FROM_FASOMODE`, `AUTH_EMAIL_FROM_MGS` et
   `AUTH_EMAIL_FROM_FRIPERIE`, chacun avec un expéditeur vérifié par Resend.
2. Dans les secrets Edge Functions du projet Supabase, définir :
   - `RESEND_API_KEY`
   - `SEND_EMAIL_HOOK_SECRET` (le secret `v1,whsec_...` généré dans Auth →
     Hooks ; garder la valeur complète)
3. Vérifier les domaines de retour réellement utilisés. Les valeurs par défaut
   couvrent les domaines Faso Mode, Royal Shop et MGS ainsi que le schéma
   `fasomode://`. Pour des domaines personnalisés, définir
   `AUTH_EMAIL_HOST_FASOMODE`, `AUTH_EMAIL_HOST_MGS` ou
   `AUTH_EMAIL_HOST_FRIPERIE` comme une liste séparée par des virgules.
4. Déployer la fonction sur le projet partagé :

   ```bash
   npx supabase functions deploy auth-send-email \
     --project-ref cfzkeffycmwcigznmjgj \
     --no-verify-jwt
   ```

5. Dans Supabase → Authentication → Hooks, activer **Send Email Hook** et
   utiliser l’URL `https://cfzkeffycmwcigznmjgj.supabase.co/functions/v1/auth-send-email`
   avec le même secret.
6. Tester une demande réelle depuis FasoMode et MGS. Vérifier le sujet, le nom,
   le lien et le code, puis désactiver le hook si un seul test échoue : sans le
   hook, l’envoi SMTP Supabase reprend.

Le hook refuse un domaine non reconnu ou un expéditeur manquant plutôt que
d’envoyer un email sous la mauvaise marque. L’activation du hook désactive
l’envoi SMTP intégré pour les emails Auth de ce projet ; les secrets fournisseur
doivent donc être vérifiés avant l’activation.

## État de production vérifié

Au 2 octobre 2026, `auth-send-email` n’apparaît pas dans les fonctions déployées
du projet partagé. Les secrets `RESEND_API_KEY` et `EMAIL_FROM` sont configurés,
mais le secret du hook et les remplacements d’expéditeur par marque ne le sont
pas. L’activation du hook doit donc encore être faite dans le tableau de bord
Supabase après avoir généré et configuré son secret. En attendant, Supabase
utilise son modèle Auth global, pas les variantes Faso Mode / Royal Shop.

## Royal Shop / Friperie

Le fichier `friperie-app/supabase/config.toml` référence encore
`dowjkoowwocwvmqiowrm`, qui est en pause. L’environnement local observé pointe
sur le backend commun et utilise le schéma `royal_shop`; le formulaire et le
backend commun sont alignés sur un code à 8 chiffres. Vérifier l’environnement
Vercel de production séparément : un ancien build ou un schéma explicitement
réglé sur `public` peut encore produire un parcours incohérent.

Si l'ancien projet dédié est réactivé, son modèle et son paramètre OTP sont
indépendants du backend commun. Publier sa configuration seulement sur ce
projet :

```bash
cd friperie-app
npx supabase config push --project-ref dowjkoowwocwvmqiowrm
```

Ne pas publier le modèle FasoMode sur le projet partagé : il est réservé à
FasoMode, tandis que le modèle intégré partagé reste celui de MGS jusqu’à
l’activation vérifiée du hook.
