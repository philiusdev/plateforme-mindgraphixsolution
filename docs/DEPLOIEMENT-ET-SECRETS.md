# Déploiement et rotation des secrets

Ce document décrit comment la console MindGraphixSolution est déployée, quelles
variables elle lit réellement et comment tourner un secret sans casser la
production. Il ne contient **aucune valeur de secret** : les valeurs vivent dans
Vercel, dans GitHub Actions ou dans l'environnement de `mgs-vps`, jamais dans
ce dépôt.

Périmètre : la console Next.js du dépôt `plateforme-mindgraphixsolution`.
L'API métier, l'authentification, la base PostgreSQL et l'envoi des e-mails
vivent dans le dépôt `mgs-vps`.

---

## 1. Ce qui est déployé, et dans quel ordre

| Composant | Où il vit | Comment il est déployé |
| --- | --- | --- |
| Console Next.js (App Router, routes `/api/*`) | Vercel | dépôt relié à GitHub, déploiement sur `master` |
| API MGS (`mgs-vps`) : métier, auth, admin | VPS, derrière Caddy | dépôt `mgs-vps`, Docker Compose |
| Base PostgreSQL | VPS `mgs-vps` | migrations du dépôt `mgs-vps` |
| Tâches planifiées `/api/v1/maintenance` et `/api/v1/billing/renouvellement` | Vercel Cron (`vercel.json`) | déclarées dans `vercel.json` |
| Identifiants par site (`MGS_SITE_KEY` / `MGS_SITE_SECRET`) | base `mgs-vps` | rotation depuis la console, relayée vers `mgs-vps` |

Ordre recommandé :

1. **Vérifier l'API MGS** : `GET https://api.45-15-41-13.sslip.io/health`
   répond `ok: true` avec `base: "up"`.
2. **Déployer la console** : `push` sur `master` (ou redéploiement manuel
   depuis Vercel) après avoir défini les variables Vercel nécessaires.
3. **Vérifier la sonde** :
   `GET https://plateforme-mindgraphixsolution.vercel.app/api/health`.
4. **Vérifier un site client** avec `scripts/verifier-connexion.mjs` du dépôt
   `mgs-agency-connector` (voir §4.3).

---

## 2. Variables d'environnement

- **Vercel** → *Project → Settings → Environment Variables* : variables lues par
  la console au runtime. Une modification ne prend effet qu'au **prochain
  déploiement**.
- **GitHub Actions** → *Settings → Secrets and variables → Actions* :
  `CRON_SECRET` (surveillance des sites suspendus) et
  `MGS_SITE_RUNNER_HMAC_SECRET` (site runner), ainsi que la variable
  `MGS_SITE_RUNNER_BASE_URL`. `MGS_PLATFORM_URL` est optionnelle.
- **VPS `mgs-vps`** : `/srv/mgs/infra/.env` porte les secrets de l'API, de la
  base PostgreSQL et de l'envoi des e-mails (Brevo). Ils ne sont pas recopiés
  dans Vercel.
- **`.env.local`** ne sert qu'au développement local et aux scripts locaux. Il
  est ignoré par Git.

### 2.1 Inventaire vérifié dans le code

`.env.example` liste les variables de la console avec leur explication, et
`lib/secret-inventory.ts` recense celles affichées dans l'écran « Sécurité ».
L'inventaire n'expose que le nom, la catégorie et la présence, jamais la valeur.

Variables principales de la console :

- `MGS_API_URL` : origine de l'API MGS (par défaut l'API publique en
  production, `http://localhost:4000` en développement) ;
- `MGS_ACTIVITE_SECRET` : secret HMAC de la preuve d'activité de la session
  administrateur (32 octets aléatoires minimum) ;
- `CRON_SECRET` : secret des routes planifiées et de la surveillance ;
- variables de facturation (`MGS_BILLING_PROVIDER`, `WAVE_*`,
  `ORANGE_MONEY_*`), d'intégration GitHub/Vercel, du site runner et de
  l'assistant IA.

Aucune clé Supabase, Resend, SMTP ou Brevo n'est lue par la console.

`MGS_LATEST_TEMPLATE_VERSION` figure dans `.env.example` à titre documentaire :
elle n'est lue par aucun fichier du dépôt et n'a aucun effet dans Vercel.

### 2.2 Envoi des e-mails

Les courriels transactionnels passent par l'API MGS (`mgs-vps`), configurée
avec Brevo côté serveur. Aucun secret d'envoi n'est stocké dans ce dépôt ni dans
Vercel.

---

## 3. Rotation des secrets

Règle générale : **un secret se tourne côté émetteur, puis côté consommateur, et
la fenêtre entre les deux est une panne assumée**.

### 3.1 Identifiants d'un site client (`MGS_SITE_KEY` / `MGS_SITE_SECRET`)

La rotation part de la console : `POST /api/admin/sites/credential` relaie vers
`mgs-vps` (`POST /v1/admin/sites/credential`). L'API exige les permissions
`sites.credentials.manage` et `secrets.manage` ainsi qu'une session ouverte
depuis moins de 10 minutes, révoque l'ancienne paire et ne conserve que
l'empreinte SHA-256 du secret.

Procédure :

1. Lancer la rotation depuis la console, sur la fiche du site.
2. Copier la clé et le secret affichés **une seule fois** dans les variables
   **serveur** du projet Vercel du site client (`MGS_SITE_KEY`,
   `MGS_SITE_SECRET`). Jamais en `NEXT_PUBLIC_`.
3. Redéployer le site client.
4. Vérifier avec `scripts/verifier-connexion.mjs --site <chemin> --en-ligne`.

Ce qui casse pendant la fenêtre : dès la rotation, l'ancien couple est refusé.
Tout appel du site client vers `/api/v1/*` renvoie **401 « Non autorisé »** et
les fonctions d'agence, de facturation et de heartbeat disparaissent du site
sans message d'erreur. Un site n'affecte pas les autres sites ; la rotation ne
prévoit pas de période de recouvrement à deux identifiants.

### 3.2 `MGS_ACTIVITE_SECRET`

Signe et valide le cookie d'activité de la session administrateur. Sans lui, la
console échoue fermée et aucune preuve d'activité n'est créée ou acceptée.

Procédure : générer une nouvelle valeur (`openssl rand -hex 32`), la saisir dans
Vercel (Production), puis redéployer. Les sessions administrateur en cours
deviennent invalides et doivent se reconnecter.

### 3.3 `CRON_SECRET`

Protège `/api/v1/maintenance` et `/api/internal/site-suspendus` (comparaison en
temps constant). Le workflow GitHub `surveillance-suspendus.yml` l'envoie en
`Authorization: Bearer <valeur>` ; Vercel l'envoie au cron de maintenance.

Procédure : générer une nouvelle valeur (`openssl rand -hex 32`), la mettre à
jour dans Vercel **et** dans le secret GitHub Actions `CRON_SECRET`, puis
redéployer la console. Tant que les deux côtés n'ont pas la même valeur, la
surveillance des sites suspendus échoue en HTTP 401.

### 3.4 Secrets de prestataire de facturation

`MGS_BILLING_PROVIDER` vaut `aucun` par défaut. Tant que les variables d'un
prestataire sont incomplètes, le prestataire est déclaré **non configuré** et les
paiements sont refusés explicitement (`lib/billing/provider.ts`,
`lib/billing/wave.ts`, `lib/billing/orange-money.ts`).

Procédure : mettre à jour les variables dans Vercel, redéployer. Une rotation
`WAVE_WEBHOOK_SECRET` ou `ORANGE_MONEY_NOTIFICATION_SECRET` désynchronise
temporairement les notifications : l'URL de notification doit être réenregistrée
côté prestataire avec le nouveau secret.

### 3.5 Adresse administrateur (ce n'est pas un secret)

Il n'existe **pas de « clé d'administration »** dans ce dépôt. L'accès au tableau
de bord se fait uniquement par lien envoyé par e-mail, et la source de vérité est
le registre des administrateurs porté par `mgs-vps`. Une adresse absente du
registre est refusée avant l'envoi du lien ; si le registre est inaccessible, la
connexion échoue fermée avec une erreur temporaire.

Pour ajouter ou retirer un administrateur : utiliser l'onglet « Registre » du
centre de contrôle. Aucune variable d'environnement ne peut accorder un accès.

---

## 4. Vérification après déploiement

### 4.1 La sonde `/api/health`

Fichier : `app/api/health/route.ts`. Route publique, sans authentification.

Ce qu'elle couvre :

- l'API `mgs-vps` répond (`GET /health` : disponibilité et état de la base) ;
- avec une session administrateur, les sites actifs sont lus sur
  `/v1/admin` de `mgs-vps`, puis sondés en HTTP direct ;
- sans session, la sonde le dit explicitement (`sites: null`, vérification en
  sévérité `information`) au lieu d'inventer des compteurs.

Ce qu'elle **ne couvre pas** :

- elle ne teste pas l'authentification d'un site (`X-Site-Key`) ni la validité
  d'un identifiant de site ;
- elle ne dit pas si les variables Vercel sont présentes ;
- elle ne contacte aucun prestataire de facturation ;
- elle est volontairement sans données sensibles : ni adresse, ni clé, ni nom de
  site.

### 4.2 `npm run migrations:verifier`

Fichier : `scripts/verifier-migrations.mjs`. Le dossier `supabase/` a été retiré
du dépôt : le script vérifie que la sonde n'attend plus de migration livrée ici
et sort sans erreur. Le schéma de vérité est celui du dépôt `mgs-vps`.

### 4.3 `scripts/verifier-connexion.mjs` (dépôt connecteur)

Fichier : `mgs-agency-connector/scripts/verifier-connexion.mjs`. Il vérifie la
présence de `MGS_PLATFORM_URL`, `MGS_SITE_KEY`, `MGS_SITE_SECRET` sans afficher
de secret, rejoue le garde SSRF, compare le contrat d'agence et peut appeler la
plateforme en **GET seulement** (`--en-ligne`). Il n'écrit rien et ne contacte
jamais directement la base.

### 4.4 Commandes

```bash
# Vérification statique du dépôt
npm run migrations:verifier

# Sonde de santé après déploiement
curl -s https://plateforme-mindgraphixsolution.vercel.app/api/health

# Diagnostic d'un site client (dépôt mgs-agency-connector)
node scripts/verifier-connexion.mjs --site ../template-boutique-mgs --en-ligne
```

---

## 5. Points restant à vérifier

1. Un changement de variable dans Vercel n'agit qu'après redéploiement.
2. La rotation d'un identifiant de site révoque immédiatement l'ancien couple :
   une rotation sans coupure n'est pas outillée.
3. La resynchronisation automatique du Cron Vercel sur `CRON_SECRET` n'est pas
   vérifiable depuis ce dépôt.
4. La rotation de `MGS_ACTIVITE_SECRET` force la reconnexion des administrateurs.
