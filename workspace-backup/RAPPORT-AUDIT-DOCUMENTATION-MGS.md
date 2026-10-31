# Audit documentaire MGS — 4 dépôts

**Périmètre :** `mgs-agency-connector`, `template-boutique-mgs`, `site-vitrine-mindgraphixsolution`, `plateforme-mindgraphixsolution`
**Nature :** lecture seule. Aucun fichier de dépôt n'a été modifié.
**Méthode :** chaque affirmation documentaire a été confrontée au code exécutable, aux migrations Supabase et aux copies croisées des fichiers partagés.

> **Réserve de méthode.** L'état réel des secrets n'a pas été vérifié : les fichiers `.env.local` n'ont pas été ouverts (interdiction explicite) et aucun accès Vercel n'était disponible. Le rapport distingue donc systématiquement *« documenté »*, *« lu par le code »* et *« valeur au runtime non vérifiable »*.

---

## 0. Suite donnée — ce rapport est un instantané, pas un état courant

Ce document décrit l'état des quatre dépôts **au moment de l'audit**. Il a servi
de liste de corrections, et les 19 points (F1 à F11, M1 à M8) ont depuis été
corrigés dans les dépôt concernés. Les citations ci-dessous — numéros de ligne,
volumes de lignes, identifiants de migration — restent donc **ce que l'audit a
constaté**, pas ce que le code dit aujourd'hui. Trois d'entre elles sont
explicitement périmées et sont signalées ici plutôt que réécrites, pour qu'une
relecture ne les reprenne pas pour des faits :

| Ce que l'audit a constaté | État réel depuis |
|---|---|
| §3.6 **F8** : `.env.example:17` porte une ligne active `MGS_LATEST_TEMPLATE_VERSION=` | **Corrigé.** La ligne est commentée, avec la raison : la variable n'est lue par personne. |
| §1 « Points BIEN » : « Migration attendue `202609290017` », « 22 migrations » | **Périmé.** 27 migrations, dernière = `202610020002`, alignée sur la sonde. |
| §1 « Points BIEN » : `admin-agency-config.tsx` fait 1415 lignes, `admin-dashboard.tsx:583` | **Périmé.** La console a été refaite : `admin-dashboard.tsx` est passée de 1 475 lignes à ~750, découpée en `components/admin/`, avec `components/ui/` comme primitives partagées. |

Travaux postérieurs à cet audit, conduits sur `plateforme-mindgraphixsolution`
seul : passage à l'échelle de la console (index trigrammes, mesures en une
requête, cache des identités qui supprime le N+1, pagination et tri partout,
écritures transactionnelles pour factures et offres), contrôle d'accès à trois
niveaux, journal d'administration, registre des comptes, recherche globale.

Deux réserves du rapport restent **ouvertes**, et ne sont pas des oublis :

- **Les migrations ne sont pas appliquées.** Les cinq migrations livrées ne le
  sont pas sur la base commune : l'appliquer demande le secret de connexion,
  qui n'a pas été lu. `app/api/health` le dit explicitement tant que ce n'est
  pas fait. C'est le seul travail restant de cette étape.
- **Le déploiement Vercel n'a pas été vérifié**, faute d'accès. Le nombre de
  crons a été aligné sur ce que l'offre gratuite exécute réellement, mais rien
  n'a été déployé.

---

## 1. Tableau de synthèse

| # | Fichier | Ligne | Affirmation | Verdict | Preuve |
|---|---------|-------|-----------|---------|--------|
| F1 | `mgs-agency-connector/INSTALLATION-CONNECTEUR.md` | 302 | `POST /api/v1/tickets` = « demande d'amélioration du commerçant » | **FAUX** | Aucun appelant dans les 4 dépôts. Le connecteur appelle `POST /api/v1/agency/requests` |
| F2 | `INSTALLATION-CONNECTEUR.md` | 253 | « Domaine expire dans moins de 30 jours → bandeau d'alerte de renouvellement » | **FAUX** | `AgencyBillingBanner.tsx:19-21` : « RIEN DU DOMAINE » ; `app/api/v1/billing/route.ts:36` renvoie `domain: null` |
| F3 | `INSTALLATION-CONNECTEUR.md` | 300 | `/api/v1/billing` = « Abonnement, factures impayées, **expiration du domaine** » | **FAUX** | Idem F2 |
| F4 | `INSTALLATION-CONNECTEUR.md` | 251 | « Aucune facture impayée, domaine OK » → « Tout est à jour ✓ » | **FAUX** | `AgencyBillingBanner.tsx:64` : `if (impayees.length === 0) return null;` — aucun texte n'est rendu |
| F5 | `INSTALLATION-CONNECTEUR.md` | 77 | « `heartbeat/route.ts` est le **seul** fichier qui dépend de votre auth » | **FAUX** | `app/api/agency/_interne/securite.ts` importe `@/lib/supabase/server`, interroge `public.profiles` + `ROLES_ADMINISTRATION`, et sert `heartbeat`, `request`, `requests`, `revalidate` |
| F6 | `INSTALLATION-CONNECTEUR.md` | §5 | « cache de 5 min » | **FAUX** | `lib/agency/client.ts` : `MGS_CACHE_REVALIDATE_S`, défaut **60 s**, plafond **300 s** |
| F7 | `template-boutique-mgs/.env.example` | 60 | Clé de site délivrée « `npm run site:credential` **ou depuis l'administration** » | **FAUX** | Aucun écran de création de credential dans la plateforme ; seul `scripts/create-site-credential.mjs` existe |
| F8 | `plateforme-mindgraphixsolution/.env.example` | 17 | `MGS_LATEST_TEMPLATE_VERSION=` (ligne active) | **FAUX** | Variable jamais lue par le code de la plateforme |
| F9 | `site-vitrine-mindgraphixsolution/.env.example` | 129 | `RESEND_DOMAIN` (ligne commentée) + README §Email l.273 | **OBSOLÈTE** | Jamais lue ; le domaine est porté par `RESEND_API_KEY` / configuration Send |
| F10 | `plateforme-mindgraphixsolution/docs/ETAT-DU-PROJET.md` | §4 | « Le contrat partagé n'est pas encore recopié dans le connecteur » | **OBSOLÈTE** | Copie **verbatim** présente dans les 3 dépôts clients (bandeau de 21 lignes + original identique au caractère près) |
| F11 | `mgs-agency-connector/docs/DIAGNOSTIC-CONNEXION.md` | multiples | Diagnostic d'état du projet | **OBSOLÈTE** | 8 affirmations infirmées, voir §3.11 |
| M1 | `template-boutique-mgs/.env.example`, `site-vitrine-mindgraphixsolution/.env.example` | — | `MGS_AGENCY_REQUIRER_SESSION` | **MANQUANT** | Lue par le code dans les deux dépôts, absente des deux `.env.example` |
| M2 | `INSTALLATION-CONNECTEUR.md` | §5 | Procédure de montage du bouton | **MANQUANT** | Le point de montage réel est `app/admin/page.tsx` + `chargerEspaceAgenceAdmin()` (qui **n'existe pas** dans le connecteur), sous garde `profiles.role` |
| M3 | `INSTALLATION-CONNECTEUR.md` | §4 | Prérequis d'intégration | **MANQUANT** | Jamais dit que `_interne/securite.ts` exige que le site fournisse `createClient()` **et** une table `public.profiles` |
| M4 | Plateforme | — | Architecture multi-schéma (`royal_shop`, `faso_mode`) | **MANQUANT** | Aucun document dédié ; information dispersée sur 4 fichiers |
| M5 | Tous | — | Déploiement Vercel + rotation des secrets | **MANQUANT** | Aucune occurrence |
| M6 | `INSTALLATION-CONNECTEUR.md` | — | Migration d'un site déjà branché vers l'architecture admin | **MANQUANT** | Le README vitrine explique le *pourquoi*, aucune procédure de *migration* |
| M7 | `mgs-agency-connector` | — | `scripts/verifier-connexion.mjs`, `docs/DIAGNOSTIC-CONNEXION.md` | **MANQUANT** | Référencés **uniquement à l'intérieur du diagnostic lui-même** ; absents du README et du guide |
| M8 | `template-boutique-mgs/AGENTS.md` | 1 | Convention de code projet | **MANQUANT** | Boilerplate Next.js anglais régénéré par `next dev` ; aucun `AGENTS.md` équivalent dans les 3 autres dépôts |

### Points **BIEN** — lesSoupçons de la demande sont infirmés

| Soupçon de la demande | Verdict réel | Preuve |
|---|---|---|
| `loadAgencySpace(): Promise<AgencySpace \| null>` obsolète | **BIEN** | `lib/agency/space.ts` — signature exacte |
| `<AgencyPanel space={agencySpace} requesterEmail={email} />` obsolète | **BIEN** | La prop `requesterEmail` existe (`AgencyPanel.tsx:…`) et `admin-dashboard.tsx:583` écrit exactement cette ligne |
| « Le template a `templates/agency/` mais pas `lib/agency/` » | **BIEN** | `template-boutique-mgs/lib/agency/contrat-partage.ts` existe |
| Divergence `MGS_AGENCY_ROLE_REQUIS` encore présente | **BIEN** | Les 3 implémentations de `_interne/securite.ts` lisent bien `public.profiles` + `ROLES_ADMINISTRATION` |
| La vitrine documente mal le retrait de `MGS_AGENCY_ROLE_REQUIS` | **BIEN** | `site-vitrine-mindgraphixsolution/README.md` le documente correctement |
| La migration `phone` n'existe pas | **BIEN** | `202609290005_leads_phone.sql` + contrainte `leads_phone_format` + route leads qui valide `phone` |
| Il faut une variable d'environnement pour WhatsApp | **BIEN** | Aucune ; le numéro est un littéral |
| `admin-agency-config.tsx` fait « plus de 1400 lignes » | **BIEN** | 1415 lignes |
| Migration attendue `202609290017` | **BIEN** | 22 migrations, dernière = `202609290017`, alignée sur `app/api/health/route.ts` |
| « Désactivation du bouton flottant depuis l'administration » | **BIEN** | Toggle réel : `admin-agency-config.tsx:303` + `app/api/admin/agency/config/route.ts` |
| Le bouton flottant fuit dans le HTML public | **BIEN (corrigé)** | Les layouts racine ne montent plus rien ; la fuite est décrite et refermée dans `layout.tsx` |

---

## 2. Inventaire exhaustif des variables d'environnement

Méthode : parcours de tous les fichiers `.ts/.tsx/.mjs/.js` des 4 dépôts (hors `node_modules`, `.next`, `.expo`, `.dist`), extraction de `process.env.X`, `process.env["X"]` **et** des noms passés en littéral aux helpers dynamiques. Les fichiers `.env.local` n'ont pas été ouverts.

### 2.1 `mgs-agency-connector` — 19 fichiers source

| Variable | `.env.example` | Lue par le code | Verdict |
|---|---|---|---|
| `MGS_PLATFORM_URL` | l.16 active | oui | **BIEN** |
| `MGS_SITE_KEY` | l.21 active | oui | **BIEN** |
| `MGS_SITE_SECRET` | l.22 active | oui | **BIEN** |
| `MGS_TEMPLATE_VERSION` | l.27 active | oui | **BIEN** |
| `MGS_CACHE_REVALIDATE_S` | l.33 active | oui | **BIEN** |
| `MGS_WEBSITE_URL` | l.40 active | oui | **BIEN** |
| `MGS_AGENCY_NAME` | l.45 active | oui | **BIEN** |
| `MGS_AGENCY_WHATSAPP` | l.46 active | oui | **BIEN** |
| `MGS_AGENCY_EMAIL` | l.47 active | oui | **BIEN** |
| `MGS_AGENCY_REQUIRER_SESSION` | l.54 active | oui | **BIEN** |
| `NEXT_PUBLIC_SUPABASE_URL` | l.57 active | **non** | **TROMPEUR** — lue par le *site*, pas par le connecteur |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | l.58 active | **non** | **TROMPEUR** — idem |
| `NO_COLOR` | absente | oui (script `verifier-connexion.mjs`) | **MANQUANT (mineur)** |

> Les deux `NEXT_PUBLIC_SUPABASE_*` sont listées dans le `.env.example` du connecteur alors que le connecteur ne lit pas Supabase : c'est `app/api/agency/_interne/securite.ts` qui appelle `createClient()`, fonction que **le site** doit fournir. Le guide d'installation ne le dit pas (cf. M3).

### 2.2 `template-boutique-mgs` — 72 fichiers source

| Variable | `.env.example` | Lue | Verdict |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | l.28 | oui | **BIEN** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | l.29 | oui | **BIEN** |
| `SUPABASE_SERVICE_ROLE_KEY` | l.37 | oui | **BIEN** |
| `NEXT_PUBLIC_DEMO_MODE` | l.44 | oui | **BIEN** |
| `TRUSTED_AUTH_RATE_LIMIT_IP_HEADER` | l.51 | oui | **BIEN** |
| `MGS_PLATFORM_URL` | l.76 | oui | **BIEN** |
| `MGS_SITE_KEY` | l.82 | oui | **BIEN** |
| `MGS_SITE_SECRET` | l.90 | oui | **BIEN** |
| `MGS_WEBSITE_URL` | l.94 | oui | **BIEN** |
| `MGS_AGENCY_NAME` | l.101 | oui | **BIEN** |
| `MGS_AGENCY_WHATSAPP` | l.102 | oui | **BIEN** |
| `MGS_AGENCY_EMAIL` | l.103 | oui | **BIEN** |
| `MGS_CACHE_REVALIDATE_S` | l.111 | oui | **BIEN** |
| `MGS_TEMPLATE_VERSION` | l.115 | oui | **BIEN** |
| **`MGS_AGENCY_REQUIRER_SESSION`** | **absente** | **oui** | **MANQUANT (M1)** |
| *(clé de site « depuis l'administration »)* | l.60 | — | **FAUX (F7)** |

### 2.3 `site-vitrine-mindgraphixsolution` — 59 fichiers source

| Variable | `.env.example` | Lue | Verdict |
|---|---|---|---|
| `MGS_PLATFORM_URL` | l.29 | oui | **BIEN** |
| `MGS_SITE_KEY` | l.34 | oui | **BIEN** |
| `MGS_SITE_SECRET` | l.35 | oui | **BIEN** |
| `MGS_TEMPLATE_VERSION` | l.38 | oui | **BIEN** |
| `MGS_CACHE_REVALIDATE_S` | l.45 commentée | oui | **BIEN** |
| `MGS_AGENCY_NAME` | l.58 | oui | **BIEN** |
| `MGS_AGENCY_WHATSAPP` | l.59 | oui | **BIEN** |
| `MGS_AGENCY_EMAIL` | l.60 | oui | **BIEN** |
| `MGS_WEBSITE_URL` | l.64 | oui | **BIEN** |
| `NEXT_PUBLIC_SUPABASE_URL` | l.91 | oui | **BIEN** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | l.92 | oui | **BIEN** |
| `MGS_EMAIL_PROVIDER` | l.108 commentée | oui | **BIEN** |
| `MGS_EMAIL_LINKS_DIRECTS` | l.114 commentée | oui | **BIEN** |
| `SUPABASE_SERVICE_ROLE_KEY` | l.119 commentée | oui | **BIEN** |
| `RESEND_API_KEY` | l.128 commentée | oui | **BIEN** |
| **`RESEND_DOMAIN`** | l.129 commentée | **non** | **OBSOLÈTE (F9)** |
| `RESEND_ADMIN_EMAIL` | l.130 commentée | oui | **BIEN** |
| **`MGS_AGENCY_REQUIRER_SESSION`** | **absente** | **oui** | **MANQUANT (M1)** |

### 2.4 `plateforme-mindgraphixsolution` — 48 fichiers source

| Variable | `.env.example` | Lue | Verdict |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | l.3 | oui | **BIEN** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | l.4 | oui | **BIEN** |
| `SUPABASE_SERVICE_ROLE_KEY` | l.8 | oui | **BIEN** |
| `MGS_ADMIN_EMAIL` | l.13 | oui | **BIEN** |
| **`MGS_LATEST_TEMPLATE_VERSION`** | l.17 active | **non** | **FAUX (F8)** |
| `CRON_SECRET` | l.23 | oui | **BIEN** |
| `MGS_BILLING_PROVIDER` | l.30 | oui | **BIEN** |
| `WAVE_API_KEY` | l.49 | oui (dynamique) | **BIEN** |
| `WAVE_WEBHOOK_SECRET` | l.50 | oui (dynamique) | **BIEN** |
| `WAVE_API_BASE_URL` | l.41 commentée | oui (dynamique) | **BIEN** |
| `WAVE_CHECKOUT_PATH` | l.42 commentée | oui (dynamique) | **BIEN** |
| `WAVE_DIVISEUR_MONTANT` | l.43 commentée | oui (dynamique) | **BIEN** |
| `WAVE_DELAI_MS` | l.48 commentée | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_MERCHANT_KEY` | l.71 | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_CLIENT_SECRET` | l.72 | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_URL_NOTIFICATION` | l.73 | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_NOTIFICATION_SECRET` | l.74 | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_API_BASE_URL` | l.63 commentée | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_PAIEMENT_PATH` | l.64 commentée | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_SCHEMA_SIGNATURE` | l.65 commentée | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_ENTETE_SIGNATURE` | l.68 commentée | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_DIVISEUR_MONTANT` | l.69 commentée | oui (dynamique) | **BIEN** |
| `ORANGE_MONEY_LANGUE` | l.70 commentée | oui (dynamique) | **BIEN** |
| `RESEND_API_KEY` | l.87 | oui | **BIEN** |

> **Piège méthodologique :** les variables Wave et Orange Money sont lues par `process.env[nom]` dans les Providers de facturation. Une recherche par motif littéral conclurait à tort qu'elles ne sont jamais lues. Elles le sont.

**Bilan inventaire :** 68 couples (dépôt, variable). **2** documentées et jamais lues, **2** lues et jamais documentées, **2** listées dans un dépôt qui ne les lit pas. Les 10 variables Wave/Orange Money sont correctement inventoriées.

---

## 3. Documentation fausse ou obsolète — citations et corrections

### 3.1 F1 — `INSTALLATION-CONNECTEUR.md:302`, endpoint inexistant

**Doc :**
```
| `/api/v1/tickets` | POST | Demande d'amélioration du commerçant |
```
**Code :** aucune route `/api/v1/tickets` n'est appelée dans les quatre dépôts. Les trois seuls appels du client d'agence sont :
- `POST /api/v1/agency/requests` (`components/agency/AgencyPanel.tsx`)
- `GET  /api/v1/agency/requests` (`lib/agency/client.ts`)
- `POST /api/v1/heartbeat`

**Remplacement :** remplacer la ligne par
```
| `/api/v1/agency/requests` | POST, GET | Demande d'amélioration et historique des demandes du commerçant |
```

### 3.2 F2, F3, F4 — `INSTALLATION-CONNECTEUR.md:251-253, 300`, une bannière qui n'existe pas

**Doc :**
```
251 | Aucune facture impayée, domaine OK | « Tout est à jour ✓ » |
252 | Facture impayée | Bandeau d'alerte + bouton « Voir et payer » |
253 | Domaine expire dans moins de 30 jours | Bandeau d'alerte de renouvellement |
...
300 | `/api/v1/billing` | GET | Abonnement, factures impayées, expiration du domaine |
```
**Code :** `components/agency/AgencyBillingBanner.tsx`
- l.19-21 : « **RIEN DU DOMAINE.** La route renvoie un `domain` qui vaut toujours `null`, aucune migration ne portant de colonne d'expiration de domaine. »
- l.57 : `if (!billing || typeof billing !== "object") return null;`
- l.59 : `if (billing.billing_available !== true) return null;`
- l.64 : `if (impayees.length === 0) return null;`

`plateforme-mindgraphixsolution/app/api/v1/billing/route.ts:36` renvoie `domain: null`.

**Remplacement des lignes 249-253 :**
```
| Aucune facture impayée | Aucun bandeau — c'est le comportement voulu |
| Facture impayée | Bandeau « N facture(s) en attente — montant » + bouton « Voir et payer » |
| Domaine | Jamais affiché : l'espace ne porte pas d'expiration de domaine |
```
et ligne 300 :
```
| `/api/v1/billing` | GET | Factures impayées, deures et moyen de paiement. Hors contrat partagé : `domain` vaut toujours `null` |
```

### 3.3 F5 — `INSTALLATION-CONNECTEUR.md:77`, le seul vrai verrou d'intégration est mal décrit

**Doc :**
> `heartbeat/route.ts` est le seul fichier qui dépend de votre auth.

**Code :** `app/api/agency/_interne/securite.ts` est le point d'entrée commun des quatre routes d'agence. Il importe `@/lib/supabase/server`, appelle `createClient()` du site, lit `public.profiles` et compare le rôle à `ROLES_ADMINISTRATION`. `heartbeat`, `request`, `requests` et `revalidate` en dépendent tous.

**Remplacement :**
> `app/api/agency/_interne/securite.ts` est le seul fichier qui dépend de votre auth : c'est là que se trouve `createClient()`, la lecture de `public.profiles` et le contrôle du rôle. Les quatre routes (`heartbeat`, `request`, `requests`, `revalidate`) en dépendent toutes. C'est aussi le seul fichier du connecteur qui impose quelque chose à la base de données du site.

### 3.4 F6 — `INSTALLATION-CONNECTEUR.md` §5, cache de 5 minutes

**Doc :** « cache de 5 min ».
**Code :** `lib/agency/client.ts` lit `MGS_CACHE_REVALIDATE_S`, défaut **60 s**, borné à **300 s**.

**Remplacement :**
> Les lectures de l'espace d'agence sont mises en cache côté serveur pendant `MGS_CACHE_REVALIDATE_S` secondes (60 s par défaut, 300 s maximum). Passé ce délai, l'appel suivant récupère l'état réel auprès de la plateforme.

### 3.5 F7 — `template-boutique-mgs/.env.example:60`

**Doc :**
```
# La cle et le secret sont delivres par la plateforme pour CE site
# (`npm run site:credential` dans le depot plateforme, ou depuis l'administration).
```
**Code :** la plateforme n'expose aucun écran de création de credential. `app/api/admin/route.ts:189` et `components/admin-dashboard.tsx:19` se contentent d'**afficher** `key_id`. Le seul chemin de création est `plateforme-mindgraphixsolution/scripts/create-site-credential.mjs` (commande `npm run site:credential`), qui crée/réutilise le tenant, crée/réutilise le site et les identifiants, et révoque l'ancien secret en cas de régénération.

**Remplacement :**
```
# La cle et le secret sont delivres par la plateforme pour CE site, uniquement par
# le script de la plateforme : `npm run site:credential` depuis le depot
# plateforme. Il n'existe pas d'ecran d'administration pour les creer ; le tableau
# de bord n'affiche que le `key_id` deja attribue.
```

> À noter : la ligne 107 du **même fichier** (« une désactivation du bouton flottant depuis l'administration ») est **exacte** — le toggle existe (`admin-agency-config.tsx:303`). Une ligne fausse et une ligne vraie à 47 lignes d'écart, dans le même fichier : c'est ce qui rend ce `.env.example` difficile à faire confiance.

### 3.6 F8 — `plateforme-mindgraphixsolution/.env.example:17`

**Doc :** `MGS_LATEST_TEMPLATE_VERSION=` en ligne active.
**Code :** aucun `process.env.MGS_LATEST_TEMPLATE_VERSION` dans la plateforme. La version attendue est figée par la migration `202609290017` et contrôlée par `app/api/health/route.ts`.

**Remplacement :** supprimer la ligne, ou la remplacer par :
```
# Cette variable n'est PAS lue par la plateforme. La version de gabarit attendue
# est figee par la migration 202609290017 et verifiee par /api/health. La definir
# ici n'a aucun effet et donne l'illusion qu'elle pilote la mise a jour.
```

### 3.7 F9 — `site-vitrine-mindgraphixsolution/.env.example:129` et README §Email

**Doc :** `# RESEND_DOMAIN=` + mention dans le README comme variable d'email attendue.
**Code :** `RESEND_DOMAIN` n'est lue nulle part dans la vitrine.

**Remplacement :** supprimer la ligne du `.env.example` et la retirer du README.

### 3.8 F10 — `plateforme-mindgraphixsolution/docs/ETAT-DU-PROJET.md` §4

**Doc :** « La copie n'a pas encore été refaite depuis la consolidation » / le contrat partagé n'est pas recopié dans le connecteur.
**Code :** `mgs-agency-connector/lib/agency/contrat-partage.ts` = bandeau de 21 lignes + `agency-shared-contract.ts` **au caractère près**. Vérifié par `diff <(tail -n +22 contrat-partage.ts) ../plateforme-mindgraphixsolution/lib/agency-shared-contract.ts` → identique. Même état dans les deux autres dépôts clients. Le bandeau de 21 lignes documente lui-même la commande de recopie.

**Remplacement :**
> Le contrat partagé est recopié verbatim dans les trois dépôts clients (`lib/agency/contrat-partage.ts`). Chaque copie porte un bandeau de 21 lignes décrivant la procédure de recopie et de vérification ; le reste du fichier est l'original au caractère près. Écart constaté : 0.

### 3.9 F11 — `mgs-agency-connector/docs/DIAGNOSTIC-CONNEXION.md`

Document le plus trompeur du périmètre : il décrit un état du projet qui n'existe plus.

| Ligne(s) | Affirmation | Réalité |
|---|---|---|
| §2 | « le template et la vitrine divergent sur le connecteur » | `lib/agency`, `components/agency`, `components/agency.css`, `app/api/agency` sont **identiques** dans les 3 dépôts (seul `app/api/health/route.ts` diffère) |
| §3 | « le template n'a pas `lib/agency/contrat-partage.ts` » | le fichier existe dans les 3 dépôts |
| §4 | cache 300 s, ancien code de `space.ts` | `MGS_CACHE_REVALIDATE_S`, défaut 60 s |
| §5 | « la vitrine n'a ni `lib/agency/` ni `components/agency/` » | les deux existent |
| §6 | « `purgerCacheAgence()` n'est jamais appelé » | appelé dans `request/route.ts` **et** `revalidate/route.ts` |
| §7 | migration attendue `202609290014` | `202609290017`, alignée sur `app/api/health/route.ts` |
| tableau §1 | statut « inconnu — aggravé par le cache 300 s » | le test existe et passe |
| — | faute `iltraduit` (l. ~380) | coquille |

**Remplacement recommandé :** réécrire entièrement le document à partir de l'état actuel, ou le remplacer par un lien vers `/api/health` (`verifier-connexion.mjs` couvre déjà le reste). En l'état, il induit en erreur sur **8 points** un technicien censé diagnostiquer une panne de connexion.

### 3.10 M1 — `MGS_AGENCY_REQUIRER_SESSION` absente de deux `.env.example`

**Code :** lue dans `template-boutique-mgs` et `site-vitrine-mindgraphixsolution`.
**Doc :** présente uniquement dans `mgs-agency-connector/.env.example:54`.

**Correction :** ajouter dans les deux `.env.example`, à côté de `MGS_AGENCY_EMAIL` :
```
# Exiger une session Supabase valide sur le site pour lire l'espace d'agence.
# Replis du connecteur, a garder aligne entre les quatre depots.
MGS_AGENCY_REQUIRER_SESSION=1
```

---

## 4. Documentation manquante

### M2 — Le point de montage réel n'est documenté nulle part côté connecteur

Le guide d'installation décrit un montage dans une page de tableau de bord, mais l'architecture réelle est :

| Dépôt | Fichier réel | Condition |
|---|---|---|
| `template-boutique-mgs` | `app/admin/page.tsx` → `chargerEspaceAgenceAdmin()` (`lib/agency-bouton-flottant.ts`) | profil authentifié **et** `profiles.role ∈ ROLES_ADMINISTRATION` |
| `site-vitrine-mindgraphixsolution` | `app/espace-client/agence/page.tsx` → `loadAgencySpace()` | idem |

Les layouts racine ne montent plus rien. `components/agency.css` reste importé.

**Le guide ignore deux choses :**
1. `chargerEspaceAgenceAdmin()` **n'existe pas dans le connecteur** — il est propre au template. Un intégrateur qui recopie le connecteur dans son propre site n'a rien à copier.
2. La garde admin n'est pas « le commerçant connecté » mais « un profil dont le rôle est dans `ROLES_ADMINISTRATION` ».

**Texte à ajouter dans `INSTALLATION-CONNECTEUR.md`, section 5 :**
```
### 5.x Où monter le bouton — et la condition à ne pas contourner

Le bouton flottant ne se monte JAMAIS dans le layout racine : cet appel y
serialiserait l'espace d'agence complet dans le HTML public, factures et
adresse du demandeur comprises, et rendrait la page d'accueil dynamique.

Montez-le dans une page deja reservee aux administrateurs, apres avoir verifie
`profiles.role`. Cote template, le modele est `app/admin/page.tsx` :

    const espace = await chargerEspaceAgenceAdmin();
    return espace ? <AgencyFloatingButton space={espace} /> : null;

`chargerEspaceAgenceAdmin()` appartient au template, pas au connecteur :
reproduisez sa logique (session + role) dans votre site.

Si vous n'avez pas de page /admin, creez-en une, ou montez le panneau dans une
page deja protegee par votre propre garde de role.
```

### M3 — Le prérequis n°1 de l'intégration n'est écrit nulle part

`app/api/agency/_interne/securite.ts` appelle `createClient()`. Cela impose au site :
- une variable d'export `createClient` dans `next.config` / `tsconfig` (`@/lib/supabase/server`) ;
- une clé Supabase **dans la base du site** ;
- une table **`public.profiles`** avec `email` et `role` — absente de `NEXT_PUBLIC_SUPABASE_URL` seul.

Or le guide liste les `MGS_*` (§6) et ne mentionne `NEXT_PUBLIC_SUPABASE_*` que dans un avertissement tardif et imprécis. C'est la première cause d'échec d'un branchement, et elle n'est documentée dans aucun des quatre dépôts.

**Texte à ajouter en tête de `INSTALLATION-CONNECTEUR.md` :**
```
## 0. Ce que le connecteur exige de votre site (a verifier en premier)

1. `export function createClient()` dans `@/lib/supabase/server`. Le connecteur
   l'appelle ; sans elle, les quatre routes d'agence echouent au premier appel.
2. Une table `public.profiles` dans la base du site, avec `email` et `role`.
   Une valeur de `role` inscrite dans `ROLES_ADMINISTRATION` est ce qui autorise
   l'acces a l'espace d'agence. Sans cette table, l'espace n'est jamais monte.
3. Une migration de `profiles` au démarrage de chaque site client.
```

### M4 — Architecture multi-schéma : aucun document

`royal_shop` et `faso_mode` sont mentionnés dans 4 fichiers (`plateforme-mindgraphixsolution/README.md`, `docs/ETAT-DU-PROJET.md`, `docs/APPLIQUER-MGS-ACCOUNT.md`, `site-vitrine-mindgraphixsolution/README.md`) sans aucun document expliquant **pourquoi** un schéma par client, quelles tables y vivent, ce qui reste dans `public`, ni le coût d'une migration (`ALTER ... SET SCHEMA` + policies + fonctions `mgs_*`).

### M5 — Déploiement et rotation : aucune occurrence

Aucune mention de Vercel dans les guides d'installation, alors que `revalidatePath`, `CRON_SECRET` et les secrets par site supposent un déploiement Vercel. Aucune procédure de rotation : `create-site-credential.mjs` révoque l'ancien secret, mais rien ne dit qu'il faut le redéployer ni dans quel ordre.

### M6 — Migration d'un site déjà branché vers l'architecture admin

Le README de la vitrine explique très bien pourquoi le bouton a été retiré du layout racine, mais aucun des quatre dépôts ne décrit la procédure pour un site **en production** : appliquer `profiles`, promouvoir l'admin, poser `MGS_AGENCY_REQUIRER_SESSION=1`, remonter le bouton, purger le cache.

### M7 — Outil de diagnostic orphelin

`scripts/verifier-connexion.mjs` et `docs/DIAGNOSTIC-CONNEXION.md` ne sont référencés **que depuis l'intérieur de `DIAGNOSTIC-CONNEXION.md`**. Ni `README.md` ni `INSTALLATION-CONNECTEUR.md` ne les mentionnent. Un technicien qui casse sa connexion ne les trouvera pas — et s'il trouve le diagnostic, il lit 8 affirmations fausses (§3.9).

### M8 — `AGENTS.md` : boilerplate anglais dans le dépôt le plus dense

`template-boutique-mgs/AGENTS.md` est le fichier généré automatiquement par `next dev` (« This project uses Next.js 15 with TypeScript, Tailwind CSS, ESLint, and Turbopack… »). Il :
- ne décrit aucune convention du projet ;
- est en anglais alors que toutes les docs projet sont en français ;
- n'a aucun équivalent dans `mgs-agency-connector`, `plateforme-mindgraphixsolution` ni `site-vitrine-mindgraphixsolution`.

`CLAUDE.md` ne fait que le référencer. Un agent qui travaille sur le template lit donc des consignes génériques, sur le dépôt qui contient le plus de code non documenté.

---

## 5. Parcours chronologique d'un intégrateur débutant

Reconstitution de ce que vit une personne qui suit la documentation dans l'ordre, depuis zéro.

| Étape | Ce que la doc promet | Ce qui se passe réellement | Gravité |
|---|---|---|---|
| 1. Lire `INSTALLATION-CONNECTEUR.md` §1-2 | 15 fichiers à copier, tableau de ce que ça fait | Correct. Le tableau décrit un onglet « Mon agence » visible par « le commerçant connecté » — c'est désormais **réservé aux administrateurs**. Un commerçant simple cherchera son onglet en vain. | Moyenne |
| 2. §4 « Prérequis » | Un avertissement tardif sur l'auth | Le vrai blocage — `createClient()` + table `public.profiles` — n'est jamais énoncé. **Premier échec probable**, message d'erreur obscur. | **Bloquante** |
| 3. §5 Monter le bouton | « Une page qui affiche le tableau de bord » + `loadAgencySpace()` | `loadAgencySpace()` existe, mais **pas** la garde admin : un montage naïf réintroduit la fuite de données commerciales que la vitrine vient de corriger. `chargerEspaceAgenceAdmin()` n'est jamais mentionné. | **Bloquante (sécurité)** |
| 4. §5 « cache de 5 min » | Attente de 5 min avant changement | 60 s par défaut. Inverse : on attend trop longtemps, on croit que le changement n'a pas pris. | Faible |
| 5. §6 Variables | Liste `MGS_*` | Correcte pour le connecteur, mais `MGS_AGENCY_REQUIRER_SESSION` manque dans les `.env.example` du template et de la vitrine (l.60 de ce guide). | Moyenne |
| 6. §8 Créer la clé de site | `npm run site:credential` **ou depuis l'administration** | Le script existe et fonctionne. L'écran d'administration **n'existe pas**. | Moyenne |
| 7. §9 « À quoi le commerçant va voir » | « Tout est à jour ✓ », bandeau d'expiration de domaine, deux bandeaux empilés | **Rien de tout cela n'existe.** Le commerçant ne voit strictement rien tant qu'il n'a pas de facture impayée. Un intégrateur qui veut « vérifier que ça marche » ne voit rien et conclut que l'intégration a échoué. | **Bloquante** |
| 8. Constater que ça ne marche pas | Chercher un diagnostic | Ni `verifier-connexion.mjs` ni `DIAGNOSTIC-CONNEXION.md` ne sont référencés. Et le diagnostic, une fois trouvé, affirme 8 choses fausses. | **Bloquante** |
| 9. Lire le `.env.example` du template | Se fier au commentaire « ou depuis l'administration » (l.60) | Faux. Le même fichier dit vrai 47 lignes plus loin (l.107). | Moyenne |
| 10. Lire `AGENTS.md` (s'il utilise un agent) | Conventions du projet | Boilerplate Next.js anglais. | Faible |

**Verdict du parcours :** trois étapes bloquantes, dont une de sécurité. Un intégrateur qui suit le guide de bout en bout **ne peut pas aboutir**.

---

## 6. Statistiques de docblocks

Périmètre : fichiers `.ts/.tsx/.mjs/.js` de ≥ 12 lignes, hors `node_modules`, `.next`, `.expo`, `next-env.d.ts`. « Documenté » = présence d'un en-tête `/** */`, `//` ou `<!--` dans les 40 premières lignes.

| Dépôt | Fichiers | Avec docblock | Sans | Conformité |
|---|---|---|---|---|
| `mgs-agency-connector` | 19 | 19 | 0 | **100 %** |
| `plateforme-mindgraphixsolution` | 42 | 38 | 4 | **90,5 %** |
| `site-vitrine-mindgraphixsolution` | 57 | 50 | 7 | **87,7 %** |
| `template-boutique-mgs` | 58 | 24 | 34 | **41,4 %** |
| **Total** | **176** | **131** | **45** | **74,4 %** |

### Les 45 fichiers sans docblock

**Plateforme (4)** — `app/api/v1/leads/route.ts`, `app/connexion/page.tsx`, `lib/site-auth.ts`, `scripts/create-site-credential.mjs`
> `lib/site-auth.ts` (76 l.) est le cœur de l'authentification site, et `scripts/create-site-credential.mjs` (127 l.) est le script dont dépend le chapitre 3 du guide d'installation. **Les deux fichiers les plus critiques de la plateforme sont les deux seuls sans aucun commentaire.**

**Vitrine (7)** — `app/espace-client/mot-de-passe-oublie/page.tsx`, `app/espace-client/nouveau-mot-de-passe/nouveau-mot-de-passe-form.tsx`, `app/espace-client/confirme/page.tsx`, `app/page.tsx` (362 l.), `components/magic-link-form.tsx`, `components/inscription-form.tsx`, `components/mot-de-passe-oublie-form.tsx`
> Toute la chaîne de réinitialisation de mot de passe est non documentée.

**Template (34)** — dont `components/admin-dashboard.tsx` (1278 l.), `components/store-provider.tsx` (387 l.), `components/checkout-form.tsx` (490 l.), `lib/types.ts` (235 l.), `lib/demo-data.ts` (234 l.), `app/orders/page.tsx`, `proxy.ts`, `next.config.ts`, et les 26 autres listés en annexe de l'inventaire.

### Lecture d'ensemble

La courbe est **inversée par rapport au risque**. Le dépôt le mieux documenté (`mgs-agency-connector`, 100 %) est le moins critique : 19 fichiers, dont la moitié est du code partagé recopié ailleurs. Le dépôt le moins documenté (`template-boutique-mgs`, 41 %) est celui qui porte le back-office d'administration, le panier, le paiement et 1278 lignes de tableau de bord — exactement le code qu'un intégrateur doit comprendre.

À l'intérieur du connecteur, la qualité est en revanche réellement bonne : `layout.tsx` de la vitrine, `AgencyBillingBanner.tsx`, `contrat-partage.ts`, `securite.ts` portent des docblocks qui expliquent **pourquoi**, pas **quoi**, et documentent explicitement les pièges (« RIEN DU DOMAINE », « AUCUN « 0 F CFA » », « Le layout racine est le mauvais point de montage »). C'est la bonne façon d'écrire. Le problème n'est donc pas la culture de commentaire : c'est qu'elle n'a pas été propagée aux dépôts applicatifs.

---

## 7. Priorités

1. **Sécurité — M2** : publier le point de montage réel et la garde admin dans `INSTALLATION-CONNECTEUR.md`. C'est la seule finding qui peut réintroduire une fuite de données commerciales.
2. **Bloquantes — M3, F2/F3/F4** : écrire les prérequis Supabase et supprimer la bannière de domaine du §9. Sans ça, aucun intégrateur n'aboutit.
3. **M7, F11** : rendre le diagnostic accessible depuis le README, et le réécrire (ou le supprimer au profit de `/api/health` + `verifier-connexion.mjs`).
4. **M1, F7, F8, F9** : 4 corrections d'inventaire d'environnement, chacune à une ligne.
5. **F10** : mettre à jour `ETAT-DU-PROJET.md` §4 — le blocage est levé.
6. **M5, M6, M4** : trois documents à créer.
7. **M8** : remplacer `AGENTS.md` du template par une convention de projet en français, et le propager aux trois autres dépôts.
