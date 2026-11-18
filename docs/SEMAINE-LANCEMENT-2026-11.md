# Semaine de lancement 2026-11-23 — checklist honnête

> Document rédigé le **2026-11-18** depuis le worktree `docs/semaine-lancement` (branche `docs/semaine-lancement`, base `origin/master` = `c638502`, merge de la PR #149).
> **Revu le 2026-11-18 en fin de session** depuis le worktree `docs/lancement-sync` (branche `docs/lancement-sync`, base `origin/master` = `ec94748`, merge de la PR #163) : ajout de la **§7 « Relevé du 2026-11-18 (fin de session) »** ; les sections devenues fausses (§1, §4, §5, §6) sont mises à jour **sans effacer l'historique** ; les « À CONFIRMER » périmés sont annotés « RÉSOLU » avec leur date, jamais supprimés. Chaque mesure du §7 est revérifiée au moment de l'écriture (commandes, SHA, URL). **Addendum ~11:15Z** : pendant la revue, la PR **#164** (wizard dépôt analyse) a été **mergée** — `origin/master` = `8dd942e` ; CI du merge `44292121551` : **verte** (`success`, terminée 2026-11-18T11:15:03Z — §7.10).
> Chaque fait ci-dessous est **sourcé** (commande, URL, fichier du dépôt, ou API GitHub). Ce qui n'a pas pu être vérifié porte la mention **À CONFIRMER**. Aucune donnée inventée.
> Périmètre : lancement public de la plateforme MGS (MindGraphixSolution) avec **Royal Shop** et **Faso Mode**, semaine du 23/11/2026.
> Dépôt : `philiusdev/plateforme-mindgraphixsolution`. Cible : production Vercel + backend Supabase commun (`cfzkeffycmwcigznmjgj`).

---

## 1. État actuel vérifié

### 1.1 Production en ligne — OK (relevé le 2026-11-18)

| Surface | HTTP |
| --- | --- |
| `https://plateforme-mindgraphixsolution.vercel.app` (console MGS) | 200 |
| `https://mindgraphix.vercel.app` (site public, adresse canonique) | 200 |
| `https://mindgraphixsolution.vercel.app` (alias, rattachée le 2026-11-17) | 200 |
| `https://site-vitrine-mindgraphixsolution.vercel.app` (alias) | 200 |

`/api/health` (relevé le 2026-11-18, ~1,7 s ; **revérifié le 2026-11-18 fin de session** : `status: "ok"`, durée ~1,9 s) : `status: "ok"`. Vérifications toutes `ok: true` : base de données, tables, tables `faso_mode`, tables `royal_shop`, **migrations**, privilèges hors RLS, boutiques joignables (sites : total 3, injoignables 0).
Nuance exacte : le JSON ne contient **pas** de clé littérale `migrations: true` ; la migration apparaît comme une entrée `{"nom":"migrations","ok":true,...}` dans `verifications[]`.

La sonde de santé exige la dernière migration livrée : `DERNIERE_MIGRATION_ATTENDUE = "202611180003"` (`app/api/health/route.ts`), cohérente avec la dernière migration du dépôt (`supabase/migrations/202611180003_presence_plateforme.sql`). Une base en dessous ferait échouer cette vérification. **Prod à jour en migration `202611180003` au 2026-11-18.**

### 1.2 Master et CI — OK

- ~~`origin/master` = `c638502`~~ (relevé matin) — **`origin/master` = `ec94748`** — « Merge pull request #163 from philiusdev/feat/facturation-sites-abonnements » (à la revue de fin de session ; **addendum** : la PR #164 a été mergée à 11:09:39Z → `origin/master` = `8dd942e`, CI verte à 11:15:03Z — §7.10).
- CI GitHub sur ce commit : **verte** — run `44282014856` (`conclusion: success`, workflow `ci.yml`, job `valider`, 2026-11-18T10:05:17Z → 10:07:21Z, sur `ec94748` ; log inspecté : tests **992 exécutés, 991 pass, 0 fail, 1 skip préexistant** ; `npm run test:supabase-backup` 5/5 ; build Next.js **16.4.6** (Turbopack) terminé — la table `Route (app)` du log compte 151 lignes ; le chiffre « 106 pages » des consignes n'a **pas** pu être reproduit tel quel). Runs précédents verts : `44277426738` sur `7b0baa6` (#161, 09:35Z) et `44263112395` sur `c638502` (#149, 07:58Z, matin). Run **rouge intermédiaire** sur `0b69314` (#162, 10:01:54Z) — test `verifierCleApi` : voir §7.1 ; la passe fait foi est `ec94748`.
- Suite au vert (après intégration PR #150–#163, 2026-11-18 fin de session) : **992 exécutés, 991 pass, 0 fail, 1 skip préexistant** (log CI `44282014856` ; consigne « 978/978 » non reproduite) ; la console passe l'inactivité 30 → **60 min** avec bandeau « Rester connecté » (PR #156 — `lib/duree-inactivite.ts` : `DUREE_INACTIVITE_MINUTES = 60` glissante ; bandeau `components/admin/bandeau-expiration.tsx`).

### 1.3 Sauvegarde de production — OK (avec nuance de source)

- Workflow `.github/workflows/sauvegarde-production.yml` (« Sauvegarde production (snapshot) ») : cron quotidien **03:17 UTC** + déclenchement manuel (`gh workflow run sauvegarde-production.yml --ref master -f confirmer=true`). Artefact conservé 30 jours, lecture seule.
- Run **`43959616615`** (2026-11-16T21:23Z, événement `workflow_dispatch`) : **success**. Log vérifié : `pg_dump` réussi sur le port 5432, artifact `sauvegarde-production-43959616615` (576 792 octets, SHA-256 `ddc42b68…`, rétention 30 j).
- Run planifié le plus récent : `44078029964` (2026-11-17T11:53Z, `schedule`) : **success**.
- **Restauration complète** testée dans un conteneur jetable (Postgres 17 Supabase), consignée dans `docs/ETAT-DU-PROJET.md` : dump régénéré (1 542 278 octets, 2 194 entrées TOC), **508 tables, 12 schémas** restitués ; comptages identiques à la prod (sites 3/3, tenants 4/4, `admin_authenticators` 1/1, `admin_audit_log` 173/173, `customer_activity` 66/66, `site_credentials` 6/6, `admin_recovery_codes` 0/0) ; les 157 erreurs de restauration sont strictement ACL, aucune perte de données.
- Nuance honnête : la vérification « 508 tables / 12 schémas / compteurs identiques » est **consignée dans `docs/ETAT-DU-PROJET.md`**, pas dans le log du run `43959616615` (qui atteste le snapshot et son artifact).

### 1.4 PRs mergées

- **25 PRs** mergées de #125 à #149 (vérifié via l'API GitHub le 2026-11-18 matin : `merged:>=2026-11-17T15:24:54Z` → exactement #125…#149). **RÉSOLU (2026-11-18 fin de session)** : le même contrôle étendu donne `merged:>=2026-11-17T15:24:54Z` → **#125…#163 (39 PRs)** ; #150…#163 toutes mergées le 2026-11-18 (§7.2).
- Le chiffre « 34 » des consignes n'a pas pu être reproduit tel quel ; 34 = #116…#149. **RÉSOLU (2026-11-18)** : le compte retenu est #125…#163 = 39 PRs mergées (API GitHub).
- `master` contient, entre autres : #141 (présence client), #146 (notifications cloche), #149 (reset distant refusé si non bloqué), **#156** (inactivité 60 min + bandeau), **#160** (cloche — demandes de prestation de l'agence), **#161** (conversation agence en fenêtre centrée), **#162** (analyseur de dépôt GitHub), **#163** (facturation — espaces et abonnements toujours visibles) — §7.2.

---

## 2. Ce que le code fait seul (rien à faire)

### 2.1 Reset distant du code personnel — refusé si le compte n'est pas bloqué (PR #149)

`app/api/admin/security-phrase/reset/route.ts` (commit `675b1f4`, mergé via #149) : un administrateur ne peut faire remplacer le code 8 caractères d'un **autre** admin que si le compte cible est actuellement bloqué par les essais répétés (`locked_until` futur **ou** `failed_attempts >= 5` dans `admin_security_phrases`). Sinon → `403`. C'est du code mergé, testé en CI : **aucune action humaine requise**.

### 2.2 Changement de code personnel (auto-service)

Le titulaire change son propre code via `PATCH /api/admin/security-phrase` : **ancien code** vérifié (en-tête `x-admin-security-phrase`) + **nouveau code** + **confirmation** (`components/admin/reauthentification.tsx` — dialogue « modifier » ; `components/admin-dashboard.tsx` — `modifierPhraseSecurite`). Un tiers n'intervient pas ; le flux n'exige rien de la semaine de lancement.
La formulation « 3 phases » des consignes n'a pas été retrouvée telle quelle dans le dépôt au matin ; le flux réel est celui décrit ci-dessus. **RÉSOLU (2026-11-18)** : la PR **#153** a livré le parcours « Modifier mon code de sécurité » en 3 phases explicites (actuel → nouveau → confirmation) dans `components/admin/reauthentification.tsx` — voir annexe « changement de code perso 3 phases » (§2 inchangé pour la description du flux auto-service).

### 2.3 Notifications client — nouveaux clients & nouvelles commandes (Royal Shop + Faso Mode)

PR #146 (mergée le 2026-11-18T07:33Z) : la cloche affiche « **Nouveau client** » (création de profil boutique : `faso_mode.profiles` / `royal_shop.profiles`) et « **Nouvelle commande** » (création de commande : `faso_mode.orders` / `royal_shop.orders`). Source : `customer_activity` (remplie par les déclencheurs des deux schémas). Catégorie support (relation client), sévérité info, permission `clients.view`, dédup par clés stables, 5 événements max par boutique. Fichiers : `app/api/admin/notifications/route.ts`, `tests/admin-notifications.test.mjs`. **Aucune action requise.**

### 2.4 Synthèse « présence » (onglet Synthèse)

Onglet **« Synthèse »** du groupe Accueil (owner via `dashboard.view`) + fiche site (`?boutique=<slug>`) : présence client **agrégée** — distincts connectés sur 5/60 min, clients uniques 30 j, connexions enregistrées (action `connexion`), sites joignables. Données issues de `public.presence_plateforme()` (service_role, `stable`, `security definer`, `search_path = ''`), migration `202611180003_presence_plateforme.sql` ; PRs : #139 (synthèse exécutive, montants FCFA) puis **#141** (remplacés par la présence client). Lecture seule, aucune donnée nominale, route `no-store`. **Aucune action requise.**

### 2.5 Paiement par tenant — console → Sites → fiche site → onglet « Paiements »

Chaque boutique édite **ses** moyens de paiement dans **son** schéma (règle métier : le marchand possède ses numéros/instructions) ; la console les modifie via service_role, jamais une table partagée :

- Royal Shop : liste de moyens (nom, numéro, instruction USSD), bascule actif/désactivé (schéma `royal_shop`, table `payment_methods`).
- Faso Mode : bascule Orange Money / Moov / Wave + numéro marchand de chaque wallet actif (schéma `faso_mode`, colonne jsonb de `site_settings`).
- Table de correspondance : `public.site_paiements_config` (`editor_kind` = `table` | `jsonb_settings`), migration `202611180001_site_paiements_config.sql` ; livré par les PRs #136 (`feat/site-paiements-config`), #137 (`feat/paiements-sites`), #138 (docs).
- Vérifier ensuite la sonde Royal Shop (« payments : ok ») depuis la fiche du site.

**Provider global (facturation)** : `lib/billing/wave.ts` et `lib/billing/orange-money.ts` sont implémentés (création de session, vérification de signature webhook, lecture d'état) ; `app/api/v1/billing/notification` reçoit les webhooks signés. **Sans credentials, le code refuse explicitement** : `MGS_BILLING_PROVIDER` vaut `aucun` par défaut ; `lib/billing/payments.ts` renvoie « Aucun prestataire de paiement n'est configuré… la facture est enregistrée et l'encaissement se fait manuellement » ; Wave sans `WAVE_API_KEY` → encaissement refusé. `.env.example` : toutes les clés Wave/OM sont **vides**. Comportement voulu, pas un bug. La saisie des credentials est une action humaine → **voir 3.C**.

---

## 3. Actions HUMAINES obligatoires

> Une ligne par action ; responsable et statut explicites. « BLOQUÉE » = impossible côté code/agent, exige un humain (et pour A, ses téléphones).
> **Rappel fin de session 2026-11-18** : les statuts restent **BLOQUÉE** — aucune action A à E n'a été débloquée. Trois changements **informatifs** (aucune action humaine requise) : (i) le bouton/encart **« Relier directement au projet Vercel »** — affiché quand l'analyse du dépôt détecte un projet Vercel lié — est **livré** dans la branche `feat/wizard-client-analyse`, et **mergé dans `master` à 11:09:39Z** (`8dd942e`, PR **#164** — §7.4/§7.10) ; (ii) le **bump Next.js 16.4.6 est terminé** dans ce dépôt (`package.json` / `package-lock.json` : next **16.4.6** ; CI `valider` sur `ec94748` : « Next.js 16.4.6 (Turbopack) » — et le correctif `SecurityFatalError` est consigné côté **vitelli** par la session de lancement, **non vérifiable depuis ce dépôt** — §7.3) ; (iii) les PRs **#150–#163** sont mergées (§7.2) ; la facturation espaces+forfaits (#163) et l'analyseur de dépôt (#162) sont mergées côté console (informatifs ; le déploiement Vercel servi par la prod n'a pas été inspecté ici — la sonde `/api/health` est verte, §7.1).

- **A. Double authentification des DEUX propriétaires** — `philippefaizsanon@gmail.com` **et** `ouattarabadior5@gmail.com`. App authenticator (Google Authenticator / Authy / compatible TOTP) sur **leurs** téléphones : console `/admin` → **Accès API** → **Double authentification (2FA)** → « Activer la 2FA » → saisir la clé → vérifier un code à 6 chiffres → **sauvegarder les 10 codes de récupération** (affichés une seule fois ; `docs/2FA-ADMIN.md` §3 ; table `admin_recovery_codes`, migration `202611160010`). Le code **ne peut pas** être fait à leur place (secret généré côté serveur, affiché une fois, lié à l'appareil). État constaté le 2026-11-16/17 (`docs/ETAT-DU-PROJET.md`) : `philippefaizsanon@gmail.com` → ligne `admin_authenticators` présente mais `verified = false` (désactivation suite incident du 2026-11-10, journal `admin_audit_log` entrée 159) ; `ouattarabadior5@gmail.com` → **aucune ligne**. `TOTP_ADMIN_POLICY=required` est posé en prod mais **sans effet** tant qu'aucun compte n'est `verified = true`. — Responsable : **les deux propriétaires (chacun pour son compte)** — Statut : **BLOQUÉE — téléphones requis.**
- **B. Royal Shop — catalogue et transport prêts au lancement** : créer ≥ 1 produit avec stock > 0 et saisir les transporteurs/villes (transport interurbain) dans `/admin`. **Mesure live du 2026-11-18** (sonde `https://friperie-app.vercel.app/api/health`, celle que la console interroge en §« Royal Shop dégradée » ; **revérifiée le 2026-11-18 fin de session : mêmes valeurs**) : `status: "degraded"`, base `ok` ; `checks` : catalog **ok**, payments **ok**, pickup **ok**, **intercityShipping: "missing"** ; `counts` : `inStockProducts: 1`, `activePaymentMethods: 1`, `sellerCities: 1`, **`activeTransporters: 0`** ; `issues: ["intercityShipping"]`. Donc aujourd'hui : 1 produit en stock (pas « stock 0 »), catalogue/paiements/retrait OK, **0 transporteur actif → degraded**. (Les consignes annonçaient « 1 produit, stock 0, 0 transporteur » — la sonde live fait foi ; la sonde a été revérifiée le 2026-11-18 fin de session avec les mêmes valeurs. **À CONFIRMER** : ce que la console affiche exactement — non mesurable sans session admin.) Après saisie : la sonde doit répondre `status: "ok"`. — Responsable : **propriétaire / exploitation Royal Shop (saisie métier)** — Statut : **BLOQUÉE — saisie métier requise** (le blocage courant est l'**interurbain sans transporteur actif**, pas le stock).
- **C. Wave / Orange Money — comptes marchands et micro-test avant activation définitive** : récupérer les comptes marchands (Wave Business + paiement Orange Money Web Payment), poser les credentials en variables d'environnement Vercel (Production), redeployer, puis faire **UN test de micro-transaction** (la spec prévoit un test ~10 CFA sur un espace jetable) **avant** de basculer `MGS_BILLING_PROVIDER=wave` (ou `orange_money`) définitivement. Spec complète : **`docs/PAIEMENTS-GO-LIVE.md`** (étapes 0→4 ; URLs de notification `https://plateforme-mindgraphixsolution.vercel.app/api/v1/billing/notification` ; `ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256` obligatoire). Codes concernés : `lib/billing/wave.ts`, `lib/billing/orange-money.ts`, `app/api/v1/billing/paiement/checkout`, `app/api/v1/billing/notification`, et le vérificateur `scripts/verifier-prestataires-paiement.mjs`. Ne jamais déclarer un paiement réussi sans notification **signée**. — Responsable : **propriétaire (comptes marchands + décision)** — Statut : **BLOQUÉE — comptes marchands requis.**
- **D. Rendez-vous client canary** : ne **pas** toucher au lead test **`555565656`** (absent du dépôt — grep effectué le 2026-11-18 ; c'est une donnée de production) — le propriétaire gère ce lead et le rendez-vous canary. Toute modification côté lead/prospection est hors périmètre de cette checklist. — Responsable : **propriétaire** — Statut : **EN ATTENTE — décision et gestion propriétaire.**
- **E. Faso Mode — animations de la landing** : en cours côté propriétaire (frontend Faso Mode, hors de ce dépôt). **FREEZE du code côté landing** tant que le propriétaire n'a pas validé : aucune PR de design/animation sur la landing Faso Mode, aucun "petit polish" non demandé, aucun merge de branches design touchant cette surface. — Responsable : **propriétaire (validation) + tout contributeur (gel)** — Statut : **BLOQUÉE — validation propriétaire requise ; freeze actif.**

---

## 4. Vérification quotidienne (à jouer chaque jour de la semaine de lancement)

1. **Sonde santé** : `curl -s https://plateforme-mindgraphixsolution.vercel.app/api/health` → attendre `status: "ok"` **et** la vérification `migrations` à `ok: true` (dans `verifications[]` — voir §1.1 pour la nuance de clé). Si `status != "ok"` ou `migrations` pas `ok: true` : ne pas livrer, diagnostiquer d'abord.
2. **CI GitHub sur master verte** : `gh run list --workflow=ci.yml --branch=master --limit=3` (dernier vert connu : run `44282014856` sur `ec94748`, 2026-11-18T10:05Z ; run intermédiaire `44281464810` sur `0b69314` en échec — test `verifierCleApi`, §7.1 ; matin : run `44263112395` sur `c638502`). Le job CI inclut lint, typecheck, migrations:verifier, tests complets, Deno, build et E2E.
3. **GitHub Security (dépendances + secrets)** : **activé en partie** — re-relevé API `repos/…/security_and_analysis` le 2026-11-18 (fin de session, valeurs identiques) : `dependabot_security_updates` **enabled**, `secret_scanning` **enabled**, `secret_scanning_push_protection` **enabled** ; `secret_scanning_non_provider_patterns` et `secret_scanning_validity_checks` **disabled** (non activables via API publique sans GHAS) ; code scanning : `no analysis found` (404 — aucun workflow CodeQL ; une branche locale `chore/codeql` existe dans le clone de travail, **non mergée**). Le garde-fou dépendances complet est le couple CI `npm audit --omit=dev` (0 vulnérabilité, gate `.github/workflows/ci.yml` ligne 40) + Dependabot ; `docs/security/hercules-audit.md` reste le tri de référence.
4. **Sauvegarde prod visible** : `gh run list --workflow=sauvegarde-production.yml --limit=3` — le cron quotidien (03:17 UTC) doit montrer un run `schedule` en `success` (dernier connu, inchangé à la revue fin de session : `44078029964`, 2026-11-17T11:53Z ; run planifié vérifié vert avant la revue). Artefact téléchargeable 30 jours. En cas de doute : `gh workflow run sauvegarde-production.yml --ref master -f confirmer=true`.
5. **(Bonus, tant que B n'est pas faite)** Sonde Royal Shop : `curl -s https://friperie-app.vercel.app/api/health` → attendre `status: "ok"`. Toute autre valeur = action B toujours ouverte.

---

## 5. Risques ouverts

- **Branche `master` NON protégée** — revérifié le 2026-11-18 fin de session : `gh api repos/philiusdev/plateforme-mindgraphixsolution/branches/master/protection` → **404 « Branch not protected »**. `docs/operations/github-branch-protection.md` propose la cible (PR obligatoire, checks `valider` + Vercel, blocage force-push/suppression, conversation resolution) mais **n'est pas appliquée** ; l'application est une opération GitHub manuelle `Settings → Branches` (ou `PATCH` API) — à décider et faire par le propriétaire, jamais par un agent.
- **CodeQL / `secret_scanning_non_provider_patterns` / `secret_scanning_validity_checks` non activables via l'API publique sans GHAS** — re-relevés le 2026-11-18 (§4.3) : patterns non-provider et validity checks **disabled** ; code scanning → `no analysis found` (aucun workflow CodeQL dans `master` ; la branche locale `chore/codeql` n'est pas fusionnée). Ce n'est pas un oubli de réglage, c'est une limite de plan/compte.
- **CVE picomatch (ReDoS, CWE-1333 ; CVE-2026-112366 / GHSA-fc5q-39xc-vjpf)** — **aucun correctif amont publié** (4.0.7 reste la version maximale, advisory du 2026-10-19 révisée le 2026-11-17). `picomatch` est un transitif de **devDependencies** (ESLint → micromatch/fast-glob ; tinyglobby → typescript-estree), jamais exécuté par Node en production ; `npm audit --omit=dev` = **0** vulnérabilité ; gate CI `.github/workflows/ci.yml` (`npm audit --audit-level=low --omit=dev`) + note explicite ; tri consigné dans `docs/security/hercules-audit.md` (2026-11-17) et `docs/HERALD-AUDIT-20261118.md` §2.10 (vérifié 2026-11-18 : décision « aucun override forcé ; surveiller les releases amont ») ; accepté et consigné comme condition dans `docs/ETAT-DU-PROJET.md` (« picomatch CVE — accepter l'état actuel »). **Mitigation possible : aucune.** Conduite : surveiller ; ne pas « fixer » en forçant une version inexistante.
- **`royal-shop: degraded`** — la sonde Royal Shop répondra `degraded` tant que l'**action B** n'est pas faite (0 transporteur actif → `intercityShipping: "missing"`, revérifié le 2026-11-18 fin de session, mêmes valeurs). Le nom d'état « degraded » n'est pas un bogue : c'est le reflet honnête d'un catalogue sans transport interurbain opérationnel.
- **2FA non enrôlée (action A non faite)** — `TOTP_ADMIN_POLICY=required` est posé mais **inerte** tant qu'aucune ligne `admin_authenticators.verified = true` n'existe (constat `docs/ETAT-DU-PROJET.md` 2026-11-17 : une ligne `verified = false`, une ligne absente — **à re-vérifier** ; la base n'a pas été interrogée dans cette revue). **Conséquence : aucun lancement public « prêt » n'est légitime sans A + B.**
- **GitHub Security activé partiellement** (§4.3) — Dependabot + secret scanning + push protection font maintenant garde côté GitHub ; il reste CodeQL et non-provider/validity (inactif sans GHAS, revérifié le 2026-11-18). Le gate CI `npm audit --omit=dev` double la couverture.
- **1 test skip préexistant** (**992 exécutés / 991 pass** au 2026-11-18 fin de session, CI `44282014856` ; auparavant consigné : 977/976) — sans incidence connue ; ne pas « réparer » en supprimant le skip sans comprendre.
- **4 577 problèmes cosmétiques** triés par Herald (`docs/security/hercules-audit.md`, 2026-11-17 ; `docs/HERALD-AUDIT-20261118.md`, 2026-11-18) — non bloquants ; #157 (correctifs mécaniques) et #159 (jetons, source unique) mergées ; ne pas les traiter en pleine semaine de lancement.
- **Sauvegardes** : les runs manuels `43913902013` (2026-11-16T17:01Z) et `43958540929` (2026-11-16T21:17Z) étaient en **échec** avant le correctif #115/#116 ; le quotidien passe depuis (dernier : `44078029964`, success, 2026-11-17T11:53Z — inchangé à la revue fin de session). Rester attentif aux échecs planifiés.
- **La seule action humaine déterminante reste A + B + C** (avec D « canary » et E « freeze landing » sous la responsabilité du propriétaire). Aucune livraison de code ne lève ces trois points.

---

## 6. Décisions produit à prendre après lancement

- **Assistant personnel owner** — **RÉSOLU (2026-11-18)** : **livré** — PR **#151** (`feat/assistant-personnel-api`, route privée `/api/admin/assistant-personnel`, propriétaire seulement ; mergée le 2026-11-18T08:35Z, merge `ad3c6eb`) puis PR **#152** (`feat/assistant-proprietaire`, écran owner-only dans l'onglet Synthèse ; mergée le 2026-11-18T08:36Z, merge `44f49a3`) : présence du jour, leads, tickets ouverts/critiques, comptes en échec (emails masqués), dernières actions du journal, mémo privé local. Décision reportée post-lancement : périmètre, droits et marges (l'assistant agit-il avec les permissions du propriétaire).
- **Refonte thème pharaonique** — **RÉSOLU (2026-11-18)** : **livrée** — PR **#155** (`style/theme-nile`, « Pharaonique nuit du Nil — repeinte complète de la console » ; mergée le 2026-11-18T08:43Z, merge `e3f3692`) puis **#159** (`style/theme-jetons-sync`, source unique des jetons nuit du Nil/papyrus ; mergée le 2026-11-18T09:04Z, merge `d34c7bb`) — palettes `/design-system` et composants restent à synchroniser dans un lot dédié (voir limites de la PR #155). Règle inchangée : **rien** à merger en pleine semaine de lancement ; revue design + CI + sonde santé après coup.
- **Backlog cosmétique Herald** — **RÉSOLU (2026-11-18)** : tri publié — `docs/HERALD-AUDIT-20261118.md` (date du document 2026-11-18 ; base `origin/master` = `c638502`) et `docs/security/hercules-audit.md` (2026-11-17). Les règles citées (`magic-number`, `nested-ternary`, `else-after-return`, `css-important`) proviennent bien de la sortie de l'outil Herald (externe au dépôt — toujours aucun résultat de grep dans le code, revérifié par lecture du tri Herald). Les correctifs triviaux ont été livrés par PR **#157** (`chore/herald-correctifs-mecaniques`) et les jetons alignés par **#159** ; le reste est planifié **après** lancement, jamais en pleine semaine.

---

## 7. Relevé du 2026-11-18 (fin de session) — fait foi

> Section ajoutée le **2026-11-18** en fin de session (worktree `docs/lancement-sync`, branche `docs/lancement-sync`, base `origin/master` = `ec94748`). Chaque mesure ci-dessous est revérifiée au moment de l'écriture (commandes, SHA, URL, API GitHub) ; les commandes sont rejouables. Ce qui n'est pas vérifiable depuis ce dépôt est marqué tel quel : **aucune donnée inventée**.

### 7.1 Master et CI (fin de session)

> **Addendum** : après la présente mesure (~11:09Z), `origin/master` a avancé à **`8dd942e`** (#164 mergée, CI **verte** 11:15:03Z) — voir §7.10 ; les mesures ci-dessous portent sur `ec94748`.

- `origin/master` = **`ec94748`** — « Merge pull request #163 from philiusdev/feat/facturation-sites-abonnements » (vérifié : `git rev-parse origin/master` → `ec9474825d1ae45c31721bdd4a4d354dc9368630`).
- CI master sur `ec94748` : **verte** — run **`44282014856`** (workflow `ci.yml`, job `valider`, 2026-11-18T10:05:17Z → terminé 10:07:21Z). Log inspecté au moment de l'écriture :
  - tests : `# tests 992` · `# pass 991` · `# fail 0` · `# skipped 1` (préexistant) ;
  - `npm run test:supabase-backup` : **5/5** ;
  - build : **« Next.js 16.4.6 (Turbopack) »**, étape `npm run build` ✓ ; la table `Route (app)` du log compte **151 lignes** de routes ; le chiffre « 106 pages » des consignes **n'apparaît pas dans les logs CI** — non reproduit (à ne pas annoncer comme mesuré) ;
  - TypeScript/typecheck et lint : étapes `valider` incluses dans le run (succès — le job complet est vert).
- Run intermédiaire **`44281464810`** sur `0b69314` (merge #162) : **rouge** — `not ok 793 - verifierCleApi … Process completed with exit code 1`. La livraison #163 au-dessus de ce commit est verte : **le point fait foi est `ec94748`**.
- Runs verts précédents : `44277426738` sur `7b0baa6` (#161, 2026-11-18T09:35Z) ; matin : `44263112395` sur `c638502` (#149, 2026-11-18T07:58Z).
- `DERNIERE_MIGRATION_ATTENDUE = "202611180003"` inchangé (`app/api/health/route.ts`) ; dernière migration du dépôt : `supabase/migrations/202611180003_presence_plateforme.sql`. **Prod `/api/health` revérifiée (2026-11-18, fin de session) : `status: "ok"`, `migrations` à `ok: true`, sites total 3 / injoignables 0.**
- URLs revérifiées (HTTP 200) : `plateforme-mindgraphixsolution`, `mindgraphix`, `mindgraphixsolution`, `site-vitrine-mindgraphixsolution` (Vercel).

### 7.2 PRs #150–#163 mergées (2026-11-18)

Vérifié via API GitHub (`gh pr view` : `mergedAt`, `mergeCommit`). **#150–#163 toutes MERGED le 2026-11-18** :

| PR | mergedAt (UTC) | merge commit | Titre |
| --- | --- | --- | --- |
| #150 | 08:31:31Z | `69df47e` | docs(enterprise) : fondations de gouvernance |
| #151 | 08:35:48Z | `ad3c6eb` | feat(console) : Assistant personnel côté API (propriétaire seulement) |
| #152 | 08:36:47Z | `44f49a3` | feat(console) : Assistant personnel dans l'onglet Synthèse (owner-only) |
| #153 | 08:36:55Z | `ced271c` | fix(securite) : parcours code personnel en 3 phases (actuel → nouveau → confirmation) |
| #154 | 08:36:51Z | `67faa34` | fix(console) : panneau notifications — portail, ancrage et hiérarchie lisible |
| #155 | 08:43:36Z | `e3f3692` | style(thème) : Pharaonique nuit du Nil — repeinte complète de la console |
| #156 | 08:43:40Z | `ed0626f` | feat(session) : inactivité 30→60 min + bandeau « Rester connecté » avec décompte |
| #157 | 08:43:43Z | `2a98162` | chore(herald) : correctifs mécaniques du rapport d'audit |
| #158 | 08:51:31Z | `b995fbd` | docs(lancement) : précision du 2026-11-18 |
| #159 | 09:04:45Z | `d34c7bb` | style(theme) : une seule source pour les jetons — nuit du Nil synchronisée |
| #160 | 09:11:55Z | `c446bdf` | fix(console) : la cloche signale les demandes de prestation de l'agence |
| #161 | 09:35:55Z | `7b0baa6` | feat(console) : conversation avec l'agence — fenêtre centrée |
| #162 | 10:01:52Z | `0b69314` | feat(admin) : analyseur de dépôt GitHub (seed admin, projet Vercel, contrôles) |
| #163 | 10:05:14Z | `ec94748` | feat(console) : facturation — espaces et abonnements affichés sans recherche |

Contenu des quatre PRs de l'après-midi (fichiers réels dans `ec94748`) :

- **#160** « cloche » — les nouvelles demandes de prestation de l'agence alertent (onglet Mon agence) : `app/api/admin/notifications/route.ts`, `tests/admin-notifications.test.mjs` (commit `86d9519`).
- **#161** « conversation centrée » — Drawer `presentation="centre"`, largeur 860 px, plein écran sur mobile : `components/admin-agency-messages.tsx`, `components/ui/drawer.tsx`, `components/ui/tokens.css` (commit `a99db38`).
- **#162** « analyseur de dépôt » — branche par défaut, emails SEED/ADMIN (conteneurs `supabase/migrations`, `seed*`, `.env*.example`), projet Vercel lié (`lie` / `non_verifie` + raison), checks « au peigne fin » : `app/api/admin/development/providers/github/analyser/route.ts`, `lib/depot-analyse.ts`, `tests/depot-analyse.test.mjs` (commit `329edd7`). Lecture tolérante aux pannes (8 s timeout ; 1 Mo réponse / 4 Mo arbre ; ≤ 10 emails ; ≤ 5 pages Vercel).
- **#163** « facturation » — liste toujours visible des espaces avec leur abonnement (site, forfait, statut, prix, échéance) : `components/admin/panneau-facturation.tsx` (commit `c0082b0`).

Compte étendu : `gh search prs --repo philiusdev/plateforme-mindgraphixsolution --merged-at ">=2026-11-17T15:24:54Z"` → **exactement #125…#163 (39 PRs)** ; `--merged-at ">=2026-11-18T00:00:00Z"` → #146…#163. La formulation « PRs #150-#163 mergées » des consignes est **exacte**.

> **Addendum §7.10** : la PR **#164** (wizard dépôt analyse) a été mergée le 2026-11-18T11:09:39Z (`8dd942e`) ; CI du merge `44292121551` **verte** (11:15:03Z ; tests 992/991/0/1) — voir §7.4/§7.10.

### 7.3 Dépôts externes (non vérifiables depuis ce dépôt)

- **friperie-app** (Royal Shop) — **PR #12 MERGÉE** le 2026-11-18T10:07:04Z (merge `2a23a32`, présent dans `origin/master`) : bandeau « N demandes non lues → Mon agence » sur `/admin` (badge statut `nouvelle`) et conversation en **overlay centré plein écran** (portail, Échap, backdrop, focus). Commits : `5a6db91` (bandeau, `feat(admin): bandeau « N demandes non lues → Mon agence » sur /admin (statut nouvelle)`) et `51e3293` (overlay). Sonde `https://friperie-app.vercel.app/api/health` **revérifiée le 2026-11-18 fin de session** : `status: "degraded"`, 0 transporteur actif (mêmes valeurs — l'action B reste ouverte).
- **vitelli** — bouton **« Contacter l'agence »** + overlay (**#4**) et bump **Next 16.4.6** (`SecurityFatalError` corrigée) : **projet externe au dépôt, non vérifiable ici** (aucun dépôt Vitelli connu localement ni sous `philiusdev` — `gh repo view philiusdev/vitelli` → introuvable). En revanche, **Next 16.4.6 est confirmé dans ce dépôt** : `package.json` et `package-lock.json` (next / eslint-config-next **16.4.6**) ; CI `valider` sur `ec94748` : « ▲ Next.js 16.4.6 (Turbopack) ». Le correctif `SecurityFatalError` concerne **vitelli**, pas la plateforme.
- **FasoMode** — `origin/master` = `80a6062` (« ci: ajouter l'export web à la CI ») au 2026-11-18 ; **typecheck propre et 269 tests verts : rapportés par la session de lancement, non relancés ici** (dépôt en mouvement le 2026-11-18) ; `docs/ETAT-DU-PROJET.md` consigne déjà « 269 tests passants » (relevé 2026-10-22). **Freeze actif** de la landing (§3.E).

### 7.4 Wizard « dépôt analyse » — PR #164 **mergée pendant la revue** (correction de la consigne, puis mise à jour)

> **Chronologie** — à l'écriture de la première version de cette section (~11:00Z) : PR #164 OPEN, non mergée ; la consigne « wizard mergée » était alors **inexacte**. **À 11:09:39Z, la PR #164 a été mergée** (merge commit **`8dd942e`**, branche `feat/wizard-client-analyse` → `master`) ; la CI du merge, run `44292121551`, est **verte** (`success`, terminée 2026-11-18T11:15:03Z ; log : tests 992/991/0/1, identique à `ec94748`). La consigne est donc devenue **exacte après coup**.

- Contenu (commits `ef8b286` sur `origin/feat/wizard-client-analyse`, puis `5024e50` « fix(console): réinitialisation de l'analyse dans les handlers de sélection (ESLint set-state-in-effect) » ; merge `8dd942e`) : réorganisation du wizard client dépôt + étape **« Analyse du dépôt »** — `components/admin/provisionner-site.tsx` : panneau « Analyse du dépôt », bouton « Analyser le dépôt », encart **« Relier directement au projet Vercel »** affiché lorsque l'analyse détecte un projet Vercel lié (`analyseDepot.vercel.statut === "lie"`, avec lien « Ouvrir le projet Vercel »). Présent dans `master` à `8dd942e` (vérifié : `git show origin/master:components/admin/provisionner-site.tsx` → ligne 1314).
- La branche locale `feat/wizard-client-analyse` (clone de travail) est ahead 5 / behind 1 de l'ancienne origin et peut diverger de `8dd942e` : **la référence est `origin/master` = `8dd942e`**.
- Le bouton est donc **dans `master` depuis 11:09:39Z** (CI du merge `44292121551` **verte** à 11:15:03Z) — mais **aucune vérification de déploiement Vercel n'a été faite ici** : ne pas annoncer comme « en production » avant inspection du déploiement servi par la prod.
- `ec94748` est un ancêtre de `8dd942e` (`git merge-base ec94748 origin/master` → `ec94748`) : `master` = `ec94748` + `ef8b286` + `5024e50` + merge `8dd942e`.

### 7.5 GitHub Security et protection de branche (fin de session)

- `gh api repos/philiusdev/plateforme-mindgraphixsolution/branches/master/protection` → **404 « Branch not protected »** (revérifié le 2026-11-18 fin de session). `docs/operations/github-branch-protection.md` présent dans le dépôt : **cible proposée, NON appliquée** — l'application appartient au propriétaire (`Settings → Branches`), jamais à un agent.
- `security_and_analysis` (revérifié) : `dependabot_security_updates` **enabled** · `secret_scanning` **enabled** · `secret_scanning_push_protection` **enabled** · `secret_scanning_non_provider_patterns` **disabled** · `secret_scanning_validity_checks` **disabled** — non activables via l'API publique sans **GHAS**.
- Code scanning : **404 « no analysis found »** — aucun workflow CodeQL dans `master` (une branche locale `chore/codeql` existe dans le clone de travail ; **non mergée**).

### 7.6 Picomatch (ReDoS) — condition acceptée, consignée

- **CVE-2026-112366 / GHSA-fc5q-39xc-vjpf** — ReDoS (CWE-1333), CVSS v4 8,7, 0,335 % EPSS ; **aucun correctif amont publié** (4.0.7 est la version maximale, advisory du 2026-10-19 révisée le 2026-11-17 ; mesuré le 2026-11-18 — voir `docs/HERALD-AUDIT-20261118.md` §2.10). Chaîne : `devDependencies` uniquement (ESLint → micromatch/fast-glob ; tinyglobby → `@typescript-eslint/typescript-estree`) — jamais exécutée par Node en production.
- **`npm audit --omit=dev` = 0 vulnérabilité** ; gate CI `.github/workflows/ci.yml` (`npm audit --audit-level=low --omit=dev`) + note explicite en ligne ; accepté et consigné comme condition : `docs/ETAT-DU-PROJET.md` (« picomatch CVE — accepter l'état actuel »), `docs/security/hercules-audit.md` (2026-11-17), `docs/HERALD-AUDIT-20261118.md` §2.10 (décision : « aucun override forcé ; surveiller les releases amont »).
- « **README-scrimp** » des consignes : terme **introuvable dans le dépôt** (aucune occurrence) — la condition est consignée aux sources listées ci-dessus ; si « scrimp » désignait autre chose (fichier hors dépôt), le signaler au propriétaire.

### 7.7 Actions humaines (fin de session)

- **A (2FA), B (Royal Shop transport), C (Wave/OM marchands) : toujours BLOQUÉES.** Aucune évolution constatée le 2026-11-18 fin de session (sonde friperie-app revérifiée : `degraded`, 0 transporteur actif ; `admin_authenticators` non re-interrogée — constat 2026-11-17 inchangé dans le dépôt). **La seule action humaine déterminante reste A + B + C.**
- **D** (canary `555565656`) : inchangé — donnée de production, hors périmètre.
- **E** (animations landing Faso Mode) : inchangé — freeze actif.
- **Informatif** (aucune action requise) : bouton/encart « Relier directement au projet Vercel » **mergé dans `master` le 2026-11-18T11:09:39Z** (PR #164, `8dd942e` — §7.4/§7.10) ; **bump Next.js 16.4.6 terminée** dans ce dépôt (§7.1) et consignée côté vitelli (§7.3) ; 60 min + bandeau « Rester connecté » (PR #156) ; facturation espaces+forfaits (#163) ; analyseur de dépôt (#162) ; cloche demandes de prestation (#160) ; conversation centrée (#161) ; assistant propriétaire (#151/#152).

### 7.8 Chemins vérifiés à la revue (find/ls et lecture réelle, 2026-11-18)

Présents : `docs/SEMAINE-LANCEMENT-2026-11.md` · `docs/ETAT-DU-PROJET.md` · `docs/2FA-ADMIN.md` · `docs/PAIEMENTS-GO-LIVE.md` · `docs/HERALD-AUDIT-20261118.md` · `docs/security/hercules-audit.md` · `docs/operations/github-branch-protection.md` · `supabase/migrations/202611180003_presence_plateforme.sql` · `app/api/health/route.ts` · `app/api/admin/notifications/route.ts` · `app/api/admin/development/providers/github/analyser/route.ts` · `app/api/v1/billing/notification` · `app/api/v1/billing/paiement/checkout` · `lib/billing/wave.ts` · `lib/billing/orange-money.ts` · `lib/billing/payments.ts` · `lib/depot-analyse.ts` · `lib/duree-inactivite.ts` · `lib/admin-session-idle.ts` · `components/admin/panneau-facturation.tsx` · `components/admin/bandeau-expiration.tsx` · `components/admin-agency-messages.tsx` · `components/ui/drawer.tsx` · `components/admin/provisionner-site.tsx` · `components/admin/reauthentification.tsx` · `components/admin-dashboard.tsx` · `tests/admin-notifications.test.mjs` · `tests/depot-analyse.test.mjs` · `scripts/verifier-prestataires-paiement.mjs` · `.github/workflows/ci.yml` · `.github/workflows/sauvegarde-production.yml`.

Introuvables / non vérifiables : aucun dépôt « vitelli » (local ni `philiusdev`) ; « README-scrimp » (aucune occurrence) ; « 106 pages » (absent des logs CI) ; branche `chore/codeql` non mergée ; déploiement Vercel servi par la prod non inspecté (CI du merge #164, `44292121551` : verte 2026-11-18T11:15:03Z).

### 7.9 Écarts entre les consignes et les vérifications (§7)

| Consignes | Vérifié le 2026-11-18 (fin de session) |
| --- | --- |
| « tests 978/978 » | **992 exécutés / 991 pass / 0 fail / 1 skip** (log CI `44282014856`) ; la consigne n'est pas reproduite |
| « build OK 106 pages » | Build **OK** (Next 16.4.6, run `valider`) ; « 106 pages » **non retrouvé** dans les logs CI (table `Route (app)` : 151 lignes) |
| « wizard mergée (feat/wizard-client-analyse) » | **PR #164 MERGÉE le 2026-11-18T11:09:39Z** (merge `8dd942e` sur `ef8b286` + correctif `5024e50`) ; CI du merge `44292121551` **verte** (11:15:03Z) — §7.4/§7.10 |
| « friperie-app : bandeau + overlay entreprise (#12) » | **PR #12 MERGÉE** le 2026-11-18T10:07Z (merge `2a23a32`) ; bandeau « N demandes non lues » + overlay centré |
| « vitelli : Contacter l'agence + overlay (#4), Next 16.4.6 SecurityFatalError » | **Non vérifiable depuis ce dépôt** (projet externe) ; Next 16.4.6 confirmé **ici** (package.json, CI) |
| « FasoMode : typecheck propre, 269 tests verts » | **Rapporté par la session, non relancé** ; `origin/master` = `80a6062` |
| « PRs #150-#163 mergées » | **Exact** — table §7.2 (merges du 2026-11-18T08:31Z au 10:05Z) |
| « master = état du 18-11 fin de session » | **`ec94748`** (merge PR #163) à la revue ; puis **`8dd942e`** après merge #164 (11:09:39Z, CI verte) — §7.1/§7.10 |
| « 60 min + bandeau » | **Livré** (PR #156) — `DUREE_INACTIVITE_MINUTES = 60` |

---

### 7.10 Addendum ~11:15Z — #164 mergée ; master = `8dd942e`

- Pendant la revue (entre ~11:00Z et ~11:15Z), la PR **#164** a été **mergée** : merge commit **`8dd942e`** (2026-11-18T11:09:39Z), sur `ef8b286` (wizard dépôt analyse) + `5024e50` (« fix(console): réinitialisation de l'analyse dans les handlers de sélection (ESLint set-state-in-effect) »). La CI du merge, run **`44292121551`**, est **verte** (`success`, terminée 2026-11-18T11:15:03Z ; log : tests 992/991/0/1, build Next.js 16.4.6) — même seuil que `ec94748` (§7.1).
- `origin/master` = **`8dd942e`** (revérifié après `git fetch`) : `ec94748` → `8dd942e` (`ec94748` est un ancêtre ; le merge ajoute le wizard).
- Conséquence sur cette revue : la §7.4 a été mise à jour ; les faits consignés vers 11:00Z (« PR #164 ouverte », « bouton pas dans master ») restent **datés comme tels** et conservés pour l'historique.
- Le déploiement Vercel servi par la prod **n'a pas été inspecté** : ne pas annoncer le bouton comme « en production » avant la prochaine ronde (déploiement + sonde).
- La présente branche (`docs/lancement-sync`) est basée sur `ec94748` ; elle est en retard de 3 commits sur `origin/master` (`ef8b286`, `5024e50`, `8dd942e`). **À rebaser/intégrer par l'orchestrateur au moment du merge** — ne pas forcer d'historique.

---

## Annexe — sources et écarts constatés (transparence)

**Commandes rejouables (matin ; worktree `docs/semaine-lancement`, 2026-11-18)** :

```sh
curl -s https://plateforme-mindgraphixsolution.vercel.app/api/health
for u in plateforme-mindgraphixsolution mindgraphix mindgraphixsolution site-vitrine-mindgraphixsolution; do
  curl -s -o /dev/null -w "%{http_code}\n" "https://$u.vercel.app"; done
curl -s https://friperie-app.vercel.app/api/health
gh run view 43959616615 --json conclusion,createdAt,workflowName
gh run list --workflow=ci.yml --branch=master --limit=3
gh pr list --state merged --limit 100 --search "merged:>=2026-11-17T15:24:54Z"   # → #125…#149 (25)
node --experimental-strip-types --test "tests/*.test.mjs" "services/*.test.mjs" "services/site-runner/*.test.mjs"
# → tests 977, pass 976, fail 0, skipped 1
gh api repos/philiusdev/plateforme-mindgraphixsolution -q '.security_and_analysis'
```

**Commandes rejouables (fin de session ; worktree `docs/lancement-sync`, branche `docs/lancement-sync`, base `origin/master` = `ec94748`, 2026-11-18)** :

```sh
curl -s -o /dev/null -w "%{http_code}\n" https://plateforme-mindgraphixsolution.vercel.app/api/health   # 200 ; migrations ok:true
for u in plateforme-mindgraphixsolution mindgraphix mindgraphixsolution site-vitrine-mindgraphixsolution friperie-app; do
  curl -s -o /dev/null -w "%{http_code}  $u\n" "https://$u.vercel.app"; done                              # 200 ×5
curl -s https://friperie-app.vercel.app/api/health   # degraded ; checks intercityShipping: missing ; activeTransporters: 0 (action B ouverte)
git rev-parse origin/master                          # ec9474825d1ae45c31721bdd4a4d354dc9368630
gh run view 44282014856 --json conclusion,createdAt,headSha --jq '.'          # success, ec94748, 2026-11-18T10:05:17Z
gh run view 44282014856 --log | grep -E "^valider.*# (tests|pass|fail|skipped)"   # tests 992 / pass 991 / fail 0 / skipped 1
gh run view 44281464810 --log | grep -E "not ok|Process completed"            # run rouge intermédiaire sur 0b69314
gh pr list --state merged --limit 100 --search "merged:>=2026-11-17T15:24:54Z"   # → #125…#163 (39)
gh pr list --state merged --search "merged:>=2026-11-18T00:00:00Z" --limit 50 --json number   # → #146…#163
for n in 150 151 152 153 154 155 156 157 158 159 160 161 162 163; do
  gh pr view $n --json number,mergedAt,mergeCommit --jq '"\(.number) \(.mergedAt)"'; done    # table §7.2
gh pr view 164 --json state,mergedAt,mergeCommit   # MERGED, 2026-11-18T11:09:39Z, 8dd942e (addendum §7.10)
git log --oneline ec94748..origin/master            # ef8b286 → 5024e50 → 8dd942e (wizard + correctif + merge)
git show origin/master:components/admin/provisionner-site.tsx | grep -n "Relier directement"   # ligne 1314
gh api repos/philiusdev/plateforme-mindgraphixsolution/branches/master/protection   # 404 Branch not protected
gh api repos/philiusdev/plateforme-mindgraphixsolution -q '.security_and_analysis'   # 2 activés + push protection ; non-provider/validity disabled
gh api repos/philiusdev/plateforme-mindgraphixsolution/code-scanning/alerts          # 404 no analysis found
gh run list --workflow=sauvegarde-production.yml --limit=3                            # dernier : 44078029964 (schedule, 2026-11-17T11:53Z) success
```

(Le relevé « tests » du matin via `node --experimental-strip-types --test` est remplacé en fin de session par la lecture du log CI `44282014856` : 992/991/0/1 — aucune mesure locale inventée.)

**Écarts entre les consignes et les vérifications** (à ne pas lisser) :

| Consignes | Vérifié le 2026-11-18 |
| --- | --- |
| « 34 PRs mergées depuis #125 » | **25** (#125→#149, API GitHub) ; 34 = #116→#149 — **RÉSOLU (2026-11-18 fin de session)** : `merged:>=2026-11-17T15:24:54Z` → **#125…#163 (39 PRs)** — §7.2 |
| « Roy Shop » | Orthographe : **Royal Shop** |
| « 1 produit, stock 0, 0 transporteur » | Sonde live : `inStockProducts: 1`, `activePaymentMethods: 1`, `sellerCities: 1`, `activeTransporters: 0`, `intercityShipping: missing` → **degraded** (pas « stock 0 ») ; **revérifiée le 2026-11-18 fin de session : valeurs identiques** — l'action B reste ouverte |
| « /api/health → migrations:true » | Pas de clé littérale ; `verifications[]` contient `{"nom":"migrations","ok":true}` ; `status: "ok"` |
| « rapport GitHub Security (dépendances+secrets) » | **Partiellement activé** le 2026-11-18 : Dependabot alerts + correctifs auto + secret scanning + push protection ; CodeQL/non-provider/validity non activables sans GHAS — re-relevé le 2026-11-18 fin de session, valeurs identiques — §4.3 |
| « changement de code perso 3 phases » | **Livré** (PR #153, 2026-11-18) : code actuel → nouveau code → confirmation, bouton d'enregistrement verrouillé tant que non valide/identique |
| « backup quotidien restauré et vérifié (run 43959616615) » | Run vérifié `success` (snapshot + artifact 1,5 M) ; la **restauration** (508 tables / 12 schémas / compteurs identiques) est consignée dans `docs/ETAT-DU-PROJET.md`, pas dans ce log — §1.3 |
| « 962 tests verts » | Vérifié le 2026-11-18 matin : **977 exécutés, 976 pass** (après PR #151–#157) ; **revérifié fin de session (log CI `44282014856`) : 992 exécutés, 991 pass, 0 fail, 1 skip** ; consigne « 978/978 » non reproduite |
| « GHCI master vert » | Interprété « CI GitHub master verte » — run `44263112395` success sur `c638502` (matin) ; **fin de session : run `44282014856` success sur `ec94748`** (run intermédiaire `44281464810` rouge sur `0b69314` — §7.1) |
| « Assistant personnel owner » | **Livré** (PRs #151 route privée 404 non-owner / #152 écran owner-only, 2026-11-18) : présence du jour, leads, tickets ouverts/critiques, comptes en échec (emails masqués), dernières actions journal, mémo privé local |
| « refonte thème pharaonique (PR style/theme-nile) » | **Livré** (PR #155, 2026-11-18) : nuit du Nil/papyrus, Bodoni Moda/Fraunces, remap de jetons (voir limites dans la PR : palette de `/design-system` à synchroniser dans un lot dédié) |
| « magic-number, nested-ternary, else-after-return, css-important » | Non retrouvés dans le dépôt (sortie Herald externe présumée) — **RÉSOLU (2026-11-18)** : tri publié (`docs/HERALD-AUDIT-20261118.md`, 2026-11-18 ; `docs/security/hercules-audit.md`, 2026-11-17) ; correctifs mécaniques mergés (#157) et jetons alignés (#159) — §6 |
| Lead test `555565656` | Absent du dépôt (grep) ; donnée de prod ; **ne pas y toucher** — §3.D |
| « Faso Mode animations landing en cours » | Hors dépôt (frontend Faso Mode) ; freeze demandé par propriétaire — §3.E |
| « wizard dépôt analyse mergé (feat/wizard-client-analyse) » | **PR #164 MERGÉE le 2026-11-18T11:09:39Z** (merge `8dd942e`) ; à ~11:00Z elle était OPEN (état consigné en §7.4, conservé pour l'historique) ; bouton « Relier directement au projet Vercel » désormais dans `master` — prod non inspectée — §7.4/§7.10 |
| « build OK 106 pages » | Build **OK** (Next 16.4.6, CI `valider` `ec94748`) ; « 106 pages » **non retrouvé** dans les logs CI — §7.1 |
| « tests 978/978 » | **992 / 991 / 0 / 1 skip** (CI `44282014856`) — §7.1 |
| « friperie-app : bandeau « demandes non lues » + overlay entreprise (#12) » | **PR #12 MERGÉE** le 2026-11-18T10:07Z (merge `2a23a32`) ; bandeau statut `nouvelle` + overlay centré plein écran — §7.3 |
| « vitelli : bouton Contacter l'agence + overlay (#4 + Next 16.4.6 SecurityFatalError corrigée) » | **Non vérifiable depuis ce dépôt** (projet externe absent) — Next 16.4.6 confirmé **ici** ; le correctif vitelli est rapporté par la session, pas mesuré — §7.3 |
| « FasoMode : typecheck propre, 269 tests verts » | **Rapporté par la session de lancement, non relancés ici** ; `origin/master` = `80a6062` au 2026-11-18 — §7.3 |
