# Déploiement et rotation des secrets

Ce document décrit comment la plateforme MindGraphixSolution est déployée,
quelles variables d'environnement le code lit réellement, et comment tourner un
secret sans casser la production. Il ne contient **aucune valeur de secret** :
les valeurs vivent dans Vercel, dans Supabase ou chez le prestataire, jamais dans
ce dépôt.

Périmètre : le dépôt `plateforme-mindgraphixsolution` et le backend Supabase
commun `cfzkeffycmwcigznmjgj`. Les secrets de site sont décrits mais créés par la
plateforme : voir [`create-site-credential.mjs`](../scripts/create-site-credential.mjs).

---

## 1. Ce qui est déployé, et dans quel ordre

| Composant                                                  | Où il vit                                 | Comment il est déployé                                                                 |
| ---------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Application Next.js (App Router, routes `/api/*`)          | Vercel                                    | dépôt relié à GitHub, déploiement sur `master`                                         |
| Migrations Supabase versionnées                            | `supabase/migrations/`                    | workflow GitHub Actions `.github/workflows/base-de-donnees.yml`, ou `supabase db push` |
| Tâche planifiée `/api/v1/maintenance`                      | Vercel Cron (`vercel.json`, `17 3 * * *`) | déclarée dans `vercel.json`, pas d'action manuelle                                     |
| Identifiants par site (`MGS_SITE_KEY` / `MGS_SITE_SECRET`) | base `site_credentials`                   | script local `npm run site:credential`, jamais par Vercel                              |

Ordre recommandé :

1. **Appliquer les migrations d'abord.** Onglet **Actions** du dépôt → workflow
   **Base de données MGS** → **Run workflow**. Le workflow refuse une cible qui
   n'est pas `cfzkeffycmwcigznmjgj`. Il s'applique aussi automatiquement à chaque
   `push` sur `master` qui touche `supabase/migrations/`.
2. **Vérifier le socle en local** avant de déployer du code qui l'attend :
   `npm run migrations:verifier`.
3. **Déployer le code Next.js** : `push` sur `master`, ou redéploiement manuel
   depuis Vercel.
4. **Vérifier la sonde** : `GET https://plateforme-mindgraphixsolution.vercel.app/api/health`.
5. **Vérifier un site client** avec `scripts/verifier-connexion.mjs` du dépôt
   `mgs-agency-connector` (voir §4).

Les migrations doivent être appliquées dans l'ordre des fichiers. Une migration
réappliquée dans le désordre peut annuler une correction (voir
[`ETAT-DU-PROJET.md`](ETAT-DU-PROJET.md), « Règles tenues »).

> Ne liez jamais les migrations du backend commun aux projets source Faso Mode
> (`gprjiaoawnhihtxgdepy`) ou Royal Shop (`dowjkoowwocwvmqiowrm`). Les trois
> migrations `202609280003`, `202609280004` et `202609280005` sont réservées au
> backend commun.

---

## 2. Variables d'environnement

Trois emplacements selon le composant :

- **Vercel** → _Project → Settings → Environment Variables_ : variables lues par
  l'application au runtime. Une modification ne prend effet qu'au **prochain
  déploiement** (comportement Vercel, non vérifiable depuis ce dépôt).
- **GitHub Actions** → _Settings → Secrets and variables → Actions_ : secrets du
  workflow de migrations (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`) et
  du déploiement e-mail (`SUPABASE_SMTP_HOST`, `SUPABASE_SMTP_PORT`,
  `SUPABASE_SMTP_USER`, `SUPABASE_SMTP_PASS`), ainsi que la variable
  `SUPABASE_PROJECT_REF`. Détail dans
  [`APPLIQUER-MGS-ACCOUNT.md`](APPLIQUER-MGS-ACCOUNT.md).
- **Supabase** → _Edge Functions → Secrets_ : identifiants SMTP et signature
  du hook d'e-mail Auth (`AUTH_EMAIL_*`, `SEND_EMAIL_HOOK_SECRETS`).

`.env.local` ne sert qu'au développement et aux scripts locaux. Il est ignoré par
Git (`.gitignore` couvre `.env`, `.env.local`, `.env.production` et leurs
variantes).

### 2.1 Inventaire vérifié dans le code

Chaque variable ci-dessous a été retrouvée par recherche dans le dépôt. La
colonne « Lue par » nomme le fichier qui la lit.

| Variable                                                                                                                                                                            | Lue par                                                                                                                                                                                                       | Où la définir                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                                                                                                                                          | `lib/supabase-admin.ts`, `lib/supabase/server.ts`, `lib/platform-admin-auth.ts`, `lib/agency-requests.ts`, `app/api/admin/route.ts`, `app/api/admin/connexion/route.ts`, `scripts/create-site-credential.mjs` | Vercel, `.env.local`                                                                            |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                                                                                                                                                     | `lib/supabase/server.ts`, `lib/platform-admin-auth.ts`, `lib/agency-requests.ts`, `app/api/admin/connexion/route.ts`                                                                                          | Vercel, `.env.local`                                                                            |
| `SUPABASE_SERVICE_ROLE_KEY`                                                                                                                                                         | `lib/supabase-admin.ts`, `app/api/admin/route.ts`, `scripts/create-site-credential.mjs`                                                                                                                       | Vercel, `.env.local` (serveur uniquement)                                                       |
| `CRON_SECRET`                                                                                                                                                                       | `app/api/v1/maintenance/route.ts`                                                                                                                                                                             | Vercel                                                                                          |
| `MGS_BILLING_PROVIDER`                                                                                                                                                              | `lib/billing/provider.ts`                                                                                                                                                                                     | Vercel                                                                                          |
| `WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`                                                                                                                                               | `lib/billing/wave.ts`                                                                                                                                                                                         | Vercel                                                                                          |
| `WAVE_API_BASE_URL`, `WAVE_CHECKOUT_PATH`, `WAVE_DIVISEUR_MONTANT`, `WAVE_DELAI_MS`                                                                                                 | `lib/billing/wave.ts`                                                                                                                                                                                         | Vercel (facultatives, valeurs par défaut dans le code)                                          |
| `ORANGE_MONEY_MERCHANT_KEY`, `ORANGE_MONEY_CLIENT_SECRET`, `ORANGE_MONEY_URL_NOTIFICATION`, `ORANGE_MONEY_NOTIFICATION_SECRET`                                                      | `lib/billing/orange-money.ts`                                                                                                                                                                                 | Vercel                                                                                          |
| `ORANGE_MONEY_API_BASE_URL`, `ORANGE_MONEY_PAIEMENT_PATH`, `ORANGE_MONEY_SCHEMA_SIGNATURE`, `ORANGE_MONEY_ENTETE_SIGNATURE`, `ORANGE_MONEY_DIVISEUR_MONTANT`, `ORANGE_MONEY_LANGUE` | `lib/billing/orange-money.ts`                                                                                                                                                                                 | Vercel (facultatives, valeurs par défaut dans le code)                                          |
| `RESEND_API_KEY`                                                                                                                                                                    | `scripts/configurer-resend.mjs`, `.github/workflows/diagnostiquer-resend.yml`                                                                                                                                 | `.env.local` ou secret GitHub pour les outils historiques Resend; plus utilisé par le hook Auth |

Forme des placeholders, à ne jamais remplir dans un document :
`NEXT_PUBLIC_SUPABASE_ANON_KEY=<cle-anonyme-supabase>`,
`SUPABASE_SERVICE_ROLE_KEY=<secret-service-role-supabase>`,
`CRON_SECRET=<secret-aleatoire-32-octets>` (`openssl rand -hex 32`).

### Envoi des e-mails Auth (Supabase Edge Function)

Le transport SMTP Gmail est implémenté et vérifié dans le code. Son workflow
copie les identifiants Gmail des secrets GitHub vers l'Edge Function avant le
déploiement; le hook Auth reste indépendant et n'est activé qu'après un test
d'envoi réussi.

Pour le transport Gmail du hook Auth, ces valeurs doivent être définies dans
**Supabase Dashboard → Edge Functions → Secrets** :

| Secret                    | Usage                                              |
| ------------------------- | -------------------------------------------------- |
| `AUTH_EMAIL_SMTP_USER`    | Compte Google utilisé pour l'authentification SMTP |
| `AUTH_EMAIL_SMTP_PASS`    | Mot de passe d'application Google                  |
| `SEND_EMAIL_HOOK_SECRETS` | Clé Standard Webhooks partagée avec le hook Auth   |

`mgsweb.services@gmail.com` est l'expéditeur commun par défaut; le workflow
utilise les secrets SMTP natifs existants et refuse une cible SMTP inattendue.
Les variables
`AUTH_EMAIL_FROM_FASOMODE`, `AUTH_EMAIL_FROM_ROYALSHOP` et `AUTH_EMAIL_FROM_MGS`
sont des remplacements facultatifs qui exigent des alias vérifiés dans Google.

L'Edge Function `auth-send-email` et le Send Email Hook Auth doivent tous deux
être déployés/configurés avant l'activation. Voir
`docs/EMAIL-AUTH-PERSONNALISE.md`; le fournisseur SMTP natif reste le chemin
actif jusqu'à l'activation du hook. Le script `scripts/configurer-resend.mjs`
et les outils Resend historiques restent distincts et ne configurent pas le
transport SMTP de cette Edge Function. Garder les secrets dans Supabase, jamais
dans le code ou dans Vercel.

### 2.2 Piège à ne pas reproduire

`MGS_LATEST_TEMPLATE_VERSION` figure en ligne active dans `.env.example` mais
**n'est lue par aucun fichier du dépôt**. La version de gabarit attendue est
fixée par la dernière migration et contrôlée par `app/api/health/route.ts`. La
définir dans Vercel n'a aucun effet.

---

## 3. Rotation des secrets

Règle générale : **un secret se tourne côté émetteur, puis côté consommateur, et
la fenêtre entre les deux est une panne assumée**. La réduire, c'est réduire le
délai entre l'émission du nouveau secret et son déploiement sur tous les
consommateurs.

### 3.1 Secret de site client (`MGS_SITE_KEY` / `MGS_SITE_SECRET`)

Ces identifiants sont créés par `scripts/create-site-credential.mjs`. Le secret
n'est affiché **qu'une seule fois**. La base ne conserve que son hash SHA-256
(voir `lib/site-auth.ts`, comparaison en temps constant).

Procédure :

1. Depuis le dépôt plateforme, avec `NEXT_PUBLIC_SUPABASE_URL` et
   `SUPABASE_SERVICE_ROLE_KEY` exportés :
   `NEXT_PUBLIC_SUPABASE_URL=<url-supabase> SUPABASE_SERVICE_ROLE_KEY=<secret-service-role-supabase> npm run site:credential -- "Nom du site"`.
2. Le script crée une nouvelle ligne `site_credentials`, met à jour
   `sites.key_id`, **puis révoque (`revoked_at`) tous les autres identifiants non
   révoqués du même site**.
3. Copier la clé et le secret affichés dans les variables **serveur** du projet
   Vercel du site client (`MGS_SITE_KEY`, `MGS_SITE_SECRET`). Jamais en
   `NEXT_PUBLIC_`.
4. Redéployer le site client.
5. Vérifier avec `scripts/verifier-connexion.mjs --site <chemin> --en-ligne`.

Ce qui casse pendant la fenêtre : dès l'étape 2, l'ancien couple clé/secret est
révoqué. Tout appel du site client vers `/api/v1/*` renvoie alors **401
« Non autorisé »** (`lib/site-auth.ts`), et le client du connecteur
(`lib/agency/client.ts`) transforme ce 401 en `null` silencieux. Conséquence
visible : l'onglet « Mon agence », le bouton flottant, la facturation et le
heartbeat disparaissent du site, **sans message d'erreur**. L'étape 4 les rétablit.

- La rotation d'un site **n'affecte pas les autres** : chaque site a sa propre
  ligne `site_credentials`.
- Le site vitrine appelle `/api/v1/leads`, une route **non authentifiée** : une
  rotation d'identifiant boutique ne coupe pas ses demandes de devis.
- **À vérifier** : le script révoque l'ancien secret dans la même exécution, donc
  une rotation **sans coupure** n'est pas outillée. Elle demanderait d'insérer le
  nouvel identifiant sans révoquer l'ancien, de mettre à jour le client, puis de
  révoquer l'ancien — une intervention manuelle en base, non prévue par le script.

### 3.2 Clé `service_role` Supabase

`SUPABASE_SERVICE_ROLE_KEY` est lue par `lib/supabase-admin.ts` via
`getAdminClient()`. Elle contourne la RLS et ouvre **toutes** les données. Elle
est utilisée par toutes les routes boutique (`/api/v1/*`), par `/api/health`, par
le cron de maintenance et par `app/api/admin/route.ts`.

Procédure :

1. Régénérer la clé dans Supabase (_Project Settings → API_).
2. Mettre à jour `SUPABASE_SERVICE_ROLE_KEY` dans Vercel (environnement
   Production, et les autres si utilisés).
3. Redéployer la plateforme.
4. Mettre à jour `.env.local` pour les scripts locaux.

Ce qui casse pendant la fenêtre : l'ancienne clé est invalide. Toute route qui
appelle `getAdminClient()` renvoie une erreur 500 ou 503 ; `/api/health` tombe en
`hs` ; le cron du lendemain échoue. En pratique, la nouvelle clé n'est active
qu'après le redéploiement de Vercel (étape 3), donc prévoyez la fenêtre.
`scripts/create-site-credential.mjs` échoue aussi tant que `.env.local` n'est pas
à jour.

- **À vérifier** : selon le système de clés du projet Supabase (clés JWT
  historiques ou nouvelles clés API), une période de recouvrement à deux clés
  peut être possible. Sans accès au projet, ce point n'est pas tranché ici.
- Ne pas confondre avec `NEXT_PUBLIC_SUPABASE_ANON_KEY` : celle-ci est publique
  par conception (la RLS la limite) et ne se tourne pas dans l'urgence.

### 3.3 `CRON_SECRET`

Protège `/api/v1/maintenance` (comparaison en temps constant,
`app/api/v1/maintenance/route.ts`). D'après le commentaire de `.env.example`,
Vercel envoie automatiquement ce secret en `Authorization: Bearer <valeur>` pour
la tâche de `vercel.json`.

Procédure : générer une nouvelle valeur (`openssl rand -hex 32`), la saisir dans
Vercel, redéployer. L'ancienne valeur cesse d'être acceptée. Si un appelant
externe utilise ce secret, il casse à ce moment-là.

- **À vérifier** : le fait que Vercel resynchronise le cron sur la valeur définie
  dans le projet est documenté dans `.env.example`, pas vérifiable ici.

### 3.4 Secrets de prestataire de facturation et Resend

`MGS_BILLING_PROVIDER` vaut `aucun` par défaut. Tant que les variables d'un
prestataire sont incomplètes, le prestataire est déclaré **non configuré** et les
paiements sont refusés explicitement (`lib/billing/provider.ts`,
`lib/billing/wave.ts`, `lib/billing/orange-money.ts`).

Procédure : mettre à jour les variables dans Vercel, redéployer. Une rotation
`WAVE_WEBHOOK_SECRET` ou `ORANGE_MONEY_NOTIFICATION_SECRET` désynchronise
temporairement les notifications : l'URL de notification doit être réenregistrée
côté prestataire avec le nouveau secret.

`RESEND_API_KEY` reste réservé au script et au workflow historiques qui
diagnostiquent/configurent Resend; le hook Auth utilise le compte
Gmail configuré dans les secrets Edge Function décrits ci-dessus. Pour tourner
un mot de passe d'application Google, créer le nouveau mot de passe chez Google,
mettre à jour `AUTH_EMAIL_SMTP_PASS` dans Supabase, puis révoquer l'ancien
mot de passe. Les alias doivent rester vérifiés et autorisés dans le compte
Google. Aucun de ces secrets n'est requis par l'application Next.js sur Vercel.

### 3.5 Adresse administrateur (ce n'est pas un secret)

Il n'existe **pas de « clé d'administration »** dans ce dépôt. L'accès au tableau
de bord se fait uniquement par lien envoyé par e-mail, et la seule source de
vérité est `public.platform_admins` (`lib/platform-admin-auth.ts`). Une adresse
absente de ce registre est refusée avant l'envoi du lien. Si le registre est
inaccessible, la connexion échoue fermée avec une erreur temporaire.

Pour ajouter ou retirer un administrateur : utiliser l'onglet « Registre » du
centre de contrôle. Aucune variable d'environnement ne peut accorder un accès.

---

## 4. Vérification après déploiement

### 4.1 La sonde `/api/health`

Fichier : `app/api/health/route.ts`. Route publique, sans authentification.

Ce qu'elle couvre :

- la base Supabase répond (`user_id_par_email`) ;
- les tables attendues du schéma `public` existent `table_manquante` ;
- les 16 tables de `faso_mode` existent ;
- la version de la base est au moins `DERNIERE_MIGRATION_ATTENDUE` ;
- aucun privilège dangereux hors RLS (`mgs_privileges_dangereux`) ;
- la joignabilité et l'activité récente des boutiques, à partir du dernier test
  enregistré.

Ce qu'elle **ne couvre pas** :

- elle ne teste pas l'authentification d'un site (`authenticateSite`) : elle
  n'utilise ni `X-Site-Key` ni secret de site ;
- elle ne dit pas si les variables Vercel sont présentes, ni si un identifiant de
  site est valide ;
- elle ne contacte aucun prestataire de facturation ni Resend ;
- elle est volontairement sans données sensibles : ni adresse, ni clé, ni nom de
  site.

### 4.2 `npm run migrations:verifier` (plateforme)

Fichier : `scripts/verifier-migrations.mjs`. Comparaison **statique** entre la
constante `DERNIERE_MIGRATION_ATTENDUE` et les fichiers de `supabase/migrations/`.
Il ne se connecte pas à la base. Il échoue si la constante ne correspond pas à la
dernière migration livrée, et signale les trous de numérotation sans les corriger.

### 4.3 `scripts/verifier-connexion.mjs` (dépôt connecteur)

Fichier : `mgs-agency-connector/scripts/verifier-connexion.mjs`.

Ce qu'il couvre :

- présence de `MGS_PLATFORM_URL`, `MGS_SITE_KEY`, `MGS_SITE_SECRET` dans le
  `.env.local` du site, sans jamais afficher un secret ;
- rejoue hors réseau le garde SSRF de `lib/agency/client.ts` ;
- compare la copie locale du contrat d'agence à la forme réelle de l'API ;
- vérifie les prérequis de la plateforme (variables, migration, constante de la
  sonde) ;
- en option (`--en-ligne`), appelle réellement la plateforme en **GET seulement**
  et traduit chaque statut HTTP en cause (`401`, `409`, `429`, `503`…).

Ce qu'il **ne couvre pas** :

- il n'écrit rien et ne se connecte jamais directement à Supabase ;
- il ne teste pas les routes en écriture (POST) du connecteur ;
- il ne crée ni ne révoque aucun identifiant ;
- il n'affiche jamais un secret.

### 4.4 Commandes

```bash
# Socle migrations (dépôt plateforme)
npm run migrations:verifier

# Sonde de santé après déploiement
curl -s https://plateforme-mindgraphixsolution.vercel.app/api/health

# Diagnostic d'un site client (dépôt mgs-agency-connector)
node scripts/verifier-connexion.mjs --site ../template-boutique-mgs --en-ligne
```

---

## 5. Points restant à vérifier

Ces points ne sont pas vérifiables depuis le dépôt (pas d'accès Vercel ni
Supabase au moment de la rédaction) :

1. Un changement de variable dans Vercel n'agit qu'après redéploiement.
2. La possibilité d'une rotation `service_role` sans coupure (recouvrement à deux
   clés selon le système de clés Supabase).
3. Une rotation d'identifiant de site sans coupure, qui n'est pas outillée par
   `create-site-credential.mjs`.
4. La resynchronisation automatique du Cron Vercel sur `CRON_SECRET`.
