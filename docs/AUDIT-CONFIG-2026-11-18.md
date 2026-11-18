# AUDIT-CONFIG-2026-11-18 — Audit des configurations Node/React/toolchain

- **Date de l'audit** : 2026-11-18
- **Dépôt** : `philiusdev/plateforme-mindgraphixsolution` (`origin` = `https://github.com/philiusdev/plateforme-mindgraphixsolution.git`)
- **Commit audité** : `2d35214744b01edf2fb68542850c4be6b86679b6` (`origin/master`, « Merge pull request #165 from philiusdev/test/wizard-analyse-contrat »)
- **Branche d'audit** : `docs/audit-config` (worktree `/home/philiusdev/.cache/mgs-agent-audit-config`, basée sur `origin/master`)
- **Périmètre** : cohérence `.nvmrc`, `package.json#engines`, version Node en CI, mise (mise-en-place), workflows GitHub, dépendances principales (next, react, supabase), versions du lockfile, TypeScript, ESLint.
- **Contrainte respectée** : document seul — aucun fichier `.ts`/`.tsx` ni aucun manifeste modifié. Les dépôts voisins cités (« vitrine », « friperie », etc.) ont été **lus uniquement** (clonage local existant sur ce poste), jamais modifiés.
- **Statuts** : ✓ cohérent · ⚠ écart/attention à traiter · ✗ manquant/cassé · N/A non applicable.

## 1. Tableau de statut synthétique

| # | Item | Statut | Résumé |
|---|------|--------|--------|
| 1 | Node CI (`node-version: 22`) vs local (mise) | ⚠ | CI = plage majeure 22 ; local = mise (22.23.5 / 26.8.1 installés + 26.13.0 via `/etc/mise/conf.d/omarchy-tools.toml` `node = latest`). Aucun pin au niveau du dépôt (pas de `.nvmrc`, pas de `engines`). Écart 22 ↔ 26 toléré en pratique (aucun outil ne l'enfreint) mais **non documenté et non garanti**. |
| 2 | `next` package.json ↔ `package-lock.json` ↔ dépôts voisins | ✓ interne / ⚠ inter-dépôts | Ici : `next` 16.4.6 (exact) = lock 16.4.6 = `eslint-config-next` 16.4.6. Voisins inégalement migrés (vitrine `eslint-config-next` resté en 16.4.3, securite-centre-controle / reconcile / test-suspension encore en next **16.4.3**, exposés au même « SecurityFatalError » que la vitrine a corrigé en 16.4.6). `deno.lock` (suivi par git) encore figé sur next 16.4.3. |
| 3 | `typescript` (devDependencies) vs `@typescript-eslint/*` | ✓ | `typescript` `^5` → 5.9.3 (pkg + lock). Pas de `@typescript-eslint/*` direct ; transitif via `eslint-config-next` 16.4.6 → `typescript-eslint` ^8.56.0 → **8.72.2** (peer `typescript >=4.8.4 <6.1.0` → 5.9.3 OK ; peer `eslint ^8.57 \|\| ^9 \|\| ^10` → eslint 10 OK). |
| 4 | `eslint` 10 vs 9 | ⚠ | Ce dépôt : eslint `^10` → **10.14.0** (dependabot #79, commit `6cd1c3f`). Voisins (vitrine, friperie, securite-centre-controle) : `^9` → 9.39.5. Incohérence inter-dépôts assumée (peer `eslint-config-next` = `>=9.0.0`, OK des deux côtés). Lint local vérifié : exit 0, aucune sortie. `eslint` 10 exige Node `^20.19.0 \|\| ^22.13.0 \|\| >=24` — voir §4.3. |
| 5 | `package-lock.json` dans chaque repo Next | ✓ | Présent (`lockfileVersion: 3`) dans tous les checkouts Next locaux : plateforme-mindgraphixsolution, site-vitrine-mindgraphixsolution, friperie-app, plateforme-mindgraphixsolution-securite-centre-controle, mgs-test-suspension, mgs-production-reconcile-20261112. FasoMode (Expo, pas Next) : présent aussi. `mgs-agency-connector` : absent — N/A (pas une app Next, 0 dépendance). `mgs-agents` : répertoire local vide. |
| + | `deno.lock` périmé | ⚠ | Suivi par git, figé sur `next@16.4.3`, `react@19.2.8`, `eslint@9`, `eslint-config-next@16.4.3`, `@supabase/supabase-js@2.118.0`, `graphql@^17.0.2`, `ws`/`@types/ws` (absents de `package.json`) — généré contre une variante antérieure (type centre-controle), pas contre le manifeste actuel (next 16.4.6 / react 19.3.1 / eslint 10 / supabase-js ^2.119.0). Ignoré par `.prettierignore`, mais consommé par CI (`deno check --no-npm --frozen`, `deno test --frozen`). |
| + | Cohérence `@types/node` ↔ runtime | ⚠ | Ici `@types/node` `^26` → 26.6.6 tandis que CI exécute Node 22 et que les voisins utilisent `^20` (ou 26.6.6 pour test-suspension). Décalage types/runtime. |
| + | Pin Node nulle part | ⚠ | Aucun `.nvmrc`, `.node-version`, `.tool-versions`, `mise.toml`, ni `engines` dans `package.json` — ni dans ce dépôt, ni dans AUCUN des dépôts voisins inspectés. |

**Verdict global** : le dépôt est **cohérent en interne** (package.json ↔ lockfile ↔ `node_modules` installé). Les écarts confirmés concernent (a) l'absence totale de pin Node (CI 22 vs local 26), (b) la migration next 16.4.3 → 16.4.6 **partiellement déployée** dans l'écosystème local, (c) un `deno.lock` périmé, (d) la divergence eslint 10 (ici) vs 9 (voisins).

## 2. Item 1 — Node en CI vs Node local (mise)

**CI** (`.github/workflows/ci.yml:22-26`) :
```yaml
- uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
  with:
    node-version: 22
    cache: npm
```
- Plage majeure `22` → setup-node résout le dernier 22.x disponible sur le runner (>= 22.13.0, ce qui satisfait eslint 10 — voir §4.3). SHA-pinné (bon).
- Deno 2.9.8 épinglé via `denoland/setup-deno` (`ci.yml:28-30`).
- Aucun autre workflow ne référence Node (`grep -rniE "node[ :.-]?(22|24|26|version|setup-node)" .github/` → uniquement `ci.yml:23,25` ; `codeql.yml` utilise `github/codeql-action@v3` sans setup-node).

**Local (mise, 2026-11-18)** :
- `mise ls` → `node 22.23.5`, `node 26.8.1`, `node 26.13.0` (cette dernière via `/etc/mise/conf.d/omarchy-tools.toml` : `node = { version = "latest", lazy = true, minimum_release_age = "0s" }` ; `mise current` dans le worktree résout **node 26.13.0**).
- Note : la version locale citée dans la consigne, **node@26.8.1**, est bien installée dans mise, mais n'est pas sélectionnée dans ce répertoire (aucun fichier de config de projet).
- `~/.config/mise/config.toml` : uniquement `[settings.upgrade]` — rien sur Node. Aucun `mise.toml` / `.mise.toml` / `.nvmrc` / `.tool-versions` suivi par git dans ce dépôt (`find` hors `node_modules` → rien ; `git ls-files | grep -E "nvmrc|mise|tool-versions|node-version"` → rien).
- `package.json` (racine) : **aucun champ `engines`**.

**Écart confirmé ⚠** : CI (22) ≠ local (26.x). Écart tolérable aujourd'hui car :
- next 16.4.6 exige seulement `node >=20.9.0` ;
- eslint 10.14.0 exige `^20.19.0 || ^22.13.0 || >=24` → OK en CI (22.x récent) et en local (26) ;
- `@supabase/supabase-js` **2.119.0 exige `node >=22.0.0`** (vérifié dans `package-lock.json`) → OK en CI (22) et local (26), mais **plancher de fait = Node 22**, non déclaré (`engines` absent) : un contributeur en Node 20 passerait `npm ci` sans avertissement (npm n'applique pas `engines` sans `engine-strict`) puis casserait à l'exécution.

**Écart subsidiaire ⚠** : `@types/node ^26` (→ 26.6.6) sur un CI Node 22 : les types décrivent une API plus récente que le runtime CI (faible risque pratique, mais incohérent ; les voisins utilisent `^20`, test-suspension `26.6.6` exact).

## 3. Item 2 — `next` : package.json ↔ lockfile ↔ dépôts voisins

### 3.1 Ce dépôt

| Source | Version |
|---|---|
| `package.json` (dependencies) | `next` **16.4.6** (exact, sans `^`) |
| `package-lock.json` (`packages["node_modules/next"]`) | **16.4.6** ✓ aligné |
| `eslint-config-next` (devDependencies / lock) | **16.4.6** ✓ aligné |
| `react` / `react-dom` (pkg / lock) | **19.3.1** exact / 19.3.1 ✓ |
| `next-env.d.ts` | aucune version (fichier de types Next, régénéré par le build) |
| `next.config.ts` | `import type { NextConfig } from "next"` — pas de version en dur |
| `node_modules/next` (checkout principal, installé) | 16.4.6 (vérifié le 2026-11-18) |
| `engines` de `next@16.4.6` | `node >=20.9.0` (lockfile) |
| `peerDependencies` de `next@16.4.6` | react `^18.2.0 \|\| ^19.0.0` (satisfait par 19.3.1), eslint non concerné |

Interne : **✓ aligné** (majeure/mineure/patch identiques partout).

### 3.2 Dépôts voisins (lecture seule, checkouts locaux au 2026-11-18)

| Dépôt | next (pkg → lock) | react (pkg → lock) | eslint-config-next | eslint | lock présent |
|---|---|---|---|---|---|
| **plateforme-mindgraphixsolution** (ce dépôt) | 16.4.6 exact → 16.4.6 | 19.3.1 → 19.3.1 | 16.4.6 | ^10 → 10.14.0 | ✓ (v3) |
| **site-vitrine-mindgraphixsolution** | `^16.4.6` → 16.4.6 | 19.2.8 → 19.2.8 | **16.4.3** (épinglé, pkg) → 16.4.3 | ^9 → 9.39.5 | ✓ (v3) |
| **friperie-app** | `16.4.6` exact → 16.4.6 | 19.2.8 → 19.2.8 | **16.4.6** exact | ^9 → 9.39.5 | ✓ (v3) |
| **plateforme-mindgraphixsolution-securite-centre-controle** (copie fork, lock 2026-11-11) | `16.4.3` → 16.4.3 | 19.2.8 → 19.2.8 | 16.4.3 | ^9 → 9.39.5 | ✓ (v3) |
| **mgs-production-reconcile-20261112** (snapshot de réconciliation) | `16.4.3` → 16.4.3 | 19.2.8 → 19.2.8 | 16.4.3 | ^9 | ✓ (v3) |
| **mgs-test-suspension** | `16.4.3` → 16.4.3 | 19.2.8 → 19.2.8 | — (aucun) | — (aucun) | ✓ (v3), typescript **7.0.2** |
| **FasoMode** | n/a (Expo ~58, React Native) | 19.3.0 | n/a | ^9.39.4 | ✓ (v3), typescript ~6.0.3 |
| **mgs-agency-connector** | n/a (script `template:sync`, 0 dépendance) | — | — | — | ✗ absent (N/A : pas un app) |
| **mgs-agents** | répertoire local vide | — | — | — | N/A |

### 3.3 La friction 16.4.3 → 16.4.6

Contexte attesté : `docs/ETAT-DU-PROJET.md` (~ligne 145) consigne que la vitrine a mergé le **2026-11-18T10:09:57Z** (PR #4, commit `b3643076`, « corrige SecurityFatalError ») pour passer **next 16.4.3 → 16.4.6** — la mise à jour recommandée pour cet advisory.

État au 2026-11-18 :

- **16.4.6** : ce dépôt (16.4.6 exact), friperie-app (16.4.6), vitrine (résolu 16.4.6 via `^`).
- **16.4.3 (non migrés)** : securite-centre-controle (fork/sécurité), mgs-production-reconcile-20261112 (snapshot), mgs-test-suspension — **potentiellement exposés au même « SecurityFatalError »** si l'advisory concerne 16.4.3. À faire arbitrer par l'opérateur (ce document n'atteste pas l'advisory lui-même : aucune vérification réseau des advisories n'a été faite ici).
- **Désalignement localisé** : la vitrine résout next **16.4.6** avec `eslint-config-next` resté épinglé à **16.4.3** (pkg + lock) — mismatch next/eslint-config-next de 3 patchs. Friperie est aligné (16.4.6/16.4.6). Ce dépôt est aligné (16.4.6/16.4.6).
- **`deno.lock` périmé** dans ce dépôt : specifiers figés sur `npm:next@16.4.3`, `npm:react@19.2.8`, `npm:eslint@9`, `npm:eslint-config-next@16.4.3_eslint@9.39.5_typescript@5.9.3`, `npm:@supabase/supabase-js@^2.117.2 → 2.118.0`, `npm:graphql@^17.0.2 → 17.0.2`, `npm:ws@^8.22.0`, `npm:@types/ws@^8.18.2` — **rien de tout cela ne correspond au `package.json` courant** (next 16.4.6, react 19.3.1, eslint ^10, supabase-js ^2.119.0, graphql ^17.1.0, et pas de `ws`/`@types/ws`). Le lock semble avoir été généré contre la variante « centre-controle » (16.4.3/19.2.8/eslint 9/ws). `deno.lock` est suivi par git et listé dans `.prettierignore` ; CI l'utilise pour `deno check --no-npm --frozen` et `deno test --no-npm --frozen` (les fonctions Supabase n'importent que `jsr:@std/assert` + URLs `esm.sh`, mais le lock contient une section `npm:` obsolète).

## 4. Item 3 — `typescript` (devDependencies) vs `@typescript-eslint/*`

### 4.1 Ce dépôt

- `devDependencies` : `typescript` `^5` → lock **5.9.3**. Aucun `@typescript-eslint/*` déclaré directement.
- `@typescript-eslint/*` **8.72.2** présent dans le lock, transitif : `eslint-config-next 16.4.6` → dépendance `typescript-eslint ^8.56.0` → `typescript-eslint@8.72.2` → `@typescript-eslint/{eslint-plugin,parser,typescript-estree,utils,...}@8.72.2`.
- Peer ranges (lockfile) : `typescript-eslint` / parser / plugin : `eslint ^8.57.0 || ^9.0.0 || ^10.0.0` **et** `typescript >=4.8.4 <6.1.0` → 5.9.3 ✓ et eslint 10.14.0 ✓.
- `eslint-config-next` 16.4.6 : peer `eslint >=9.0.0` (→ 10 OK), peer `typescript >=3.3.1` (→ 5.9.3 OK).
- Engines de `@typescript-eslint/*` : `node ^18.18.0 || ^20.9.0 || >=21.1.0` → CI 22 ✓ / local 26 ✓.
- CI exécute `npx next typegen` puis `npx tsc --noEmit` (`ci.yml:42-43`) — TypeScript 5.9.3, cohérent avec le lock.

**Verdict ✓** : pas de conflit direct ; la borne haute `<6.1.0` du couple eslint-config-next/typescript-eslint est respectée. ⚠ à noter : **toute future montée en TypeScript 6/7 cassera cette borne** (cf. FasoMode en `typescript ~6.0.3`, toléré `<6.1.0` ; mgs-test-suspension en `typescript 7.0.2`, hors borne et sans ESLint).

### 4.2 Voisins

- Vitrine / friperie / securite-centre-controle : `typescript ^5` → 5.9.3 (vérifié dans leurs locks). test-suspension : **7.0.2**. FasoMode : **~6.0.3**.

## 4bis. Item 4 — `eslint` 10 vs 9 ; ciblage du lint

### 4bis.1 Ce dépôt : eslint 10

- `devDependencies` : `eslint` `^10` → lock **10.14.0** (bump dependabot, PR #79, commit `6cd1c3f` « chore(deps-dev): bump eslint from 9.39.5 to 10.14.0 »).
- Engines de eslint 10.14.0 (lockfile) : **`node ^20.19.0 || ^22.13.0 || >=24`** → en CI, la plage `22` doit résoudre ≥ 22.13.0 (vrai pour les runner actuels ; risque si GitHub conservait un 22.x ancien — non vérifiable hors-ligne ici) ; en local mise, 26.13.0 ✓.
- `.github/workflows/ci.yml:41` : `npm run lint` → script `eslint` (`package.json:9`), **flat config** `eslint.config.mjs` :
  ```js
  import { defineConfig, globalIgnores } from "eslint/config";
  import nextVitals from "eslint-config-next/core-web-vitals";
  export default defineConfig([...nextVitals, globalIgnores([".next/**", ".vercel/**", "node_modules/**"])]);
  ```
  → **aucune cible de répertoire** : `eslint` sans argument lint tout le dépôt (hors ignores). Les « sorties » du lint sont donc non filtrées (pas de `--max-warnings`, pas de périmètre `pkg`) ; `core-web-vitals` seul (pas de `/typescript` — cf. friperie qui ajoute `eslint-config-next/typescript`).
- Vérification exécutée le 2026-11-18 dans le checkout principal (node_modules installé) : `npm run lint` → **exit 0, zéro ligne de sortie** (aucun warning, aucune erreur) avec eslint 10.14.0 — le passage 9 → 10 est donc **fonctionnel sur ce dépôt** (du moins au moment de l'audit), et `npm run lint` reste vert en CI du fait du même lock.
- Peer `typescript-eslint` acceptant `^10.0.0`, la chaîne eslint 10 → typescript-eslint 8.72.2 est valide.

### 4bis.2 Voisins : eslint 9

- Vitrine `^9` → 9.39.5 ; friperie `^9` → 9.39.5 ; securite-centre-controle `^9` → 9.39.5 ; reconcile `^9` ; FasoMode `^9.39.4`. **Aucun voisin n'a adopté eslint 10.**
- `eslint-config-next` (16.4.3 ou 16.4.6) : peer `eslint >=9.0.0` → 9 et 10 acceptés ; l'écart 9/10 n'est donc **pas** un blocage technique immédiat, mais une **divergence d'outillage** entre repos (règles/correctifs eslint 10 non homogènes ; la vitrine cumule en plus le mismatch next 16.4.6 / eslint-config-next 16.4.3).

### 4bis.3 Réponse à « incohérence ? »

**Oui, incohérence inter-dépôts confirmée** (eslint 10.14.0 ici contre 9.39.5 partout ailleurs), sans incohérence interne ici (peer ranges satisfaites, lint vert, lock figé). La migration 9 → 10 n'a été faite que dans ce dépôt.

## 5. Item 5 — `package-lock.json` dans chaque repo Next (vérification superficielle, sans clonage)

| Dépôt local | Type | Lock ? | lockfileVersion | next (lock) |
|---|---|---|---|---|
| plateforme-mindgraphixsolution (ce dépôt) | Next 16 | ✓ `package-lock.json` (228 Ko) | 3 | 16.4.6 |
| site-vitrine-mindgraphixsolution | Next 16 | ✓ (220 Ko) | 3 | 16.4.6 |
| friperie-app | Next 16 | ✓ (247 Ko) | 3 | 16.4.6 |
| plateforme-mindgraphixsolution-securite-centre-controle | Next 16 | ✓ (236 Ko) | 3 | 16.4.3 |
| mgs-production-reconcile-20261112 | Next 16 (snapshot) | ✓ (236 Ko) | 3 | 16.4.3 |
| mgs-test-suspension | Next 16 (minimal) | ✓ (46 Ko) | 3 | 16.4.3 |
| FasoMode | Expo / RN (pas Next) | ✓ (487 Ko) | 3 | n/a |
| mgs-agency-connector | script Node (pas un app) | ✗ absent | — | — |
| mgs-agents | répertoire vide | N/A | — | — |

Tous les locks présents déclarent `lockfileVersion: 3` (npm ≥ 9), donc `npm ci` est utilisable partout (CI de ce dépôt l'utilise : `ci.yml:32`).

## 6. Écarts manifestes confirmés (synthèse)

1. **CI Node 22 ↔ local mise Node 26** (26.8.1 cité en consigne, 26.13.0 résolu ici via `omarchy-tools.toml`) — et **aucun pin de projet** (`.nvmrc`/`engines`/`mise.toml`) nulle part. ⚠
2. **Plancher réel Node ≥ 22 non déclaré** : `@supabase/supabase-js` 2.119.0 (`engines: node >=22.0.0`). `engines` absent du `package.json`. ⚠
3. **next 16.4.3 → 16.4.6 inégalement propagé** : 16.4.6 ici/friperie/vitrine(lock) ; **16.4.3 encore** sur securite-centre-controle, reconcile-20261112, test-suspension (contexte « SecurityFatalError », cf. `docs/ETAT-DU-PROJET.md`). ⚠ (à arbitrer par l'opérateur — hors modification ici)
4. **Vitrine** : `next@^16.4.6` (lock 16.4.6) avec **`eslint-config-next` épinglé 16.4.3** — désalignement next/eslint-config-next. ⚠ (vitrine, hors dépôt audité)
5. **`deno.lock` périmé dans ce dépôt** : next 16.4.3 / react 19.2.8 / eslint 9 / supabase-js 2.118.0 / specifiers `ws`, `@types/ws` absents du `package.json` (signature d'une variante centre-controle). ⚠/✗ — le lock décrit un manifeste qui n'existe plus ; `deno check --frozen` passe probablement parce que les fonctions `supabase/functions` n'importent que `jsr:@std/assert` et des URLs `esm.sh`, mais le lock ment sur l'ensemble npm.
6. **eslint 10 (ce dépôt) vs eslint 9 (tous les voisins)** — divergence d'outillage ; peer ranges OK ; lint vert ici (exit 0, 2026-11-18). ⚠
7. **`@types/node ^26` (26.6.6) sur CI Node 22** — types plus récents que le runtime ; voisins en `^20`. ⚠
8. **`overrides.minimatch ^11.0.7`** (pkg + lock 11.0.7) — cohérent en interne ; l'exception est documentée dans `ci.yml:33-39` (advisory picomatch, gate `npm audit --omit=dev`). ✓ assumé.
9. Aucun `engines`, aucun fichier de pin Node, **dans aucun des 8 dépôts inspectés** (dont FasoMode). ⚠
10. **mgs-test-suspension** : `typescript 7.0.2` — hors borne `typescript-eslint` (`<6.1.0`) ; sans ESLint, donc sans conflit détecté, mais hors piste supportée. ⚠ (hors dépôt)

## 7. Ce qui est cohérent (✓)

- `next` 16.4.6 = lock = `eslint-config-next` = `node_modules` installé (ce dépôt).
- `react`/`react-dom` 19.3.1 exact, pkg = lock = peer de react-dom.
- `typescript` 5.9.3 = lock ; borne `typescript-eslint` `<6.1.0` respectée.
- `@typescript-eslint/*` 8.72.2 alignés entre eux (parser/plugin/estree/utils/… tous 8.72.2).
- `overrides.minimatch` 11.0.7 respecté dans le lock.
- `lockfileVersion: 3` partout où un lock existe.
- Lint ce dépôt : vert (exit 0) le 2026-11-18, eslint 10.14.0.
- CI : SHA-pinnés pour checkout/setup-node (`actions/checkout@3d3c42e… # v7.0.1`, `setup-node@949feb… # v7.1.0`), `permissions: contents: read`, `concurrency` avec `cancel-in-progress`. ✓ (hors objet mais noté)
- Seul `ci.yml` épingle Node (aucune divergence entre workflows). ✓

## 8. Recommandations (document seul — aucune modification appliquée)

1. Déclarer `engines: { "node": ">=22.0.0" }` dans `package.json` (plancher supabase-js) et idéalement ajouter un `.nvmrc` (`22`) ou `mise.toml` (`node = "22"`) pour aligner CI et local — à décider.
2. Régénérer `deno.lock` contre le manifeste courant (next 16.4.6 / react 19.3.1 / eslint 10 / supabase-js 2.119.0) ou le supprimer s'il est sans usage (CI l'invoque en `--frozen` : vérifier l'intention avant suppression).
3. Propager next 16.4.6 (+ `eslint-config-next` 16.4.6) aux trois checkouts restés en 16.4.3 (securite-centre-controle, reconcile-20261112, test-suspension) **si** l'advisory SecurityFatalError les concerne — décision opérateur.
4. Aligner la vitrine : `eslint-config-next` 16.4.3 → 16.4.6 (ou repasser `next` à `^16.4.3` si l'épinglage était délibéré — ce n'est pas documenté).
5. Arbitrer eslint 9 → 10 chez les voisins, ou documenter pourquoi ce dépôt est seul en 10 (dépendances `typescript-eslint` peer OK des deux côtés).
6. Aligner `@types/node` sur le runtime CI (22) ou CI sur les types (26) — au choix, mais explicitement.
7. Ajouter `node-version-file`/`engines` check dans CI si un pin fichier est adopté.

## 9. Limites de l'audit

- Aucune requête réseau (advisories, versions distantes, état GitHub) n'a été effectuée ; les « SecurityFatalError » et l'état des PR sont cités **d'après les documents du dépôt** (`docs/ETAT-DU-PROJET.md`), pas vérifiés en direct.
- Les dépôts voisins sont des **checkouts locaux** à des dates variables (securite-centre-controle : lock du 2026-11-11 ; friperie : 2026-11-17 ; vitrine : 2026-11-18) — leurs `package.json` peuvent différer de `origin/master` distant. Aucune garantie de fraîcheur.
- `npm run lint` vérifié uniquement dans le checkout principal (node_modules installé au 2026-11-18), pas dans le worktree d'audit (non installé).
- `deno check --frozen` non exécuté (hors périmètre document-only ; le constat de péremption du `deno.lock` repose sur la lecture du fichier).

## 10. Commandes exécutées (attestation)

```
git -C "$BASE" fetch origin
git -C "$BASE" worktree add /home/philiusdev/.cache/mgs-agent-audit-config -b docs/audit-config origin/master
lS/find : .nvmrc, mise.toml, .mise.toml, .tool-versions, .node-version (absents)
mise ls ; mise current          # node 26.13.0 résolu (workdir), 22.23.5 & 26.8.1 installés
cat package.json ; cat package-lock.json (parse node)   # versions exactes, peers, engines
grep -rniI "node-version|NODE_VERSION" .github/         # ci.yml:25 uniquement
grep -rniI "16\.4\.3|16\.4\.6" .                        # deno.lock périmé, docs
npm run lint (checkout principal)                        # exit 0, aucune sortie
ls -la des checkouts voisins (package.json / package-lock.json lus, locks parsés)
```

*Document rédigé le 2026-11-18. Aucun code, manifeste ou lockfile n'a été modifié ; ce fichier est le seul livrable.*
