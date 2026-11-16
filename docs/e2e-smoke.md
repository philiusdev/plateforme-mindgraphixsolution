# E2E smoke — console d'administration

Cette page décrit la suite Playwright de la console (`tests/e2e/`). Elle est
volontairement modeste : elle verrouille la surface **sans compte de test**
(pages publiques, formulaire de connexion, refus de l'API). Elle ne joue
aucune authentification réelle.

## Ce qui est couvert, et ce qui ne l'est pas

| Spec | Couvre | Ne couvre pas |
| --- | --- | --- |
| `connexion.spec.ts` | Titre du document `/connexion`, formulaire e-mail, bouton « Recevoir mon lien de connexion », rendu des erreurs pour une adresse fausse **sans révéler si un compte existe** (anti-énumération) | Le parcours réel jusqu'au code personnel |
| `403-503-specs.spec.ts` | `GET /api/admin/journal` sans session → **401** ; `POST /api/admin/registre` sans en-tête `Origin` → **403** (contrôle du `proxy.ts`, avant la route) | La 503, les sessions expirées, les permissions `403` « droits insuffisants » |
| `protecion-config.ts` | Helpers partagés : `gotoAndWait(page, url)`, variables `PLAYWRIGHT_LOGIN_EMAIL` / `PLAYWRIGHT_LOGIN_PASSWORD` | — |

**Non couvert, par construction** : la connexion réelle (lien magique puis
code personnel) exige une boîte e-mail et un compte fournis par l'exploitation.
Aucune valeur de ce parcours n'est simulée en écriture. La suspension /
réactivation E2E, évoquée dans le cahier des charges, suit la même règle :
elle attend un compte de test et une boîte de test.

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

## Un vert veut dire quoi ? Un rouge veut dire quoi ?

**Vert** : la surface sans compte est saine — la page existe, le formulaire
existe, les erreurs sont génériques, et l'API refuse bien sans session. Rien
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

## Dépannage

| Symptôme | Cause / remède |
| --- | --- |
| « port 3000 is already used » | Un autre service écoute ; utiliser `PLAYWRIGHT_PORT=3100` (ci-dessus) |
| Spec 401 `skipped` « Supabase non configuré » | Le serveur n'a pas de configuration Supabase ; la locale `.env.local` ou les placeholders CI la fournissent |
| `playwright test` « too many tests found » depuis la racine | Vous avez supprimé le `playwright.config.ts` racine ; le restaurer (il réexporte `tests/e2e/playwright.config.ts`) |
| Premier chargement lent (`waiting on http://localhost:3000`) | Normal en `next dev` (compilation à la demande) : le `webServer` attend jusqu'à 180 s ; la suite, elle, dispose de 60 s par test et d'un retry |
| Chromium manquant (« executable doesn't exist ») | `npx playwright install chromium` |

## Structure des fichiers

```
tests/e2e/
  playwright.config.ts     webServer (`npm run dev`, port 3000 par défaut), baseURL, timeout 60 s, retries 1, viewport 1440×900
  connexion.spec.ts        page /connexion : titre, formulaire, bouton, erreurs anti-énumération (réseau simulé), spec « compte de test »
  403-503-specs.spec.ts    refus API sans session : 401 (GET journal), 403 (origine absente)
  protecion-config.ts      helpers partagés + variables PLAYWRIGHT_LOGIN_* (aucun secret dans le dépôt)
playwright.config.ts       racine : réexport pour `npx playwright test` (testDir = tests/e2e)
```
