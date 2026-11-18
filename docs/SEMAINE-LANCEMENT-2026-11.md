# Semaine de lancement 2026-11-23 — checklist honnête

> Document rédigé le **2026-11-18** depuis le worktree `docs/semaine-lancement` (branche `docs/semaine-lancement`, base `origin/master` = `c638502`, merge de la PR #149).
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

`/api/health` (relevé le 2026-11-18, ~1,7 s) : `status: "ok"`. Vérifications toutes `ok: true` : base de données, tables, tables `faso_mode`, tables `royal_shop`, **migrations**, privilèges hors RLS, boutiques joignables (sites : total 3, injoignables 0).
Nuance exacte : le JSON ne contient **pas** de clé littérale `migrations: true` ; la migration apparaît comme une entrée `{"nom":"migrations","ok":true,...}` dans `verifications[]`.

La sonde de santé exige la dernière migration livrée : `DERNIERE_MIGRATION_ATTENDUE = "202611180003"` (`app/api/health/route.ts`), cohérente avec la dernière migration du dépôt (`supabase/migrations/202611180003_presence_plateforme.sql`). Une base en dessous ferait échouer cette vérification. **Prod à jour en migration `202611180003` au 2026-11-18.**

### 1.2 Master et CI — OK

- `origin/master` = `c638502` — « Merge pull request #149 from philiusdev/fix/reset-uniquement-si-bloque ».
- CI GitHub sur ce commit : **verte** (run `44263112395`, `conclusion: success`, 2026-11-18T07:58Z). Runs précédents sur `8602705` (#148) et `4c59627` (#147) également verts.
- Suite au vert (après intégration PR #151–#157, 2026-11-18) : **977 exécutés, 976 pass, 0 fail, 1 skip préexistant** ; la console passe l'inactivité 30 → **60 min** avec bandeau « Rester connecté » (PR #156).

### 1.3 Sauvegarde de production — OK (avec nuance de source)

- Workflow `.github/workflows/sauvegarde-production.yml` (« Sauvegarde production (snapshot) ») : cron quotidien **03:17 UTC** + déclenchement manuel (`gh workflow run sauvegarde-production.yml --ref master -f confirmer=true`). Artefact conservé 30 jours, lecture seule.
- Run **`43959616615`** (2026-11-16T21:23Z, événement `workflow_dispatch`) : **success**. Log vérifié : `pg_dump` réussi sur le port 5432, artifact `sauvegarde-production-43959616615` (576 792 octets, SHA-256 `ddc42b68…`, rétention 30 j).
- Run planifié le plus récent : `44078029964` (2026-11-17T11:53Z, `schedule`) : **success**.
- **Restauration complète** testée dans un conteneur jetable (Postgres 17 Supabase), consignée dans `docs/ETAT-DU-PROJET.md` : dump régénéré (1 542 278 octets, 2 194 entrées TOC), **508 tables, 12 schémas** restitués ; comptages identiques à la prod (sites 3/3, tenants 4/4, `admin_authenticators` 1/1, `admin_audit_log` 173/173, `customer_activity` 66/66, `site_credentials` 6/6, `admin_recovery_codes` 0/0) ; les 157 erreurs de restauration sont strictement ACL, aucune perte de données.
- Nuance honnête : la vérification « 508 tables / 12 schémas / compteurs identiques » est **consignée dans `docs/ETAT-DU-PROJET.md`**, pas dans le log du run `43959616615` (qui atteste le snapshot et son artifact).

### 1.4 PRs mergées

- **25 PRs** mergées de #125 à #149 (vérifié via l'API GitHub le 2026-11-18 : `merged:>=2026-11-17T15:24:54Z` → exactement #125…#149).
- Le chiffre « 34 » des consignes n'a pas pu être reproduit tel quel ; 34 = #116…#149. **À CONFIRMER** (point de départ du compte).
- `master` contient, entre autres : #141 (présence client), #146 (notifications cloche), #149 (reset distant refusé si non bloqué).

---

## 2. Ce que le code fait seul (rien à faire)

### 2.1 Reset distant du code personnel — refusé si le compte n'est pas bloqué (PR #149)

`app/api/admin/security-phrase/reset/route.ts` (commit `675b1f4`, mergé via #149) : un administrateur ne peut faire remplacer le code 8 caractères d'un **autre** admin que si le compte cible est actuellement bloqué par les essais répétés (`locked_until` futur **ou** `failed_attempts >= 5` dans `admin_security_phrases`). Sinon → `403`. C'est du code mergé, testé en CI : **aucune action humaine requise**.

### 2.2 Changement de code personnel (auto-service)

Le titulaire change son propre code via `PATCH /api/admin/security-phrase` : **ancien code** vérifié (en-tête `x-admin-security-phrase`) + **nouveau code** + **confirmation** (`components/admin/reauthentification.tsx` — dialogue « modifier » ; `components/admin-dashboard.tsx` — `modifierPhraseSecurite`). Un tiers n'intervient pas ; le flux n'exige rien de la semaine de lancement.
La formulation « 3 phases » des consignes n'a pas été retrouvée telle quelle dans le dépôt ; le flux réel est celui décrit ci-dessus. **À CONFIRMER** si « 3 phases » désigne autre chose (roadmap connexion/2FA `docs/2FA-ADMIN.md` §4 découpe l'exigence TOTP en phases).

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

- **A. Double authentification des DEUX propriétaires** — `philippefaizsanon@gmail.com` **et** `ouattarabadior5@gmail.com`. App authenticator (Google Authenticator / Authy / compatible TOTP) sur **leurs** téléphones : console `/admin` → **Accès API** → **Double authentification (2FA)** → « Activer la 2FA » → saisir la clé → vérifier un code à 6 chiffres → **sauvegarder les 10 codes de récupération** (affichés une seule fois ; `docs/2FA-ADMIN.md` §3 ; table `admin_recovery_codes`, migration `202611160010`). Le code **ne peut pas** être fait à leur place (secret généré côté serveur, affiché une fois, lié à l'appareil). État constaté le 2026-11-16/17 (`docs/ETAT-DU-PROJET.md`) : `philippefaizsanon@gmail.com` → ligne `admin_authenticators` présente mais `verified = false` (désactivation suite incident du 2026-11-10, journal `admin_audit_log` entrée 159) ; `ouattarabadior5@gmail.com` → **aucune ligne**. `TOTP_ADMIN_POLICY=required` est posé en prod mais **sans effet** tant qu'aucun compte n'est `verified = true`. — Responsable : **les deux propriétaires (chacun pour son compte)** — Statut : **BLOQUÉE — téléphones requis.**
- **B. Royal Shop — catalogue et transport prêts au lancement** : créer ≥ 1 produit avec stock > 0 et saisir les transporteurs/villes (transport interurbain) dans `/admin`. **Mesure live du 2026-11-18** (sonde `https://friperie-app.vercel.app/api/health`, celle que la console interroge en §« Royal Shop dégradée ») : `status: "degraded"`, base `ok` ; `checks` : catalog **ok**, payments **ok**, pickup **ok**, **intercityShipping: "missing"** ; `counts` : `inStockProducts: 1`, `activePaymentMethods: 1`, `sellerCities: 1`, **`activeTransporters: 0`** ; `issues: ["intercityShipping"]`. Donc aujourd'hui : 1 produit en stock (pas « stock 0 »), catalogue/paiements/retrait OK, **0 transporteur actif → degraded**. (Les consignes annonçaient « 1 produit, stock 0, 0 transporteur » — la sonde live fait foi ; **À CONFIRMER** si la console affiche autre chose.) Après saisie : la sonde doit répondre `status: "ok"`. — Responsable : **propriétaire / exploitation Royal Shop (saisie métier)** — Statut : **BLOQUÉE — saisie métier requise** (le blocage courant est l'**interurbain sans transporteur actif**, pas le stock).
- **C. Wave / Orange Money — comptes marchands et micro-test avant activation définitive** : récupérer les comptes marchands (Wave Business + paiement Orange Money Web Payment), poser les credentials en variables d'environnement Vercel (Production), redeployer, puis faire **UN test de micro-transaction** (la spec prévoit un test ~10 CFA sur un espace jetable) **avant** de basculer `MGS_BILLING_PROVIDER=wave` (ou `orange_money`) définitivement. Spec complète : **`docs/PAIEMENTS-GO-LIVE.md`** (étapes 0→4 ; URLs de notification `https://plateforme-mindgraphixsolution.vercel.app/api/v1/billing/notification` ; `ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256` obligatoire). Codes concernés : `lib/billing/wave.ts`, `lib/billing/orange-money.ts`, `app/api/v1/billing/paiement/checkout`, `app/api/v1/billing/notification`, et le vérificateur `scripts/verifier-prestataires-paiement.mjs`. Ne jamais déclarer un paiement réussi sans notification **signée**. — Responsable : **propriétaire (comptes marchands + décision)** — Statut : **BLOQUÉE — comptes marchands requis.**
- **D. Rendez-vous client canary** : ne **pas** toucher au lead test **`555565656`** (absent du dépôt — grep effectué le 2026-11-18 ; c'est une donnée de production) — le propriétaire gère ce lead et le rendez-vous canary. Toute modification côté lead/prospection est hors périmètre de cette checklist. — Responsable : **propriétaire** — Statut : **EN ATTENTE — décision et gestion propriétaire.**
- **E. Faso Mode — animations de la landing** : en cours côté propriétaire (frontend Faso Mode, hors de ce dépôt). **FREEZE du code côté landing** tant que le propriétaire n'a pas validé : aucune PR de design/animation sur la landing Faso Mode, aucun "petit polish" non demandé, aucun merge de branches design touchant cette surface. — Responsable : **propriétaire (validation) + tout contributeur (gel)** — Statut : **BLOQUÉE — validation propriétaire requise ; freeze actif.**

---

## 4. Vérification quotidienne (à jouer chaque jour de la semaine de lancement)

1. **Sonde santé** : `curl -s https://plateforme-mindgraphixsolution.vercel.app/api/health` → attendre `status: "ok"` **et** la vérification `migrations` à `ok: true` (dans `verifications[]` — voir §1.1 pour la nuance de clé). Si `status != "ok"` ou `migrations` pas `ok: true` : ne pas livrer, diagnostiquer d'abord.
2. **CI GitHub sur master verte** : `gh run list --workflow=ci.yml --branch=master --limit=3` (dernier vert connu : run `44263112395` sur `c638502`, 2026-11-18T07:58Z). Le job CI inclut lint, typecheck, migrations:verifier, tests complets, Deno, build et E2E.
3. **GitHub Security (dépendances + secrets)** : **activé en partie** le 2026-11-18 — Dependabot alerts, correctifs de sécurité automatisés, secret scanning et push protection **activés** (API `repos/…/security_and_analysis`). Restent désactivés (non activables via API sur ce compte) : `secret_scanning_non_provider_patterns` et `secret_scanning_validity_checks`, et le code scanning (*no analysis found* — aucun workflow CodeQL). Le garde-fou dépendances complet est le couple CI `npm audit --omit=dev` (0 vulnérabilité) + Dependabot ; `docs/security/hercules-audit.md` reste le tri de référence.
4. **Sauvegarde prod visible** : `gh run list --workflow=sauvegarde-production.yml --limit=3` — le cron quotidien (03:17 UTC) doit montrer un run `schedule` en `success` (dernier : `44078029964`, 2026-11-17T11:53Z). Artefact téléchargeable 30 jours. En cas de doute : `gh workflow run sauvegarde-production.yml --ref master -f confirmer=true`.
5. **(Bonus, tant que B n'est pas faite)** Sonde Royal Shop : `curl -s https://friperie-app.vercel.app/api/health` → attendre `status: "ok"`. Toute autre valeur = action B toujours ouverte.

---

## 5. Risques ouverts

- **CVE picomatch (CVE-2026-112366, critique)** — **aucun correctif amont publié** (version maximale disponible 4.0.7 marquée « * »). `picomatch` est un transitif de **devDependencies** (ESLint → micromatch/fast-glob), jamais exécuté par Node en production ; `npm audit --omit=dev` remonte **0** vulnérabilité ; la CI l'exclut explicitement en attendant le correctif (`.github/workflows/ci.yml`, commentaire en ligne) ; tri consigné dans `docs/security/hercules-audit.md` (2026-11-17). Mitigation possible : **aucune**. Conduite à tenir : **surveiller** les releases amont ; ne pas « fixer » en forçant une version inexistante.
- **`royal-shop: degraded`** — la sonde Royal Shop répondra `degraded` tant que l'**action B** n'est pas faite (0 transporteur actif → `intercityShipping: "missing"`, mesuré le 2026-11-18). Le nom d'état « degraded » n'est pas un bogue : c'est le reflet honnête d'un catalogue sans transport interurbain opérationnel.
- **2FA non enrôlée (action A non faite)** — `TOTP_ADMIN_POLICY=required` est posé mais **inerte** tant qu'aucune ligne `admin_authenticators.verified = true` n'existe (les deux propriétaires : une ligne `verified = false`, une ligne absente — constat 2026-11-17, **à re-vérifier**). **Conséquence : aucun lancement public « prêt » n'est légitime sans A + B.**
- **GitHub Security activé partiellement** (§4.3) — Dependabot + secret scanning + push protection font maintenant garde côté GitHub ; il reste CodeQL et non-provider/validity (inactif via API). Le gate CI `npm audit --omit=dev` doublle la couverture.
- **1 test skip préexistant** (977 exécutés / 976 pass au matin du 2026-11-18 ; **992 exécutés / 991 passants / 0 échoué / 1 ignoré mesurés au HEAD courant `ec94748` par le worktree `docs/etat-20261118`, voir l'« Ajout du 2026-11-18 » dans `docs/ETAT-DU-PROJET.md`**) — sans incidence connue ; ne pas « réparer » en supprimant le skip sans comprendre.
- **4 577 problèmes cosmétiques** triés par Herald (`docs/security/hercules-audit.md`, 2026-11-17) — non bloquants ; ne pas les traiter en pleine semaine de lancement.
- **Sauvegardes** : les runs manuels `43913902013` (2026-11-16T17:01Z) et `43958540929` (2026-11-16T21:17Z) étaient en **échec** avant le correctif #115/#116 ; le quotidien passe depuis. Rester attentif aux échecs planifiés.

---

## 6. Décisions produit à prendre après lancement

- **Assistant personnel owner** — **Livré le 2026-11-18** (PRs **#151** route privée 404 non-owner / **#152** écran owner-only, onglet Synthèse ; `app/api/admin/assistant-personnel/route.ts`) : présence du jour, leads, tickets ouverts/critiques, comptes en échec (emails masqués), dernières actions du journal, mémo privé local. Tout non-propriétaire — même administrateur — reçoit un **404 indiscernable** d'une route inexistante (`requirePlatformPermission("dashboard.view")` + comparaison à `ADMIN_PROPRIETAIRE_EMAIL`). Corrige le « À CONFIRMER — non retrouvé dans le dépôt » consigné plus haut dans la journée (2026-11-18, `master` `ec94748`) ; la décision post-lancement restante est la gouvernance du mémo privé local, pas sa livraison.
- **Refonte thème pharaonique** — **Livré le 2026-11-18** (PRs **#155** `style/theme-nile` « Pharaonique nuit du Nil — repeinte complète de la console », mergée 08:43Z ; puis **#159** `style/theme-jetons-sync` « une seule source pour les jetons — nuit du Nil synchronisée partout », mergée 09:04Z : `globals.css` / `cockpit-design.css` / `app/design-system/jetons.ts` alignés, surcouche supprimée, tests réalignés). La vérification « branche/PR introuvable » consignée ce matin est dépassée : les branches ont existé et été fusionnées dans la journée. Reste, selon la PR : la palette de `/design-system` à synchroniser dans un lot dédié (limite consignée dans #155). Ne pas toucher pendant la semaine de lancement.
- **Backlog cosmétique Herald** — `magic-number`, `nested-ternary`, `else-after-return`, `css-important`. **Aucun résultat dans le dépôt** (grep le 2026-11-18) ; le tri Herald consigne « 4 577 problèmes cosmétiques » et renvoie au triage `docs/security/hercules-audit.md`. Ces règles proviennent vraisemblablement de la sortie de l'outil Herald (externe au dépôt). **À CONFIRMER** : périmètre, fichiers concernés, ordre de traitement — à planifier **après** lancement, jamais en pleine semaine.

---

## Annexe — sources et écarts constatés (transparence)

**Commandes rejouables (worktree `docs/semaine-lancement`, 2026-11-18)** :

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

**Écarts entre les consignes et les vérifications** (à ne pas lisser) :

| Consignes | Vérifié le 2026-11-18 |
| --- | --- |
| « 34 PRs mergées depuis #125 » | **25** (#125→#149, API GitHub) ; 34 = #116→#149 — **À CONFIRMER** |
| « Roy Shop » | Orthographe : **Royal Shop** |
| « 1 produit, stock 0, 0 transporteur » | Sonde live : `inStockProducts: 1`, `activePaymentMethods: 1`, `sellerCities: 1`, `activeTransporters: 0`, `intercityShipping: missing` → **degraded** (pas « stock 0 ») — **À CONFIRMER** si la console montre autre chose |
| « /api/health → migrations:true » | Pas de clé littérale ; `verifications[]` contient `{"nom":"migrations","ok":true}` ; `status: "ok"` |
| « rapport GitHub Security (dépendances+secrets) » | **Partiellement activé** le 2026-11-18 : Dependabot alerts + correctifs auto + secret scanning + push protection ; CodeQL/non-provider/validity non activables — §4.3 |
| « changement de code perso 3 phases » | **Livré** (PR #153, 2026-11-18) : code actuel → nouveau code → confirmation, bouton d'enregistrement verrouillé tant que non valide/identique |
| « backup quotidien restauré et vérifié (run 43959616615) » | Run vérifié `success` (snapshot + artifact 1,5 M) ; la **restauration** (508 tables / 12 schémas / compteurs identiques) est consignée dans `docs/ETAT-DU-PROJET.md`, pas dans ce log — §1.3 |
| « 962 tests verts » | Vérifié au 2026-11-18 : **977 exécutés, 976 pass**, 0 fail, 1 skip préexistant (après PR #151–#157) |
| « GHCI master vert » | Interprété « CI GitHub master verte » — run `44263112395` success sur `c638502` |
| « Assistant personnel owner » | **Livré** (PRs #151 route privée 404 non-owner / #152 écran owner-only, 2026-11-18) : présence du jour, leads, tickets ouverts/critiques, comptes en échec (emails masqués), dernières actions journal, mémo privé local |
| « refonte thème pharaonique (PR style/theme-nile) » | **Livré** (PR #155, 2026-11-18) : nuit du Nil/papyrus, Bodoni Moda/Fraunces, remap de jetons (voir limites dans la PR : palette de `/design-system` à synchroniser dans un lot dédié) |
| « magic-number, nested-ternary, else-after-return, css-important » | Non retrouvés dans le dépôt (sortie Herald externe présumée) — §6, **À CONFIRMER** |
| Lead test `555565656` | Absent du dépôt (grep) ; donnée de prod ; **ne pas y toucher** — §3.D |
| « Faso Mode animations landing en cours » | Hors dépôt (frontend Faso Mode) ; freeze demandé par propriétaire — §3.E |
