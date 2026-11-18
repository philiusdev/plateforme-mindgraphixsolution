# Audit Herald — triage du rapport du 2026-11-17

**Date du document** : 2026-11-18
**Auteur** : agent `herald-audit-doc` (subagent)
**Portée** : `docs/HERALD-AUDIT-20261118.md` uniquement — **aucun code modifié** (ni source, ni tests, ni formatage).
**Point de travail** : worktree `/tmp/mgs-agent-herald-doc`, branche `docs/herald-audit`, basé sur `origin/master` = `c638502` (Merge PR #149). Dépôt en lecture seule pour le reste.

## Préambule — sources et limites

Le rapport Herald (17/11/2026 : **723 fichiers, 4 579 problèmes, note C+ 73/100**) n'est **pas archivé dans le dépôt** (vérifié : `find . -iname '*herald*'` ne retourne aucun rapport ; `grep -rn -E '4579|723 fichiers|73/100'` ne retourne rien). Les chiffres du rapport cités ici proviennent de l'extrait communiqué au moment de la rédaction ; ils sont recopiés tels quels et marqués « rapporté ». Les faits vérifiables (git, npm, lecture des sources) sont marqués « mesuré » ou « vérifié ».

- La somme annoncée 4 579 n'est **pas retrouvée** dans l'extrait détaillé fourni : le sommaire par catégorie fait 4 578 (écart de 1, non expliqué dans l'extrait — cf. §1.2).
- La liste des règles détaillée en §2 totalise **4 076** problèmes sur les 4 579 (soit 503 non ventilés dans l'extrait) — cf. §2.1. Aucun chiffre n'est inventé pour combler l'écart.
- La CI de l'instant n'a pas été relancée : le document ne présente **aucune nouvelle mesure** (pas de tsc, pas de tests, pas de build). L'état « 962 tests verts sur master » est **rapporté par l'équipe**, non revérifié ici.
- Les 4 worktrees d'agents sœurs (`/tmp/mgs-agent-herald-*`) ont été inspectés en lecture seule pour l'état réel des « branches sœurs » — cf. §2.9. C'est un fait marquant de ce document : **le briefing supposait des branches `fix/herald-*` mergées ; aucune n'existe sur `origin`, et les quatre branches locales n'ont aucun commit.**

---

## 1. Résumé chiffré du rapport par catégorie

### 1.1 Ventilation officielle (extrait du rapport, 2026-11-17)

| Catégorie   | Problèmes | Part du total (÷4 579) | Lecture                                        |
| ----------- | --------: | ----------------------: | ---------------------------------------------- |
| Sécurité    |         4 |                  0,09 % | inclut CVE picomatch (2 sites signalés)        |
| Qualité     |     4 480 |                 97,84 % | l'essentiel du bruit — stylistique/structurel  |
| Versioning  |         0 |                  0,00 % | rien à signaler                                |
| DevOps      |        22 |                  0,48 % | outillage/CI — aucun runtime                   |
| Pattern     |        61 |                  1,33 % | non ventilées dans l'extrait                   |
| Dépendances |         1 |                  0,02 % | 1 advisory (picomatch) — confirmé bloqué amont |
| Tests       |        10 |                  0,22 % | non ventilées dans l'extrait                   |
| **Total**   | **4 578** |                  99,98 % | **écart −1 vs 4 579 annoncé**                  |

### 1.2 L'écart de 1

`4 + 4 480 + 0 + 22 + 61 + 1 + 10 = 4 578`. Le rapport annonce 4 579. Trois explications plausibles, aucune vérifiable dans le dépôt : (a) un problème non catégorisé, (b) un arrondi, (c) une coquille du rapport. **Aucune n'est supposée ailleurs dans ce document** : tous les totaux de pourcentage utilisent 4 579 comme dénominateur (total annoncé) et le sommaire catégorie fait 4 578 — l'écart est signalé, pas masqué.

### 1.3 Le vrai signal parmi le bruit

Sur 4 579 problèmes : **0 fuite de secret confirmée** (2 `private-key-block` = regex de masquage, cf. §2.2), **0 faille applicative exploitable en production** confirmée, **1 advisory** sans correctif publié (CVE-2026-112366 / GHSA-fc5q-39xc-vjpf, cf. §2.10), **0 vulnérabilité en production** (`npm audit --omit=dev` = **0 vérifié**). En contrepartie : 4 480 de Qualité, dont la majorité est cosmétique ou structurelle (entrées de framework jamais importées). La note C+ 73/100 doit se lire comme un indicateur de **discipline de surface**, pas de sécurité.

---

## 2. Tableau maître des règles

**Conventions** : « mesuré » = compté dans le worktree au 2026-11-18 ; « rapporté » = chiffre du rapport Herald fourni dans l'extrait (non revérifiable exhaustivement — le rapport brut n'existe pas dans le dépôt) ; « briefing » = consigne communiquée à la rédaction. Les verdicts reflètent l'état réel constaté, pas l'intention.

### 2.1 Comptabilisation globale par verdict

| Verdict                                    | Règles (sites)                                       |    Sites | Part (÷4 579) |
| ------------------------------------------ | ---------------------------------------------------- | -------: | ------------: |
| CORRIGÉ (livré, PR #144)                   | unused-import                                        |       55 |        1,20 % |
| FAUX POSITIF                               | private-key-block (2), unused-export (485), orphan-module (257) |       744 |       16,25 % |
| REPORTÉ — refactor différé                 | long-line (1 613), high-complexity (319), function-too-long (258), high-cognitive-complexity (194), deep-nesting (10), max_file_lines (69) |     2 463 |       53,78 % |
| REPORTÉ — io-in-loop (télémétrie requise)  | io-in-loop                                           |      143 |        3,12 % |
| **NON LIVRÉ** — branches sœurs vides       | blocking-sync-io (8) + 11 règles intermédiaires      |      185 |        4,04 % |
| BLOQUÉ AMONT                               | CVE picomatch (2 sites / 1 advisory)                 |         2 |        0,04 % |
| REPORTÉ — backlog cosmétique (liste en fin)| magic-number (211), nested-ternary (192), else-after-return (34), todo_fixme (2), css-important-overuse (45) |      484 |       10,57 % |
| Non ventilées dans l'extrait fourni        | Tests 10 + DevOps 22 + Pattern 61 + Sécurité 4 + 1 (écart) + divers |      503 |       10,99 % |
| **Total détaillé + non ventilé**           | **29 règles détaillées**                             | **4 579** |    **100 %**  |

Détail des 185 « NON LIVRÉ » : quadratic-loop 28 + unused_vars 84 + unused-parameter 7 + unhandled-promise 7 + empty-catch 36 + loose-equality 5 + jsx-missing-key 3 + unreachable 3 + return-in-finally 1 + spread-in-reducer 2 + json-deep-clone 1 + blocking-sync-io 8 = **185** (12 règles). Détail des 2 463 « REPORTÉ — refactor » : 1 613 + 319 + 258 + 194 + 10 + 69 = **2 463** (6 règles). Détail cosmétique : 211 + 192 + 34 + 2 + 45 = **484** (5 règles).

**Lecture honnête** : sur 4 579 problèmes, **55 (1,2 %) sont réellement résolus** (PR #144), **744 (16,2 %) sont des faux positifs documentés**, **67,5 % sont reportés** (2 606 refactor/télémétrie + 484 cosmétique — sans bénéfice net cette semaine), **185 (4,0 %) étaient supposés corrigés mais ne le sont pas** (§2.9), **2 sont une CVE sans correctif publié** (§2.10) — et **503 (11,0 %) ne sont pas détaillés** dans l'extrait fourni, donc non traités ici.

### 2.2 `private-key-block` ×2 — FAUX POSITIF (confirmé, mesuré)

| Site                              | Contenu réel (ligne vérifiée)                                                                                                       | Verdict        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `lib/admin-journal-lecture.ts:176` | `/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/` — **regex de détection** dans `VALEUR_SECRET_TECHNIQUE: RegExp[]`, cible les motifs de clés pour les expurger du journal de sortie | FAUX POSITIF   |
| `lib/masquer-secrets.mjs:8`        | `/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g` — **regex de masquage**, rend `[SECRET MASQUÉ]` | FAUX POSITIF   |

Le dépôt **ne contient aucune clé privée** (vérifié : la recherche `-----BEGIN` dans tout l'arbre ne retourne que ces deux regex, la garde `scripts/verify-hercules-false-positives.mjs`, et un fixture de test synthétique `tests/github-source-safety.test.mjs:94` — corps `"sensitive key body"`, aucune clé réelle). Les deux fichiers **détectent** des motifs de clés **pour les masquer**, ils n'en émettent ni n'en stockent. Le test de garde `tests/hercules-false-positives.test.mjs` et le script `scripts/verify-hercules-false-positives.mjs:52-53` imposent cette propriété en CI.

### 2.3 `unused-import` ×55 — CORRIGÉ (PR #144, mesuré)

| Élément            | Détail                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Sites rapportés    | 55 (l'extrait inclut la mention « … et 25 autres »)                                                                   |
| Correction livrée  | PR #144 « fix(herald): supprimer les imports inutilisés (25 fichiers), aucune logique modifiée » — commit `a6befdd`, mergé dans `c638502` ; diff mesuré : **25 fichiers, +13 / −35**, aucune logique                                       |
| Reliquat           | Le solde signalé (30 sites au-delà des 25 fichiers, ou doubles comptages) = **double comptage de l'outil**, documenté dans `docs/security/hercules-audit.md` §5 (660 « imports inutilisés » rapportés, « très largement faux positifs ») |
| Verdict            | **CORRIGÉ** pour ce qui était atteignable sans risque ; aucun import supplémentaire n'a été supprimé au-delà de PR #144 |

Rien n'empêche de relancer l'outil plus tard sur le périmètre exact de PR #144 pour solder le compte ; aucune suppression « à l'aveugle » n'a été tentée.

### 2.4 `unused-export` ×485 / `orphan-module` ×257 — FAUX POSITIFS structurels (mesurés en partie)

**Verdict : FAUX POSITIF structurel — PAS DE SUPPRESSION POSSIBLE. Documenté, non actionnable.**

Le rapport compte comme « orphelins » des entrées de framework qui ne sont **jamais importées par construction** :

- **`app/api/**/route.ts` = 143 fichiers mesurés** (trouvés dans le worktree). Next.js (App Router) les invoque par convention de chemin ; aucun `import` n'existe ni n'est requis. Mêmes remarques pour `app/**/page.tsx` (4), `layout.tsx` (1), `loading.tsx` (1), `error.tsx` (1), `not-found.tsx` (1) — entrées par convention.
- **28 scripts/services `.mjs`** (trouvés dans `scripts/` + `services/`) sont des **points d'entrée CLI/CI** (`verifier-migrations.mjs`, `verify-hercules-false-positives.mjs`, `detect-account-duplicates.mjs`…) exécutés par `node`, pas importés.
- **`export *` : 0 occurrence mesurée** dans `lib app components hooks services scripts` — l'argument « dead-export réexporté » du rapport n'a pas de support direct ici ; en revanche 4 fichiers utilisent **`next/dynamic`** (`components/admin/panneau-developpement.tsx`, `components/admin/fiche-site.tsx`, `components/admin/comptes-fournisseurs.tsx`, `components/admin-dashboard.tsx` — mesurés), chargement à la demande **invisible** pour une analyse de portée statique naïve.
- L'audit précédent (`docs/security/hercules-audit.md` §5, PR #143) avait déjà tranché : « 742 orphelins » étaient comptés de la même façon — la console utilise `dynamic()` et des chemins `@/` ; l'outil ne voit pas les références inter-panneaux. **Même conclusion pour les 257 + 485.**

Supprimer ces « exports inutilisés » casserait le routage (143 routes), l'outillage CI et les écrans à chargement différé. **Action : aucune. Toute suppression proposée par l'outil est à rejeter.**

### 2.5 `long-line` ×1 613 — REPORTÉ (ne pas corriger en bloc)

**Verdict : REPORTÉ — correction ciblée uniquement, aucun formatage en masse.**

- Le dépôt est volontairement en français avec des paragraphes de JSDoc explicatifs : compter des lignes > 120 est un signal de style, pas de dette.
- **Mesure brute repo (2026-11-18)** : 3 102 lignes > 120 colonnes sur 306 fichiers (types .ts/.tsx/.mjs/.css/.yml/.json/.md confondus), 4 231 lignes 101–120 sur le même périmètre — l'écart avec les 1 613 de Herald vient du périmètre/seuil de l'outil (non divulgué dans l'extrait). Ne pas tenter de « faire coïncider » les chiffres.
- **La suite de tests assert des chaînes exactes dans les sources** : 130 des 144 fichiers `tests/*.test.mjs` contiennent des chaînes littérales ≥ 80 caractères (1 567 chaînes mesurées), et 4 328 appels `assert.*` au total dans `tests/` — 67 fichiers y lisent des sources via `readFileSync`. Le chiffre de **293 assertions** rapporté dans l'extrait est cohérent avec ce périmètre (mesuré ici : non exhaustif, l'extrait ne détaille pas la méthode). Un reformatage des sources casserait une partie de ces assertions.
- **Prettier a déjà été appliqué hors sources** : PR #148 (`7645c27`, mergée) — **32 `.md`, 2 `.json` (`tsconfig.json`, `vercel.json`), 1 `.yml` (`diagnostic-admin.yml`), 1 `.prettierignore` — zéro source `.ts`/`.tsx`/`.mjs` touchée** (mesuré via `git show --name-only`).
- **Règle pour la suite** : corriger `long-line` **uniquement fichier par fichier, déjà reformaté, avec `npm run test:admin` + suite complète en critère de sortie**. Sinon : reporter. Aucune PR « long-line globale » n'est acceptable.

### 2.6 Famille complexité — REPORTÉ (pas de refonte cette semaine)

| Règle                        | Sites (rapporté) | Verdict | Raison                                                     |
| ---------------------------- | ---------------: | ------- | ---------------------------------------------------------- |
| `high-complexity`            |              319 | REPORTÉ | Refonte = extractions sur fichiers sans filet complet      |
| `function-too-long`          |              258 | REPORTÉ | Idem — p.ex. `app/api/admin/sites/suppression/route.ts` (1 277 lignes mesurées) |
| `high-cognitive-complexity`  |              194 | REPORTÉ | Idem                                                       |
| `deep-nesting`               |               10 | REPORTÉ | Idem                                                       |
| `max_file_lines`             |               69 | REPORTÉ | Idem                                                       |
| **Sous-total**               |          **850** | —       | **Tests d'abord, lots ciblés de 1–3 fichiers, jamais l'ordre de l'audit** |

L'état CI rapporté (« 962 tests verts sur master », contexte d'équipe, non revérifié ici) ne doit **pas** être mis en danger pour cocher des cases d'audit. Ces règles sont légitimes sur le fond : elles valent la peine d'être traitées en lots futurs, avec couverture de tests renforcée avant chaque extraction. **Risque > bénéfice cette semaine de lancement.**

### 2.7 `io-in-loop` ×143 — REPORTÉ (demande télémétrie + jugement par site)

**Verdict : REPORTÉ — un jugement par site (N+1 réel vs parallélisation vs ordre séquentiel intentionnel) avec télémétrie. Aucun traitement en masse.**

Heuristique mesurée (découpage approximatif des blocs `for`/`while`, comptage des `await` internes — **pas une mesure Herald**) : **58 fichiers** contiennent au moins un `await` dans une boucle. Les pires fichiers **hors tests**, candidats à un lot suivant :

| # | Fichier                                  | Lignes (mesurées) | `await` dans boucles (heuristique) | Note de triage                                                       |
| -- | ---------------------------------------- | ----------------: | ---------------------------------: | -------------------------------------------------------------------- |
| 1 | `app/api/admin/sites/suppression/route.ts` |            1 277 |                                 23 | Suppressions en cascade — ordre et contraintes FK probablement intentionnels ; paralléliser impose \`Promise.all\` + rollback par étape |
| 2 | `app/api/admin/sites/[siteId]/assistant/route.ts` |   963 |                                  9 | Boucle d'outils de l'assistant — exécution séquentielle délibérée (chaque outil dépend du précédent) |
| 3 | `lib/tenant-public-access.ts`            |              553 |                                  9 | Vérifications tenant multi-étapes — N+1 probable, à mesurer           |
| 4 | `app/api/admin/sites/deploy/route.ts`    |          1 468 |                             5 | Déploiement multi-étapes — séquençage intentionnel probable           |
| 5 | `components/admin/reauthentification.tsx` |            431 |                                  5 | Boucle côté client — à vérifier si réseau ou rendu                    |
| 6 | `lib/jobs/queue.ts`                      |              559 |                                  5 | Traitement de file — concurrence à borner explicitement                |
| 7 | `lib/site-public-verification.ts`        |              391 |                                  5 | Sondes par site — candidat `Promise.all` si indépendance prouvée       |
| 8 | `lib/jobs/worker.ts`                     |              459 |                                  4 | Worker — même analyse que queue                                        |
| 9 | `lib/workflow/rules.ts`                  |               96 |                                  4 | Évaluation de règles — dépendances inter-règles à cartographier        |
| 10 | `services/site-runner/server.mjs`       |              348 |                                  4 | Sandbox site-runner — vérifier portée et sérialisation                 |
| 11 | `services/site-runner/github-hosted-runner.mjs` |        298 |                                  4 | Idem                                                                   |

(Les e2e `tests/e2e/*.spec.ts` et `tests/admin-step-up.test.mjs` figurent aussi en haut du classement brut — normal pour des tests séquentiels ; **exclus du lot correctif**.)

**Pour le lot suivant** : partir de `lib/tenant-public-access.ts` et `lib/site-public-verification.ts` (N+1 probables), télémétrie sur le volume réel d'appels, et `Promise.all` borné (p. ex. 5 concurrences) seulement après preuve d'indépendance. Pour `suppression/route.ts` : **ne pas toucher sans tests de cascade d'abord**.

### 2.8 `unhandled-promise`, `empty-catch` et le reste — NON LIVRÉ (voir §2.9)

Les 11 règles intermédiaires listées dans l'extrait comme « corrigées par les branches sœurs » (quadratic-loop 28, unused_vars 84, unused-parameter 7, unhandled-promise 7, empty-catch 36, loose-equality 5, jsx-missing-key 3, unreachable 3, return-in-finally 1, spread-in-reducer 2, json-deep-clone 1) ne sont **pas livrées** à la date de ce document — analyse complète en §2.9.

### 2.9 Vérification des « branches sœurs fix/herald-* » — résultat : absentes / vides

L'extrait supposait ces corrections « corrigées par les branches sœurs fix/herald-* (références aux PR merge) ». **Vérification `git branch -r`, `git branch --list`, `git rev-parse` (2026-11-18) :**

| Branche                          | Présente sur `origin` ? | Commits vs `origin/master` | Mergée ? | Verdict                  |
| -------------------------------- | ----------------------- | --------------------------: | -------- | ------------------------ |
| `feat/herald-etape-3-mechanical` | **oui**                 |                     mergés  | **oui (PR #144)** | CORRIGÉ — imports uniquement (§2.3) |
| `feat/prettier-non-source`       | **oui**                 |                     mergés  | **oui (PR #148)** | CORRIGÉ — hors sources uniquement (§2.5) |
| `fix/herald-bug-reels`           | non                     | 0 (locale, `c638502`)       | non      | **VIDE — rien livré**    |
| `fix/io-bloquant-scripts`        | non                     | 0 (locale, `c638502`)       | non      | **VIDE — rien livré**    |
| `fix/boucles-quadratiques`       | non                     | 0 (locale, `c638502`)       | non      | **VIDE — rien livré**    |
| `chore/herald-inutilises`        | non                     | 0 (locale, `c638502`)       | non      | **VIDE — rien livré**    |

Worktrees d'agents sœurs inspectés (`/tmp/mgs-agent-herald-bugs`, `-io`, `-quad`, `-unused`) : tous sur `c638502` avec **zéro commit et zéro fichier modifié** à l'heure de la vérification. Aucun `origin/fix/herald-*` n'existe. Les quatre branches locales sont des **worktrees réservés**, pas des travaux livrés.

**Conséquences — les 12 règles effectivement NON LIVRÉES** (185 sites) : `quadratic-loop` 28 · `unused_vars` 84 · `unused-parameter` 7 · `unhandled-promise` 7 · `empty-catch` 36 · `loose-equality` 5 · `jsx-missing-key` 3 · `unreachable` 3 · `return-in-finally` 1 · `spread-in-reducer` 2 · `json-deep-clone` 1 · `blocking-sync-io` 8.

Zoom `blocking-sync-io` ×8 : la consigne « corrigé via fix/io-bloquant-scripts » est **fausse à ce jour**. Le dépôt réel ne contient que **12 occurrences de fonctions synchrones dans 4 scripts CLI one-shot** (`scripts/verifier-migrations.mjs` 2, `scripts/verify-hercules-false-positives.mjs` 3, `scripts/verifier-croisement-chantiers.mjs` 3, `scripts/detect-account-duplicates.mjs` 4 — mesurés, `readFileSync`/`existsSync`/`writeFileSync`), exécutés par `node` hors runtime web : usage **normal et intentionnel** en outillage. Aucun `fs.*Sync` n'existe dans `app/`, `lib/`, `components/`, `services/` (mesuré). Le « fix » attendu est donc proche de « rien à livrer », mais **il n'est pas livré**.

**Action recommandée** : soit les quatre agents sœurs poussent/mergent réellement leurs branches (et ce document est mis à jour), soit la note du rapport doit considérer ces 185 sites comme **ouverts**. Ne pas les annoncer comme « corrigés » dans la communication de lancement.

### 2.10 CVE picomatch ×2 — BLOQUÉ AMONT, documenté, non forcé

**Vérifications exécutées (2026-11-18, réseau) :**

```
$ npm ls picomatch          # le dépôt n'a PAS node_modules installé → « └── (empty) »
$ grep picomatch package-lock.json
  node_modules/picomatch              version 2.3.2   dev:true   (micromatch → fast-glob → @next/eslint-plugin-next)
  node_modules/tinyglobby/.../picomatch  version 4.0.7   dev:true   (tinyglobby → @typescript-eslint/typescript-estree → eslint-config-next)

$ npm view picomatch version
  4.0.7                       # ← dernière version publiée (2026-08-24) ; 2.3.2 est le sommet de la gamme 2.x
$ npm view picomatch versions --json   # liste complète : max = 4.0.7 (aucune 4.0.8+ publiée)
```

**`npm audit` (dev inclus)** : 14 vulnérabilités "high", **toutes** issues de la même advisory propagée via la chaîne `eslint-config-next` (picomatch → micromatch → fast-glob → @next/eslint-plugin-next / typescript-eslint / eslint-import-resolver-typescript / tinyglobby / fdir). La remédiation proposée par npm est `npm audit fix --force` → installe `eslint-config-next@16.3.8` (**breaking change**, non appliqué ici).

**`npm audit --omit=dev` : 0 vulnérabilité (mesuré).** La CI applique déjà ce gate : `npm audit --audit-level=low --omit=dev` (`.github/workflows/ci.yml`, mesuré).

**Advisory** (GitHub Advisory Database, consultation 2026-11-18) :

| Champ              | Valeur                                                                |
| ------------------ | --------------------------------------------------------------------- |
| Identifiants       | **CVE-2026-112366** / **GHSA-fc5q-39xc-vjpf**                          |
| Type               | ReDoS — CWE-1333 : *Regular Expression Denial of Service*              |
| Mécanisme          | `analyzeRepeatedExtglob` ignore les extglobs à branche unique répétés (`+(*)`, `+(*a)`) → retour arrière exponentiel sur chaînes courtes |
| Versions affectées | **≤ 4.0.7 (toutes)** — dont 2.3.2 et 4.0.7 du lockfile (mesuré)        |
| Versions corrigées | **Aucune publiée** — *"Patched versions: None"* (consulté le 2026-11-18) |
| Sévérité           | High — **CVSS v4 : 8,7** (réseau, complexité faible, dispo seule)      |
| EPSS               | 0,335 % (27e percentile)                                                |
| Publication        | 2026-10-19, revue/mise à jour le 2026-11-17                            |

**Pourquoi ce projet n'est pas exposé en production** : `picomatch` n'apparaît **que** dans les chaînes `devDependencies` (eslint-config-next, typescript-eslint, fast-glob, micromatch, tinyglobby, fdir) — outils de lint/test/build exécutés en CI ou en local ; **jamais livré dans le bundle Vercel ni dans `node_modules` de production** (`npm audit --omit=dev` = 0, confirmé). La CVE exige un motif glob **contrôlé par l'attaquant** évalué par le processus ; ici les motifs sont **fixes, écrits par l'équipe**, jamais dérivés d'une entrée utilisateur, et le runtime de production n'exécute pas picomatch. Contexte : **outils de build/lint, précondition d'exploitation non atteignable via le runtime prod**. Classe de risque résiduelle : ReDoS en CI/dev (un job lint bloqué, pas une fuite ni une corruption).

**Décision** : **AUCUN override forcé** dans `package.json` (aucune version corrigée n'existe ; forcer `4.0.8` casserait `npm ci` ; un override ne créerait pas de correctif). Si une **4.0.8+** (ou un 2.3.3/3.0.3) sortait, elle serait **signalée ici**, pas installée unilatéralement : **l'utilisateur validera avant tout changement de `package.json`**. Un PR amont de correctif (micromatch/picomatch) est en discussion publique mais **non publié** ; à recouper à la prochaine release amont. La CI conserve le gate `--omit=dev` et la note dans `ci.yml` documente déjà le raisonnement.

Note : ne pas confondre avec `npm audit fix` standard — il n'y a **rien à fixer** côté consommateur tant qu'amont n'a pas publié.

### 2.11 `todo_fixme` ×2 (et réglage fin)

Les 2 occurrences rapportées correspondent aux placeholders `XXXX-XXXX-XXXX-XXXX` dans la doc JSDoc de `lib/admin-totp-recovery.ts` (lignes 3 et 85, documentées `docs/security/hercules-audit.md` §2) : **pas de dette réelle**, elles sont rangées en backlog cosmétique comme demandé — si l'extrait visait d'autres TODOs, elles restent sans impact sécurité.

### 2.12 Tableau maître — règles × sites × verdict (récapitulatif intégral)

| # | Règle (extrait Herald)              | Sites | Verdict             | Raison courte                                              |
| - | ------------------------------------ | ----: | ------------------- | ---------------------------------------------------------- |
| 1 | `private-key-block`                  |     2 | FAUX POSITIF        | Regex de masquage/détection — aucune clé (§2.2)             |
| 2 | `unused-import`                      |    55 | **CORRIGÉ (PR #144)** | 25 fichiers nettoyés ; reliquat = doubles comptages (§2.3) |
| 3 | `unused-export`                      |   485 | FAUX POSITIF        | Entrées framework jamais importées (§2.4)                   |
| 4 | `orphan-module`                      |   257 | FAUX POSITIF        | 143 `route.ts` + CLIs `.mjs` + `next/dynamic` (§2.4)       |
| 5 | `long-line`                          | 1 613 | REPORTÉ             | Sources lisibles par 130+ tests ; Prettier hors sources (§2.5) |
| 6 | `high-complexity`                    |   319 | REPORTÉ             | Refonte risquée sans filet ; lots futurs (§2.6)            |
| 7 | `function-too-long`                  |   258 | REPORTÉ             | Idem (§2.6)                                                |
| 8 | `high-cognitive-complexity`          |   194 | REPORTÉ             | Idem (§2.6)                                                |
| 9 | `deep-nesting`                       |    10 | REPORTÉ             | Idem (§2.6)                                                |
| 10 | `max_file_lines`                    |    69 | REPORTÉ             | Idem (§2.6)                                                |
| 11 | `io-in-loop`                        |   143 | REPORTÉ             | Télémétrie requise ; 11 fichiers listés (§2.7)             |
| 12 | `quadratic-loop`                     |    28 | **NON LIVRÉ**       | `fix/boucles-quadratiques` : 0 commit, non poussée (§2.9)  |
| 13 | `unused_vars`                        |    84 | **NON LIVRÉ**       | `chore/herald-inutilises` : 0 commit, non poussée (§2.9)   |
| 14 | `unused-parameter`                   |     7 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 15 | `unhandled-promise`                  |     7 | **NON LIVRÉ**       | `fix/herald-bug-reels` : 0 commit, non poussée (§2.9)      |
| 16 | `empty-catch`                        |    36 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 17 | `loose-equality`                     |     5 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 18 | `jsx-missing-key`                    |     3 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 19 | `unreachable`                        |     3 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 20 | `return-in-finally`                  |     1 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 21 | `spread-in-reducer`                  |     2 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 22 | `json-deep-clone`                    |     1 | **NON LIVRÉ**       | Idem (§2.9)                                                |
| 23 | `blocking-sync-io`                   |     8 | **NON LIVRÉ**       | `fix/io-bloquant-scripts` : 0 commit ; 12 sites mesurés, tous CLI one-shot (§2.9) |
| 24 | CVE picomatch (2 sites)              |     2 | BLOQUÉ AMONT        | Aucun correctif publié ; dev-only ; `--omit=dev` = 0 (§2.10) |
| 25 | `magic-number`                       |   211 | REPORTÉ COSM.       | Zéro bénéfice sécurité (Annexe B)                          |
| 26 | `nested-ternary`                     |   192 | REPORTÉ COSM.       | Idem                                                       |
| 27 | `else-after-return`                  |    34 | REPORTÉ COSM.       | Idem                                                       |
| 28 | `todo_fixme`                         |     2 | REPORTÉ COSM.       | Placeholders JSDoc vérifiés (§2.11)                        |
| 29 | `css-important-overuse`              |    45 | REPORTÉ COSM.       | 46 matches mesurés (écart d'1, périmètre outil inconnu)    |

**Bilan** : 29 règles détaillées — **1 CORRIGÉE** (55 sites), **3 FAUX POSITIFS** (744 sites), **7 REPORTÉES refactor/télémétrie** (2 606 sites), **12 NON LIVRÉES** (185 sites), **1 BLOQUÉE AMONT** (2 sites), **5 REPORTÉES COSM.** (484 sites) → 4 076 sites détaillés + 503 non ventilés = 4 579.

---

## 3. Ce qui est réellement livré — PR #125 → #149

25 PR mergées sur `origin/master` entre le revert design et le fix reset (`git log --oneline origin/master | head -40`, mesuré ; titres résumés depuis les messages de merge). Colonne « Liée à Herald ? » : sujet directement lié à l'audit vs travaux produit/docs/CI.

| PR   | Titre (résumé)                                                              | Liée à Herald ?                                        |
| ---- | --------------------------------------------------------------------------- | ------------------------------------------------------ |
| #125 | Revert « console ressemble au site » (#124)                                 | Sans rapport — revert                                  |
| #126 | docs(readme) : adresse canonique mindgraphix.vercel.app                     | Sans rapport — documentation                            |
| #127 | fix(notifications) : panneau lisible — largeur 430px, actions sous contenu  | Sans rapport — UI                                      |
| #128 | docs(etat) : revert design + refonte lisibilité panneau notifications       | Sans rapport — documentation                            |
| #129 | ci(audit) : npm audit viser les deps d'exécution — advisory picomatch non corrigeable uniquement en outils de dev | **OUI — picomatch** (Dépendances 1 / Sécurité) : dokumentation + gate `--omit=dev` ; aucune correction amont possible |
| #130 | ci(audit) : inventaire SECURITY DEFINER en lecture seule                    | Sans rapport — outillage audit                          |
| #131 | ci(audit) : indentation terminateur heredoc SQL (YAML cassé)                | Sans rapport — outillage audit                          |
| #132 | ci(audit) : pset maxwidth non supporté par psql-runner                      | Sans rapport — outillage audit                          |
| #133 | ci(audit) : pseudo-role PUBLIC en minuscules pour has_function_privilege    | Sans rapport — outillage audit                          |
| #134 | ci(audit) : détails réels (colonnes, pas en-tête répété)                    | Sans rapport — outillage audit                          |
| #135 | docs(security) : inventaire SECURITY DEFINER 2026-11-17 — 124 fonctions, search_path fixés, aucun accès public en écriture | Sans rapport — sécurité base de données (hors Herald)    |
| #136 | feat(paiements) : table `site_paiements_config` (descripteur moyens par tenant) | Sans rapport — paiements                                |
| #137 | feat(paiements) : panneau « Paiements » par-tenant dans la fiche du site    | Sans rapport — paiements                                |
| #138 | docs(etat) : moyens de paiement par-tenant dans la console                  | Sans rapport — paiements                                |
| #139 | feat(synthese) : onglet Synthèse exécutive (global + par-tenant)            | Sans rapport — produit                                  |
| #140 | docs(etat) : Synthèse exécutive livrée (2026-11-17 nuit)                    | Sans rapport — documentation                            |
| #141 | feat(synthese) : présence client (actifs 5/60 min, uniques 30j, sites joignables) remplace revenus/FCFA | Sans rapport — produit                     |
| #142 | chore(repo) : suppression `amp-ref-tmp.mjs` + garde anti fichiers de reconnaissance | **OUI — sécurité périphérique** (fichier de recon, hors Herald stricto sensu ; test de garde ajouté) |
| #143 | docs(security) : tri réel de l'audit Herald — 6 faux positifs, 1 reconnaissance, CVE picomatch sans correctif | **OUI — documentation du tri** (aucune modification de code) |
| #144 | fix(herald) : supprimer les imports inutilisés (25 fichiers), aucune logique modifiée | **OUI — Herald `unused-import` ×55 (CORRIGÉ)**          |
| #145 | docs(etat) : corrections mécaniques Herald (amp-ref-tmp, imports)            | **OUI — documentation du tri** (sans rapport code)      |
| #146 | feat(dashboard) : alertes nouveau client et nouvelle commande dans le panneau | Sans rapport — produit                                  |
| #147 | chore(hooks) : supprimer les hooks réellement morts                          | Sans rapport — hygiène (différent d'`unused-*` Herald)  |
| #148 | style(prettier) : .md/.json/.css/.yml reformattés ; .ts hors sources intouchés | **OUI — Herald `long-line` hors périmètre** (aucun source touché ; §2.5) |
| #149 | fix(securite) : réinitialisation distante du code refusée si le compte n'est pas bloqué par les essais répétés | Sans rapport — sécurité métier (post-lancement)          |

**Bilan** : 6 PR liées à l'audit (#129, #142, #143, #144, #145, #148) dont **une seule corrige du code pointé par le rapport** (#144 — imports). 19 PR sans rapport avec Herald (produit, paiements, docs, CI/audit, hygiène). **Aucune des 12 règles « intermédiaires » n'a de PR mergée** — d'où le verdict NON LIVRÉ de §2.9. Le travail de la semaine n° 2026-11-16 → 2026-11-18 (présence client, paiements par tenant, synthèse) est un succès produit, **pas** un résorbement de la dette audit.

---

## 4. Semaine de lancement — 2026-11-23 (checklist)

**`docs/SEMAINE-LANCEMENT.md` n'existe pas encore à la date de ce document** : l'agent `doc-semaine` travaille dans `/tmp/mgs-agent-doc-semaine` (branche `docs/semaine-lancement`, base `c638502`) et son fichier était **absent** au moment de la vérification (2026-11-18). La checklist ci-dessous est donc écrite ici et devra être consolidée avec `docs/SEMAINE-LANCEMENT.md` dès sa livraison.

État des lieux : lancement visé **lundi 2026-11-23**. Les actions humaines (téléphone, comptes marchands) ne peuvent pas être déléguées à un agent et sont marquées **BLOQUÉE — téléphone requis** (ou équivalent). Les vérifications techniques sont listées séparément.

### 4.1 Actions humaines (bloquées, à faire par les propriétaires)

| # | Action                                                                 | Responsable        | Statut                                                |
| - | ---------------------------------------------------------------------- | ------------------ | ----------------------------------------------------- |
| 1 | **2FA des deux propriétaires** — enrôlement TOTP (Console → Accès API → Double authentification), vérification d'un code à la connexion, téléchargement des 10 codes de récupération pour chaque compte | Propriétaire #1 et Propriétaire #2 | **BLOQUÉE — téléphone requis** (Google Authenticator/Authy sur leurs téléphones). Réf : `docs/2FA-ADMIN.md`. **Prérequis obligatoire** avant toute exigence `TOTP_ADMIN_POLICY=required` |
| 2 | **Code Wave / Orange Money** — décision du prestataire actif (`MGS_BILLING_PROVIDER = wave \| orange_money \| aucun`), création/pose des secrets dans Vercel Production (`WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET` — ou `ORANGE_MONEY_MERCHANT_KEY`, `ORANGE_MONEY_CLIENT_SECRET`, `ORANGE_MONEY_NOTIFICATION_SECRET`, `ORANGE_MONEY_SCHEMA_SIGNATURE=hmac_sha256`), redéploiement, relance du script de vérification prestataire | Propriétaires (accès Wave Business / Orange Money Business) | **BLOQUÉE — comptes marchands requis** (KYC entreprise Wave / portail développeurs OM). Réf : `docs/PAIEMENTS-GO-LIVE.md`, `docs/BILLING-WAVE-OM.md`. Note : un seul prestataire actif à la fois |
| 3 | **Royal Shop — stock + transporteur + route de livraison** — mise à jour du stock friperie (catalogue), rattachement/création des transporteurs (`transport_companies`, rattachés à une ville — réf. `docs/ARCHITECTURE-MULTI-SCHEMA.md` ligne 187), définition de la route de livraison, puis exercice du premier vrai parcours d'achat | Propriétaire Royal Shop         | **BLOQUÉE — téléphone requis** pour la validation terrain + accès console boutique non déléguables. État mesuré : base Royal Shop sans commande ni client au dernier contrôle ; le parcours n'a **jamais été exercé** en réel (réf. `docs/ETAT-DU-PROJET.md` §2 Royal Shop) |

### 4.2 Vérifications techniques (actionnables sans téléphone)

| # | Vérification                              | Commande / lieu                                                                                    | Critère de réussite |
| - | ----------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------- |
| 4 | Sonde santé plateforme                    | `curl -s https://plateforme-mindgraphixsolution.vercel.app/api/health` (route non authentifiée, sans données sensibles — cf. `app/api/health/route.ts`) | `status: "ok"` ; dernière migration attendue `202611180003` (`sites` joignables renseignées) |
| 5 | Cohérence migrations                      | `npm run migrations:verifier`                                                                      | Migration sonde = dernière livrée ; OK                                  |
| 6 | Sonde fraîche sites                       | Console → fiche Royal Shop → sonde `payments`                                                      | « payments : ok » après pose des secrets (§4.1.2)                        |
| 7 | Parcours authentifié                      | Connexion avec le compte de chaque propriétaire (code personnel + 2FA enrôlée)                     | Connexion ouverte ; `totp_verification_login_succes` journalisé           |
| 8 | Régression lancement                      | `node --experimental-strip-types --test "tests/*.test.mjs" "services/*.test.mjs" "services/site-runner/*.test.mjs"` puis `npm run test:supabase-backup` | Suite verte (référence équipe : 962 tests verts sur master)             |
| 9 | J+1                                       | Surveillance post-lancement : sondes (`sonde-production`, `surveillance-suspendus`), logs Vercel, alertes panneau | Aucune alerte non traitée ; écarts journalisés                            |

### 4.3 Consolidation

Dès que l'agent `doc-semaine` poussera `docs/SEMAINE-LANCEMENT.md` (branche `docs/semaine-lancement`), la présente section 4 devra être **remplacée par un renvoi** à ce document ; ne pas maintenir deux sources de vérité divergentes pour la checklist de lancement. Ce document reste, lui, la **référence du tri Herald**.

---

## 5. Recommandations pour le lot suivant (post-lancement) — 3 maximum

1. **Clore réellement les travaux « Herald » annoncés** : forcer la livraison (push + revue + PR + merge + CI verte) ou la renonciation explicite des quatre branches sœurs (`fix/herald-bug-reels`, `fix/io-bloquant-scripts`, `fix/boucles-quadratiques`, `chore/herald-inutilises`). Tant qu'elles restent des worktrees vides à `c638502`, 185 sites resteront « corrigés » sur le papier — c'est le **seul écart grave entre l'ambition et la preuve**. Un PR unique « Herald — 12 règles intermédiaires » avec tests d'abord est réaliste.
2. **Attaquer `io-in-loop` par le haut du tableau §2.7, pas en bloc** : commencer par `lib/tenant-public-access.ts` et `lib/site-public-verification.ts` (candidats N+1 mesurés, 9 et 5 `await` en boucle), prouver l'indépendance des itérations, appliquer `Promise.all` borné (concurrence ≤ 5) avec tests de comportement identique. Laisser `suppression/route.ts` hors périmètre (1 277 lignes, cascade intentionnelle) jusqu'à couverture de tests dédiée. Objectif : 10–20 sites réellement résolus et mesurés, pas 143 cochés.
3. **Sous-surveillance picomatch, force minimale** : ne rien faire tant qu'amont n'a pas publié (vérifié : aucune version ≤ 4.0.7+1 n'existe ; `npm view picomatch versions` max = 4.0.7). Poser une **revue calendaire** (p. ex. hebdomadaire jusqu'à correction) sur GHSA-fc5q-39xc-vjpf ; si un correctif sort (4.0.8+ ou 2.3.3), proposer l'override/montée en version **soumise à validation utilisateur** — jamais un `npm audit fix --force` (breaking `eslint-config-next@16.3.8`) sans feu vert explicite. Le gate CI `--omit=dev` reste la protection effective des dépendances d'exécution.

En complément (hors décompte des 3) : la **discipline `long-line`** — refuser toute PR qui reformatte une source hors d'un lot dédié ; et la **discipline complexité** — tout lot `high-complexity` commence par des tests de comportement sur les 3—4 fichiers touchés.

---

## Annexe A — Vérifications effectuées pour ce document (2026-11-18)

| Vérification | Résultat |
| ------------ | -------- |
| Worktree `docs/herald-audit` sur `origin/master` = `c638502` | OK |
| Rapport Herald présent dans le dépôt ? | **Non** — chiffres rapportés, non revérifiables |
| `lib/admin-journal-lecture.ts:176` = regex `PRIVATE KEY` | Vérifié (détection, §2.2) |
| `lib/masquer-secrets.mjs:8` = regex `PRIVATE KEY` | Vérifié (masquage, §2.2) |
| Clés privées réelles dans le dépôt ? | **Aucune** — seuls les 2 regex, la garde `scripts/verify-hercules-false-positives.mjs`, le test `tests/hercules-false-positives.test.mjs` et un fixture synthétique (`tests/github-source-safety.test.mjs:94`) |
| `app/**/route.ts` (entrées framework) | **143 mesurés** |
| `page.tsx`/`layout.tsx`/`loading.tsx`/`error.tsx`/`not-found.tsx` | 4 / 1 / 1 / 1 / 1 mesurés |
| Scripts/services `.mjs` (points d'entrée CLI) | **28 mesurés** |
| `next/dynamic` dans l'app | 4 fichiers mesurés |
| `git branch -r` — aucune `fix/herald-*`, `fix/io-bloquant-scripts` | Confirmé ; seules `feat/herald-etape-3-mechanical`, `feat/prettier-non-source`, `docs/hercules-cleanup-etat`, `docs/security-hercules`, `chore/hercules-cleanup`, `fix/audit-runtime-only` liées à l'audit |
| Branches locales sœurs | `fix/herald-bug-reels`, `fix/io-bloquant-scripts`, `fix/boucles-quadratiques`, `chore/herald-inutilises` : **toutes à `c638502`, 0 commit** |
| `docs/SEMAINE-LANCEMENT.md` (agent doc-semaine) | **Absent** au moment de la vérification (worktree `/tmp/mgs-agent-doc-semaine`, branche `docs/semaine-lancement`) |
| `npm ls picomatch` | `(empty)` — pas de `node_modules` dans le worktree |
| `package-lock.json` | picomatch **2.3.2** (dev, via micromatch) et **4.0.7** (dev, via tinyglobby) |
| `npm view picomatch version` | **4.0.7** (2026-08-24) — aucune version corrigée publiée |
| `npm audit` (dev inclus) | 14 × high, **toutes** l'advisory picomatch (chaîne eslint-config-next) |
| `npm audit --omit=dev` | **0 vulnérabilité** (confirmé ; gate identique dans `.github/workflows/ci.yml`) |
| Advisory GHSA-fc5q-39xc-vjpf (web, 2026-11-18) | Affecte **≤ 4.0.7**, *Patched versions: None*, CVSS v4 **8,7**, CWE-1333, EPSS 0,335 %, publiée 2026-10-19 |
| `git show 7645c27 --name-only` (PR #148) | 32 `.md`, 2 `.json`, 1 `.yml`, 1 `.prettierignore` — **zéro source** |
| `git show a6befdd --stat` (PR #144) | **25 fichiers**, +13 / −35, aucune logique — confirmé |
| Lectures sources/tests exigées par le mandat | 130/144 `tests/*.test.mjs` avec chaînes ≥ 80 c (1 567 mesurées) ; 4 328 appels `assert.*` ; 67 fichiers lisent des sources via `readFileSync` |
| `!important` (approximation `css-important-overuse`) | **46 matches mesurés** dans `app/` + `components/` (18 `guide-centre-controle.module.css`, 11 `code-segmente.module.css`, 5 `globals.css`, 5 `cockpit-design.css`, …) vs 45 rapportées (écart d'1, périmètre outil inconnu) |
| Fichiers sync-IO (approximation `blocking-sync-io`) | 12 sites dans **4 scripts CLI one-shot**, **0** dans `app/lib/components/services` (mesuré) |
| Pires fichiers `io-in-loop` (heuristique, hors tests) | 11 listés en §2.7 — 1 277, 963, 553, 559 lignes pour les principaux ; 58 fichiers concernés au total (heuristique non exhaustive) |
| Suite de tests relancée ? | **Non** — document uniquement (mandat : doc only) |

Chemins cités dans ce document — existence vérifiée : `docs/security/hercules-audit.md`, `docs/2FA-ADMIN.md`, `docs/PAIEMENTS-GO-LIVE.md`, `docs/BILLING-WAVE-OM.md`, `docs/ARCHITECTURE-MULTI-SCHEMA.md` (`transport_companies`, ligne 187), `docs/ETAT-DU-PROJET.md`, `docs/SEMAINE-LANCEMENT.md` (**absent**, signalé §4), `lib/admin-journal-lecture.ts`, `lib/masquer-secrets.mjs`, `tests/github-source-safety.test.mjs`, `tests/hercules-false-positives.test.mjs`, `scripts/verify-hercules-false-positives.mjs`, `app/api/health/route.ts`, `tests/wave-paiement.test.mjs`, `.prettierignore`, `.github/workflows/ci.yml`.

---

## Annexe B — Backlog cosmétique (à traiter, ou non, hors sécurité)

Ces règles n'apportent **aucun bénéfice sécurité** ; elles sont élues au rang de backlog et **ne doivent pas** être traitées en bloc avant lancement. Le tri « à la source » (reformater fichier par fichier déjà ouvert pour une autre raison) est la seule méthode acceptable.

| Règle                  | Sites | Où (extraits mesurés)                                             | Pourquoi reporté                                        |
| ---------------------- | ----: | ----------------------------------------------------------------- | ------------------------------------------------------- |
| `magic-number`         |   211 | seuils/délais divers (p. ex. timeouts sondes)                     | Lisibilité ; aucune valeur safety                        |
| `nested-ternary`       |   192 | expressions ternaires imbriquées (UI)                             | Lisibilité ; refactor local si gênant                    |
| `else-after-return`    |    34 | `else` après `return`                                             | Style                                                    |
| `todo_fixme`           |     2 | placeholders JSDoc `XXXX-XXXX` dans `lib/admin-totp-recovery.ts` (vérifiés) | Pas de dette réelle                               |
| `css-important-overuse`|    45 | `guide-centre-controle.module.css` (18), `code-segmente.module.css` (11), `globals.css` (5), `cockpit-design.css` (5), `editeur-code.module.css` (3), `tokens.css` (2), `admin-dashboard.module.css` (2) | Priorité CSS ; refactor design system, pas de l'audit |

**Ne pas accepter de PR dont le titre contient « cosmétique » avant le lancement.**

---

*Fin du document. Aucun fichier source, test, configuration ou lockfile n'a été modifié ; seule la présente fiche (`docs/HERALD-AUDIT-20261118.md`) est créée.*
