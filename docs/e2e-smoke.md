# E2E smoke — console d'administration

Cette page décrit la suite Playwright de la console (`tests/e2e/`) et le test
de charge léger (`tests/charge/`). Elle verrouille la surface **sans compte de
test** (pages publiques, formulaire de connexion, refus de l'API, en-têtes de
sécurité, sonde `/api/health`). Elle ne joue aucune authentification réelle.

## Ce qui est couvert, et ce qui ne l'est pas

| Spec                         | Couvre                                                                                                                                                                                                                                                                                                                                                                          | Ne couvre pas                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `connexion.spec.ts`          | Titre du document `/connexion`, formulaire e-mail, bouton « Recevoir mon lien de connexion », rendu des erreurs pour une adresse fausse **sans révéler si un compte existe** (anti-énumération)                                                                                                                                                                                 | Le parcours réel jusqu'au code personnel                                               |
| `403-503-specs.spec.ts`      | `GET /api/admin/journal` sans session → **401** ; `POST /api/admin/registre` sans en-tête `Origin` → **403** (contrôle du `proxy.ts`, avant la route)                                                                                                                                                                                                                           | La 503, les sessions expirées, les permissions `403` « droits insuffisants »           |
| `admin-sans-session.spec.ts` | `/` sans session → redirection vers `/connexion` ; les raccourcis d'onglet `/#sites`, `/#journal`, `/#announcements`, `/#billing`, `/#vitrine`, `/#security` → idem ; les **URLs inexistantes** `/sites`, `/journal`, `/annonces`, `/facturation`, `/vitrine`, `/securite` sans session → **404** générique, jamais une page d'admin (aucun `role="tablist"` rendu)             | Le rendu des onglets avec une vraie session (NON PROUVÉ)                               |
| `securite-headers.spec.ts`   | En-têtes de `/connexion` : CSP à nonce (`default-src 'self'`, `script-src … 'strict-dynamic'`, `script-src-attr 'none'`, `object-src 'none'`, `frame-ancestors 'self'`), nonce **différent à chaque réponse**, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Robots-Tag`, `Cache-Control: no-store`, HSTS, absence de `X-Powered-By` | La CSP des réponses JSON (volontairement absente du proxy), les en-têtes en HTTPS réel |
| `sante.spec.ts`              | `/api/health` répond en **moins de 15 s** (budget `maxDuration`), corps JSON lisible (`status` ∈ `ok`/`degrade`/`hs`), HTTP 200 ou 503                                                                                                                                                                                                                                          | Un 200 `ok` : exige une base joignable et à jour ; la CI ne la fournit pas             |
| `protecion-config.ts`        | Helpers partagés : `gotoAndWait(page, url)`, variables `PLAYWRIGHT_LOGIN_EMAIL` / `PLAYWRIGHT_LOGIN_PASSWORD`                                                                                                                                                                                                                                                                   | —                                                                                      |

**Important — structure réelle de la console** : la console d'administration
est une **page unique** rendue à `/` (`app/page.tsx` → `AdminDashboard`), à
onglets (`role="tablist"`, « Sections du centre de contrôle »). Il n'existe
**aucune route** `/sites`, `/journal`, `/annonces`, `/facturation`,
`/vitrine`, `/securite` : ces URLs répondent **404** (`app/not-found.tsx`).
L'accès y passe donc toujours par la redirection de `app/page.tsx` ou par une
404 — mais la propriété de sécurité
qui compte est testée des deux côtés : **aucune page d'administration n'est
rendue sans session**, que ce soit par redirection (`/` et `/#onglet`) ou par 404. Les specs le constatent ; ne pas les « adapter » si la console devient
multi-routes : ajouter alors les vraies routes au spec.

**Non couvert, par construction** : la connexion réelle (lien magique puis
code personnel) exige une boîte e-mail et un compte fournis par l'exploitation.
Aucune valeur de ce parcours n'est simulée en écriture. La suspension /
réactivation E2E, évoquée dans le cahier des charges, suit la même règle :
elle attend un compte de test et une boîte de test.

**Non couvert (NON PROUVÉ)** : chaque onglet principal du cockpit en réponse
200 + HTML, **avec** une session. Simuler une session factice est
expressément interdit ici ; activer le compte de test (voir plus bas) rend la
spec `connexion (avec compte de test)` active, mais n'ouvre pas les onglets de
données. Il reste donc NON PROUVÉ que `/` avec session rend bien 200 + HTML
complet avec ses quinze onglets — le test manuel reste requis, ou un futur
spec avec compte de test.

Les appels réseau du formulaire sont **interceptés et simulés**
(`page.route("**/api/admin/connexion")`) : la suite n'écrit aucune ligne dans
la base, n'envoie aucun e-mail, et rend le même résultat sur une machine
sans `.env.local`, en CI, ou sur un poste complet.

## Prérequis

- Node 22 et `npm ci` déjà faits (le dépôt installe `@playwright/test` en devDependency).
- Navigateur Chromium pour Playwright :

  ```bash
  npx playwright install chromium            # binaires seuls
  npx playwright install --with-deps chromium # avec les bibliothèques système (CI, Debian/Ubuntu)
  ```

## Lancer la suite

```bash
npm run test:e2e
```

Playwright démarre lui-même `npm run dev` et attend `http://localhost:3000`.
Deux façons de l'exécuter quand le port 3000 est déjà pris (un autre serveur,
un conteneur sur la machine) :

```bash
PLAYWRIGHT_PORT=3100 npm run test:e2e   # serveur d'aperçu sur 3100, baseURL alignée
```

`playwright.config.ts`, à la racine, réexporte la configuration de
`tests/e2e/playwright.config.ts` : c'est ce qui rend `npx playwright test
--list` utilisable depuis la racine (la configuration réelle vit dans
`tests/e2e/`, comme la convention du dépôt l'exige). Lancer `npm run test:e2e`
reste la voie recommandée.

## Tests de panne (mocks, hors Playwright)

`tests/echec-supabase.test.mjs`, `tests/echec-vercel.test.mjs` et
`tests/echec-github.test.mjs` simulent les pannes des dépendances
**sans aucun appel réseau** :

- **Supabase indisponible sur une route de lecture** (`/api/admin/journal`,
  `activite-clients` en appui par lecture de la source) : le gestionnaire
  `GET` appelle le vrai code de la route avec un client défaillant
  (adresse injoignable en local, ou base aux erreurs fixées par le faux
  client `tests/echec/faux-supabase.mjs`) et reçoit **503** avec
  `{"error":"Le journal est momentanément indisponible."}` — jamais un 2xx,
  jamais un tableau vide, jamais « réussi ». Le double d'infrastructure est
  posé par `tests/echec/loader.mjs` (hook de résolution node) : seuls
  `platform-admin-auth`, `admin-step-up-http`, `site-critical`,
  `comptes-fournisseurs` et `supabase-admin` sont substitués ; la logique
  métier testée est celle du dépôt, transpilée à l'exécution par le
  compilateur TypeScript livré avec le dépôt.
- **Vercel 500 sur la 1re étape de suspension** (lecture du projet) : la
  route `POST /api/admin/sites/archive` répond **503**
  (« … Rien n’a été modifié. ») et le faux client Supabase n'enregistre
  **aucune** écriture (ni `update` sur `sites`, ni `site_operations`, ni RPC
  d'audit). Les helpers de `lib/vercel-suspension.ts` (`poserSiteSuspended`,
  `listerDeploiementsProjet`, `redemarrerDepuisDernierReady`) lèvent une
  erreur explicite sur HTTP 500 — aucune liste vide, aucun redeployement
  tenté.
- **GitHub 403 sur une action de développement** (dispatch du workflow
  site-runner, suivi, annulation) : l'erreur **HTTP 403** remonte avec le
  message du service ; un refus n'est jamais digéré en « rien à faire » ni
  en succès.
- **Délai borné** : le `AbortSignal.timeout(8_000)` de la suspension et du
  site-runner fait échouer une requête muette avant 8 s (prouvé par un
  double `fetch` qui n'aboutit jamais) ; les délais de la route d'archivage
  (`DELAI_VERCEL_MS`) et de `lib/vercel-suspension.ts` restent sous 10 s.

Aucun de ces tests ne touche la production, la base, ou un compte réel.

## Charge légère locale

`tests/charge/charge-leger.mjs` (README dédié : `tests/charge/README.md`)
sonde une URL **localhost uniquement** — toute autre URL est refusée avant la
première requête — avec N=50 requêtes et une concurrence de 5 par défaut,
délai de 30 s par requête, TTFB min/moyenne/p50/p95/max et codes de statut en
console + une ligne CSV synthétique (le détail par requête via `--csv=/tmp/...`,
jamais dans le dépôt).

```bash
npm run build && npm start
node tests/charge/charge-leger.mjs --chemin=/connexion
node tests/charge/charge-leger.mjs --chemin=/api/health --n=50 --concurrency=5
```

### Chiffres locaux mesurés (novembre 2026)

Build local (`npx next build --webpack`, `npx next start -p 3100`), sans
`NEXT_PUBLIC_SUPABASE_URL` dans l'environnement de ce poste :

| URL           | N   | Conc. | TTFB min / moy. | TTFB p50 / p95  | TTFB max | Succès (codes)            | Codes  |
| ------------- | --- | ----- | --------------- | --------------- | -------- | ------------------------- | ------ |
| `/connexion`  | 50  | 5     | 67,6 / 105,0 ms | 99,9 / 143,5 ms | 150,3 ms | 50/50 (200-399)           | 200×50 |
| `/api/health` | 50  | 5     | 9,7 / 40,4 ms   | 35,6 / 73,7 ms  | 111,0 ms | 50/50 (`--codes=200,503`) | 503×50 |

Lecture honnête de ces chiffres :

- `/api/health` en local sans configuration Supabase n'exécute **pas** la
  sonde complète : `configurationSondeComplete()` est fausse, la réponse 503
  `hs` est construite immédiatement (et jamais mise en cache — seuls les
  constats non « hs » le sont). Les ~40 ms mesurés ne disent **rien** du coût
  de la sonde complète contre une base réelle.
- La sonde mesure en production 3–10 s (avant le cache 60 s de la sonde,
  `perf/api-health-cache`, déjà sur `master` — f2f9027) ; l'objectif ~200 ms
  **n'est pas validé en local**
  et **NON PROUVÉ** : il faudrait une base joignable avec des boutiques
  sondables, ou une mesure planifiée en production avec accord explicite.
- La charge sur la production est **NON PROUVÉE** : aucune mesure n'y est
  tentée depuis ce dépôt. Les chiffres ci-dessus viennent d'un build local.
- Sur ce poste, `next dev` / `next build` **Turbopack** échouent à résoudre
  `node_modules` (lien symbolique vers le dépôt parent, root Turbopack = le
  worktree) : le build local a été fait avec `--webpack` et le serveur servi
  par `next start`. En CI (avec `npm ci`), rien ne change.

## Un vert veut dire quoi ? Un rouge veut dire quoi ?

**Vert** : la surface sans compte est saine — la page existe, le formulaire
existe, les erreurs sont génériques, l'API refuse bien sans session, les
en-têtes de sécurité sont posés, et la sonde répond dans son budget. Rien
de plus. Un vert n'atteste **pas** que la connexion fonctionne.

**Vert avec « compte de test absent »** : la spec `connexion (avec compte de
test)` est affichée dans le rapport avec l'annotation `compte de test absent`
(et une ligne de console). Elle n'a pas exercé le parcours réel ; elle est
verte parce que l'exploitation n'a pas fourni de compte. Ceci est un choix
documenté : la branche `master` ne casse pas faute de secrets.

**Rouge sur la spec 401** : la garde `requirePlatformAdmin` ne refuse plus
l'accès anonyme comme prévu, ou le serveur répondait 503. Voir « Dépannage ».

**Rouge sur « titre du document » ou « formulaire »** : `/connexion` a changé
(libellé du bouton, `metadata.title`) — mettre à jour le spec en même temps
que le changement.

**Rouge sur l'anti-énumération** : le formulaire trahit l'existence d'un
compte pour une adresse fausse. C'est un défaut de sécurité : ne pas
« adapter » le test, corriger la fuite.

**Rouge sur `admin-sans-session`** : la racine ou un raccourci d'onglet
affiche l'administration sans session, ou une URL admin inconnue rend autre
chose qu'une 404. C'est un défaut d'accès : inspecter côté serveur avant
tout.

**Rouge sur `securite-headers`** : CSP absente ou sans nonce (proxy mal
branché), en-tête fixe manquant (`next.config.ts` modifié), `Cache-Control`
relâché, ou nonce réutilisé entre réponses (la CSP ne protège alors plus rien).

**Rouge sur `sante`** : la sonde dépasse son budget de 15 s, répond autre
chose que 200/503, ou ment sur son statut.

## Activer le compte de test

Le parcours réel s'active sans modification de code :

```bash
PLAYWRIGHT_LOGIN_EMAIL=admin@example.com \
PLAYWRIGHT_LOGIN_PASSWORD='…code personnel…' \
npm run test:e2e
```

En CI : déclarer `PLAYWRIGHT_LOGIN_EMAIL` et `PLAYWRIGHT_LOGIN_PASSWORD` dans
les secrets du dépôt, puis les exporter dans l'étape `test:e2e` du workflow.
Tant qu'ils manquent, la spec concernée se marque passée avec le message
« compte de test absent » et le job reste vert — **volontairement**.

## BLOQUÉ — ce qui manque encore

- **`PLAYWRIGHT_LOGIN_EMAIL` / `PLAYWRIGHT_LOGIN_PASSWORD` en CI** : les
  secrets ne sont pas configurés. Tant qu'ils manquent, la connexion réelle
  (lien magique → code personnel, `/connexion/termine`) n'est PAS prouvée ni
  en local ni en CI, et les onglets du cockpit avec session non plus. C'est
  BLOQUÉ par l'exploitation, pas par le code.
- **Suspension / réactivation E2E** : suit la même règle. Les tests unitaires
  et d'échec (`tests/echec-vercel.test.mjs`) couvrent les branches d'erreur
  sans toucher Vercel ; le parcours réel reste BLOQUÉ faute de compte de test
  et de projet Vercel de recette.
- **Charge sur la production** : NON PROUVÉE (jamais sondée, jamais
  bombardée). Seule mesure de référence côté exploitation : 3–10 s sur
  `/api/health` avant le cache 60 s.
- **`X-Powered-By`** : absent par configuration (`poweredByHeader: false`) ;
  si un proxy devant Next.js en repose un, vérifier la couche proxy — ce spec
  voit la réponse directe de Next.js uniquement.

## La 503, mesurée

Sans `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` (par exemple
un `npm run dev` lancé après avoir masqué `.env.local`), la garde refuse
**avant** de lire la session : `/api/admin/journal` répond
`503 {"error":"L'accès administrateur n'est pas configuré."}`. Le workflow CI
pose donc des placeholders **non secrets** sur l'étape E2E pour rendre le
401 déterministe ; localement, `.env.local` fait de même. Si vous voyez la
spec 401 en `skipped` avec ce message, votre serveur tourne sans configuration
Supabase.

Vérifié localement (novembre 2026) :

- avec `.env.local` présent : `401 {"error":"Connexion requise."}` — 0,16 s, sans appel réseau externe ;
- sans aucune configuration : `503` ;
- avec des placeholders (`https://placeholder.supabase.co`) : `401`, sans appel réseau externe.

En-têtes de sécurité sur `/connexion` : mesurés localement (novembre 2026,
serveurs de développement et de build) :

- `Content-Security-Policy` : posée par `proxy.ts` à chaque document, nonce
  32 hex différent d'une réponse à l'autre (spec `securite-headers`) ;
- `Strict-Transport-Security` : **transmise en local aussi**
  (`max-age=63072000; includeSubDomains`) — `next.config.ts` la pose sur
  toutes les réponses, pas seulement en production ; un navigateur ignore
  l'en-tête sur une origine en clair et l'honore sur l'HTTPS de production ;
- `Cache-Control: no-store` sur `/connexion` (page dynamique ; le bloc `next.config.ts` pose `private` en plus mais la page domine) : posée par
  `next.config.ts` ;
- `X-Powered-By` : absente (`poweredByHeader: false`).

## Dépannage

| Symptôme                                                     | Cause / remède                                                                                                                                 |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| « port 3000 is already used »                                | Un autre service écoute ; utiliser `PLAYWRIGHT_PORT=3100` (ci-dessus)                                                                          |
| Spec 401 `skipped` « Supabase non configuré »                | Le serveur n'a pas de configuration Supabase ; la locale `.env.local` ou les placeholders CI la fournissent                                    |
| `playwright test` « too many tests found » depuis la racine  | Vous avez supprimé le `playwright.config.ts` racine ; le restaurer (il réexporte `tests/e2e/playwright.config.ts`)                             |
| Premier chargement lent (`waiting on http://localhost:3000`) | Normal en `next dev` (compilation à la demande) : le `webServer` attend jusqu'à 180 s ; la suite, elle, dispose de 60 s par test et d'un retry |
| Chromium manquant (« executable doesn't exist »)             | `npx playwright install chromium`                                                                                                              |
| Spec `admin-sans-session` rouge sur les 404                  | Une route `/sites` (etc.) a été ajoutée : l'adapter pour vérifier sa redirection vers `/connexion`, pas la 404                                 |

## Structure des fichiers

```
tests/e2e/
  playwright.config.ts     webServer (`npm run dev`, port 3000 par défaut), baseURL, timeout 60 s, retries 1, viewport 1440×900
  connexion.spec.ts        page /connexion : titre, formulaire, bouton, erreurs anti-énumération (réseau simulé), spec « compte de test »
  403-503-specs.spec.ts    refus API sans session : 401 (GET journal), 403 (origine absente)
  admin-sans-session.spec.ts  racine et raccourcis d'onglets sans session → /connexion ; URLs /sites…/securite → 404, jamais l'admin
  securite-headers.spec.ts  en-têtes de /connexion : CSP à nonce (et nonce variable), en-têtes fixes, no-store, HSTS, pas de X-Powered-By
  sante.spec.ts            /api/health : budget 15 s, statut JSON lisible (ok/degrade/hs), HTTP 200 ou 503
  protecion-config.ts      helpers partagés + variables PLAYWRIGHT_LOGIN_* (aucun secret dans le dépôt)
tests/charge/
  charge-leger.mjs        sonde localhost (50 GET, concurrence 5), TTFB min/moy/p50/p95/max, CSV optionnel hors dépôt
  README.md               garde-fous, usage, mesure de référence
tests/echec/
  loader.mjs              hook de résolution node (alias @/, next/server.js, transpilation TS via le compilateur du dépôt)
  faux-supabase.mjs       client Supabase d'enregistrement (aucune écriture possible sans être vue)
  stubs/                  doubles : platform-admin-auth, admin-step-up-http, site-critical, comptes-fournisseurs, supabase-admin
tests/echec-supabase.test.mjs  lecture journal : base injoignable → 503, faux timeout → 503, jamais de « réussi »
tests/echec-vercel.test.mjs    Vercel 500 (1re étape suspension) → 503 rien de modifié ; helpers vercel-suspension ; délais ≤ 8 s
tests/echec-github.test.mjs    GitHub 403 sur dispatch/suivi/annulation du workflow → erreur propagée
playwright.config.ts       racine : réexport pour `npx playwright test` (testDir = tests/e2e)
```

## E2E avec authentification complète (connexion locale uniquement)

Spec `connexion-locale.spec.ts` — parcours admin complet contre une instance
Supabase locale **jetable** (jamais la production) :

1. `/connexion` — demande d'un lien de connexion pour le compte de test ;
2. le mail est capturé par Mailpit local ;
3. clic sur le lien → vérification → "Étape 2" ;
4. création du code confidentiel (premier accès) ;
5. redirection vers `/` — Vue d'ensemble visible.

Le test se marque **skip** sans `E2E_LOCAL=1` et/ou sans instance locale ; il
n'exécute jamais d'authentification réelle contre le projet lié ni la production.

### Mise en place

    cp -a <repo> /tmp/mgs-e2e
    cd /tmp/mgs-e2e
    # config.toml : project_id "mgs-e2e-isole", ports api=54421, db=54422,
    #               studio=54423, inbucket=54424, smtp_port=54425
    supabase start
    # supabase status -> URL, ANON_KEY, SERVICE_ROLE_KEY locaux
    docker exec supabase_dev_mgs-e2e-isole psql -U postgres -d postgres \
      -c "insert into public.platform_admins(email,role) values ('proprietaire-e2e@example.local','owner')"
    PORT=3100 NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421 \
      NEXT_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY> \
      SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY> \
      npx next build --webpack && npx next start -p 3100
    cd /home/philiusdev/Projects/plateforme-mindgraphixsolution
    E2E_LOCAL=1 PLAYWRIGHT_PORT=3100 PLAYWRIGHT_BASE_URL=http://127.0.0.1:3100 \
      npx playwright test connexion-locale --reporter=list
    # nettoyage après coup : supabase stop && rm -rf /tmp/mgs-e2e
