# Analyse d'un dépôt GitHub avant « Nouveau client depuis un dépôt »

> Référence de l'analyseur livré : `lib/depot-analyse.ts` (logique pure) et la
> route `app/api/admin/development/providers/github/analyser/route.ts`.
> Vérifiée dans le dépôt au commit `ec94748` (origin/master, 2026-11-18).
> Toute phrase de cette fiche est vérifiable dans les fichiers cités ; quand
> un comportement vient d'un test, la référence de test est indiquée.

## 1. À quoi il sert

C'est l'outil du parcours **« Nouveau client depuis un dépôt »** de la console
d'administration (mode `depot_existant` du formulaire `components/admin/provisionner-site.tsx`,
visible dans l'onglet développement). Dès que l'opérateur désigne un dépôt GitHub déjà
accessible (typiquement un dépôt appartenant à un compte GitHub connecté par le client),
la route ci-dessous est appelée automatiquement : elle renvoie un
« peigne » — une suite de contrôles factuels sur le dépôt, les comptes de semence qu'il
déclare et sa liaison éventuelle à un projet Vercel — afin de décider sur des preuves,
pas sur des suppositions, si le dépôt est un bon candidat au rattachement. En cas
d'échec, un « Réessayer » discret laisse l'opérateur relancer l'appel ; le type de site
probable (`type_site`, heuristique documentée en §3) pré-remplit la sélection du type.

Mise à jour (auto-analyse, branche `feat/wizard-auto-analyse`) : le mode `depot_existant`
du wizard appelle la route **automatiquement à la sélection d'un dépôt**
(`void analyserDepot(depot.full_name)` dans le gestionnaire de clic de la liste) et
pré-remplit le type de site quand `type_site.valeur` est connu ; en cas d'échec, un
« Réessayer » discret (text-button) relance l'appel. La fiche décrit toujours la route
elle-même ; le bouton « Analyser le dépôt » a disparu.

Ce que le peigne **n'est pas** : ni une revue de code, ni un audit de sécurité du dépôt,
ni une preuve que le dépôt déployera correctement. C'est un instantané factuel,
rendu tolérant aux pannes (section 7).

## 2. Accès

```
GET /api/admin/development/providers/github/analyser?repository=owner/repo[&compte_id=<uuid>]
```

- **Méthode** : `GET` uniquement (seul export de la route, aucun corps).
- **`repository`** (obligatoire) : `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`, longueur 3 à 201.
  Identifiants invalides → **400** `Identifiant de dépôt GitHub invalide.`
- **`compte_id`** (facultatif) : UUID d'un compte GitHub connecté de la console
  (`admin_provider_accounts`). Fourni → le jeton **personnel** de son propriétaire est
  utilisé (`jetonCompte`, `lib/comptes-fournisseurs.ts`) ; servi uniquement à lui, ou
  s'il l'a partagé. Omis → jeton de la plateforme `MGS_GITHUB_TOKEN`.
- **Autorisation**, dans l'ordre :
  1. `requirePlatformPermission(request, "development.view")` (`lib/platform-admin-auth.ts`) —
     sans session valide → **401** ; session sans la permission → **403** ; compte verrouillé → **423**.
  2. `roleAutorisePermission(role, "github.view")` (`lib/permissions-administration.ts`) —
     sinon **403** `Accès aux dépôts GitHub refusé.`
- **Limitation de débit** : `verifierLimiteFournisseur("provider_repository", …)`
  (`lib/admin-provider-rate-limit.ts` → RPC `consume_admin_provider_rate_limit`,
  `supabase/migrations/202611070002_limiter_acces_fournisseurs_admin.sql`) —
  **60 requêtes / 15 min** par administrateur, **240 / 15 min** par IP
  (compteurs par fenêtre glissante de 15 minutes). Dépassement → **429**
  (`Retry-After: 900`) ; limiteur indisponible → **503** (`Retry-After: 60`).
- **Jeton Vercel** : `MGS_VERCEL_TOKEN` (variable d'environnement serveur) pour la
  liaison Vercel ; absent → `vercel.statut = "non_verifie"` (jamais « absent »).
- Réponse **200** : `Cache-Control: no-store, private`, jetons **jamais** dans le corps.

## 3. Le contrat JSON (GET 200)

```json
{
  "repository": {
    "full_name": "owner/repo",
    "default_branch": "main",
    "archived": false,
    "pushed_at": "2026-11-10T12:34:56.000Z"
  },
  "checks": [
    { "libelle": "Branche par défaut présente", "ok": true, "detail": null }
  ],
  "administrateur": {
    "emails": ["admin@client-example.fr"],
    "source": "supabase/migrations/202610010001_seed_admins.sql"
  },
  "vercel": {
    "statut": "lie",
    "projet": { "id": "prj_…", "nom": "site-client", "url": "https://site-client.vercel.app" },
    "raison": null
  },
  "type_site": { "valeur": "boutique", "raison": "détecté stripe dans package.json" }
}
```

| Champ | Type | Notes |
| --- | --- | --- |
| `repository.full_name` | string | Renvoyé par GitHub ; comparaison insensible à la casse avec le paramètre, sinon **502**. |
| `repository.default_branch` | string \| null | Tronqué à 255 caractères. `null` si GitHub ne renseigne pas. |
| `repository.archived` | boolean | `true` uniquement si GitHub dit archivé ; `false` aussi quand le statut est **inconnu** (le check correspondant échoue alors, voir §4). |
| `repository.pushed_at` | string ISO \| null | `null` si absent ou illisible. |
| `checks[]` | array | Toujours les **7** contrôles, dans l'ordre fixe de §4. `detail` : `null` si `ok`, sinon explication. |
| `administrateur.emails[]` | string[] | ≤ 10 adresses, minuscules, dédupliquées (§5). |
| `administrateur.source` | string \| null | Chemins des fichiers semences ayant fourni des emails, joints par `", "`, tronqués à 500 caractères ; `null` si aucun. |
| `vercel.statut` | `"lie" \| "absent" \| "non_verifie"` | Voir §6. |
| `vercel.projet` | object \| null | Renseigné seulement si `statut: "lie"` ; `url` = alias de production si connu, sinon `null`. |
| `vercel.raison` | string \| null | `null` si `lie` ; explication sinon. |
| `type_site.valeur` | `"boutique" \| "vitrine" \| "custom" \| "application" \| null` | Heuristique documentée ci-dessous ; `null` quand rien n'est clair (le frontend ne pré-remplit pas). |
| `type_site.raison` | string \| null | Fait source de la détection (`détecté expo dans package.json`…), ou raison du `null`. |

### `type_site` — heuristique (fonction pure `lib/depot-analyse-type.ts`)

La détection lit uniquement l'arbre déjà récupéré et le `package.json` le plus
proche de la racine (un seul fichier supplémentaire) ; rien n'est inventé :

1. **application** — `expo` ou `react-native` dans `dependencies`/`devDependencies`/
   `peerDependencies`/`optionalDependencies`, ou `expo`/`react-native` en mot entier
   dans `scripts` ;
2. **boutique** — un dépôt `shopify`/`stripe`/`woocommerce` (sous-chaîne, p. ex.
   `@stripe/stripe-js`), un de ces mots en mot entier dans `scripts`, ou un chemin
   de l'arbre contenant `shopify`, `stripe` ou `woocommerce` (tri déterministe) ;
3. **next** sans `expo` dans les scripts — **vitrine**, ou **custom** si `prisma`
   ou `@prisma/client` est présent (plateforme sur mesure) ;
4. sinon — **custom** si `package.json` est lisible ; **null** sinon (absent,
   JSON invalide, ou arbre indisponible).

Précédence : application > boutique > next > custom/null. Un dépôt avec `expo` **et**
`stripe` est donc classé « application ». C'est une aide au pré-remplissage —
jamais une preuve : le type enregistré reste modifiable par l'opérateur.

## 4. Les 7 contrôles (« checks »), dans l'ordre émis

| # | Libellé (exact) | `ok` quand | Ce que ça prouve | Ce que ça ne prouve PAS |
| --- | --- | --- | --- | --- |
| 1 | Branche par défaut présente | `default_branch` renvoyée et non vide après `trim()` | GitHub expose une branche par défaut lisible | Qu'elle est à jour, saine ou que le dépôt y fonctionne |
| 2 | Dépôt non archivé | `archived === false` (renseignement GitHub explicite) | GitHub déclare le dépôt actif | Qu'il recevra encore des pushs ; un statut inconnu fait échouer le check avec un `detail` explicite |
| 3 | Dépôt publié récemment | `pushed_at` analysable et âge < **400 jours** (`SEUIL_PUSH_JOURS`, `lib/depot-analyse.ts`) | Une activité récente | Une activité *utile* ; un dépôt gelé depuis 399 jours passe |
| 4 | Arbre de fichiers complet | Arbre récupéré **et** `truncated` GitHub ≠ vrai | La lecture des fichiers porte sur l'arbre entier | Que l'analyse de contenu est complète ailleurs (voir §6 et §10) |
| 5 | README présent | Un segment de chemin `readme(.<ext>)?` (casse ignorée, regex `^readme(\.[a-z0-9]+)?$`) | Présence d'un fichier README quelque part | Sa qualité, sa véracité, ni qu'il documente l'exploitation |
| 6 | package.json présent | Un segment `package.json` (casse ignorée) | Le dépôt ressemble à un projet Node | Que le build fonctionne, ni que le dépôt est Node à la racine |
| 7 | URLs en HTTPS | Toutes les URLs collectées (fiche `html_url` + URLs des ≤ 4 fichiers candidats + alias Vercel lié) sont absolues et `https:` | Syntaxe des URLs relevées | Qu'elles répondent, existent ou sont sûres (aucune requête HTTPS sortante n'est faite) |

Règles transverses (`construirePeigne`) : chaque fait illisible produit un check
`ok: false` avec un `detail` explicite — jamais une valeur supposée vraie. Un arbre
**tronqué** (drapeau GitHub `truncated`, ~100 000 entrées max ; la route retient au
plus 100 000 chemins et lit 4 Mo max) est signalé par le check 4 en `false`, et les
checks 5–6 s'appuient alors sur un arbre partiel (un chemin absent reste introuvable,
mais l'absence n'est plus une preuve) ; un arbre **indisponible** donne des `detail` du type
« … non vérifiable. ». Aucune URL détectée → check 7 `ok: true` avec
`detail: "Aucune URL détectée ; rien à valider."`.

## 5. Emails seed — ce qui est cherché, ce qui ne l'est pas

Fichiers candidats (les seuls lus, **au plus 4** : `MAX_FICHIERS_CANDIDATS`), classés
par pertinence puis chemin (tri déterministe, indépendant de l'ordre de l'arbre) :

| Niveau | Motif de chemin |
| --- | --- |
| 0 | `supabase/migrations/*seed*` (semences officielles du schéma) |
| 1 | `seed*.(sql\|ts\|js\|mjs\|cjs\|json\|yml\|yaml)` n'importe où ; `prisma/seed*` |
| 2 | chemin contenant `admin` **et** (`seed` ∣ `migrations` ∣ `supabase`) |
| 3 | `.env.example` et `.env.local.example` **exactement** (indices de variables) |

Exclusions systématiques : `node_modules`, `dist`, `.next`, `vendor`, segment `lock`,
fichiers de verrouillage (`yarn.lock`, `package-lock.json`, `composer.lock`…), et
**tout vrai fichier `.env`** (`.env`, `.env.local`, `.env.production`…). Seuls
`.env.example` / `.env.local.example` sont admis — jamais un secret réel n'est lu.

Extraction (`extraireEmails`) : regex générale
`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`, minuscules, dédupliquées, dans
l'ordre d'apparition. **Placeholders écartés** : domaines `example.*` / `test.*` /
`domain.com` / `localhost` ; préfixes `your-domain`, `votre-domaine`, `mon-domaine`,
`ton-domaine`, `change-me`, `placeholder`… ; marqueurs `xxx`, `placeholder`, `changeme`,
`exemple`, `__`, dans la partie locale **ou** le domaine. **Pas d'invention** : seules
des adresses littéralement présentes dans les ≤ 4 fichiers sont rendues ; au plus
**10** adresses (`MAX_EMAILS`), par extraction et au total ; `source` liste les chemins
qui en ont fourni (§3). Un dépôt sans semence exploitable renvoie `emails: []` et
`source: null` — c'est un résultat, pas une erreur.

## 6. Liaison Vercel — par nom uniquement

- Un projet Vercel est considéré lié si `link.type === "github"` **et**
  `link.repo` (après `trim`, casse ignorée) **égale** `full_name` (après `trim`,
  casse ignorée). `link.repoId` est **volontairement ignoré** (voir le test
  `trouverProjetVercelPeigne ignore link.repoId`, `tests/depot-analyse.test.mjs`) ;
  un projet lié « seulement par id » ne matche pas.
- La liste vient de `GET https://api.vercel.com/v9/projects`, jusqu'à **5 pages de 100
  projets** (`MAX_PAGES_VERCEL`, `PAR_PAGE_VERCEL`). Le jeton `MGS_VERCEL_TOKEN` de la
  plateforme est toujours essayé en premier ; s’il est absent ou refusé par Vercel
  (401/403/404), la route retombe sur le jeton personnel Vercel de l’appelant (compte
  connecté avec le même email), résolu via `jetonCompte`. Sans jeton utilisable,
  `vercel.statut` vaut `non_verifie` avec une `raison` précise
  (`MGS_VERCEL_TOKEN: accès refusé` et/ou `aucun jeton personnel Vercel configuré`).
- Statuts : **`lie`** (trouvé ; `projet{id,nom,url}`, `url` = alias de production
  `targets.production.alias[0]` si connu, préfixée `https://` au besoin, sinon `null`) ;
  **`absent`** (liste lisible scannée jusqu'à 500 projets, aucun ne référence le dépôt —
  `raison` affiche le nombre scanné) ; **`non_verifie`** (jeton absent ou refusé, la
  plateforme comme le jeton personnel, Vercel injoignable, réponse non-OK ou liste
  illisible — `raison` explique). **Une panne n'affirme jamais l'absence.**
- **Équipe Vercel non couverte** : la route n'envoie aucun `teamId` (le `v9/projects`
  appelé ne voit que les projets du compte du jeton) ; aucune variable
  `MGS_VERCEL_TEAM_ID` n'est lue ici. Un projet hébergé sur une équipe ne sera donc pas
  détecté — c'est une limite assumée (§10), pas un bug d'affichage.
- Le paramètre `compte_id` ne change **que** le jeton GitHub côté lecture du dépôt.
  La liaison Vercel essaie d’abord `MGS_VERCEL_TOKEN`, puis retombe sur le jeton
  personnel Vercel de l’appelant (même email, via `jetonCompte`) si le jeton
  plateforme est absent ou refusé (401/403/404).

## 7. Erreurs et dégradation

La lecture du **dépôt lui-même** est la seule bloquante ; tout le reste dégrade un
check et la réponse reste **200**.

| Code | Quand | Corps / signification |
| --- | --- | --- |
| 400 | `repository` ou `compte_id` invalide (regex/UUID) | `Identifiant de dépôt GitHub invalide.` |
| 401 | Pas de session administrateur (ou inactive) | `Connexion requise.` — se reconnecter, pas de boucle 403 |
| 403 | Permission `development.view` absente, ou rôle sans `github.view`, ou compte non administrateur | Droits insuffisants / accès refusé |
| 404 | Dépôt introuvable **ou** `compte_id` non accessible / non partagé (`jetonCompte`) | Les deux rendent 404 — indistincts volontairement |
| 429 | Limite `provider_repository` dépassée (§2) | Réessayer dans 15 minutes (`Retry-After: 900`) |
| 502 | GitHub renvoie un `full_name` différent du demandé | « GitHub a renvoyé un dépôt différent de celui demandé. » |
| 503 | Admin non configuré, compte verrouillé/illisible, jeton GitHub absent, GitHub non-OK ou injoignable, `compte_id` illisible (503), jeton de compte non déchiffrable — selon le cas | Toujours « lecture/vérification impossible », jamais un demi-succès masqué |
| 503 | **Limiteur indisponible** | « La protection anti-abus est temporairement indisponible. » (`Retry-After: 60`) |
| 423 | Compte administrateur verrouillé | Outre 503/403 ci-dessus |

**Dégrade sans casser (HTTP 200, check `ok: false` ou Vercel `non_verifie`)** : échec de
l'arbre GitHub (`indisponible` / `tronque`) ; échec de lecture d'un fichier candidat
(ignoré silencieusement, `null`) ; échec ou quota de la liste Vercel ; URL manquante ou
illisible sur la fiche ; `pushed_at` absent ; `archived` non renseigné. Même en échec
total de l'analyse de contenu, la réponse 200 avec des checks dégradés est le contrat.

## 8. Sécurité et confidentialité

- **Lecture seule** d'un dépôt que son propriétaire a rendu accessible (ou invité) ; la
  route n'expose **aucune** écriture (aucun appel `POST/PUT/PATCH/DELETE` vers GitHub,
  aucune mutation Vercel).
- Le jeton `MGS_GITHUB_TOKEN` (et le jeton personnel via `compte_id`) et
  `MGS_VERCEL_TOKEN` sont **uniquement côté serveur** ; jamais journalisés, jamais
  renvoyés dans le corps (vérifié : la réponse ne contient que des données du dépôt).
- Les lectures réseau sont bornées : 8 s par requête (`AbortSignal.timeout`), en-tête
  GitHub `X-GitHub-Api-Version: 2022-11-28`, limites de taille (1 Mo par réponse JSON,
  4 Mo pour l'arbre), `Cache-Control: no-store, private` sur la réponse.
- Journaux serveur préfixés `[mgs-development-github-analyser]` avec messages sans jetons.
- Données personnelles : les emails extraits proviennent de fichiers que le dépôt
  expose à ses lecteurs ; ils restent côté plateforme (console admin), ne
  sont ni transmis à des tiers ni stockés par la route (aucun écrit en base ici).

## 9. Aller plus loin — CI et tests

- **CI** (`.github/workflows/ci.yml`) : `npm audit --audit-level=low --omit=dev` (les
  dépendances d'exécution seulement — la CI commente que les devDependencies suivent ce
  profil) ; `node --experimental-strip-types --test "tests/*.test.mjs" …` — **cette
  suite inclut `tests/depot-analyse.test.mjs`**, qui couvre la logique pure de
  `lib/depot-analyse.ts` (candidats, placeholders, liaison Vercel, checks, seuil 400 j),
  et `tests/depot-analyse-type.test.mjs`, qui couvre la détection `type_site`
  (`lib/depot-analyse-type.ts`). La route elle-même n'est pas testée unitairement
  (elle parle réseau).
- **Avant toute modification d'heuristique** (extraction d'emails, choix des candidats,
  liaison Vercel, seuil, regex README…) : lire la route **et** la lib **et** le test —
  le test fait foi de l'intention ; les changements doivent le faire passer ou le
  mettre à jour explicitement, jamais le contourner. Rejouer ensuite la suite CI
  ci-dessus.

## 10. Limites et maintenabilité

- **Contenu hors semence** : un compte admin déclaré ailleurs que dans un candidat
  (ex. `src/users.ts`, constante de seed sans le motif du §5) n'est pas détecté ;
  `emails: []` ne prouve pas l'absence de comptes.
- **Monorepo profond** : l'arbre récursif GitHub est plafonné (~100 000 entrées,
  drapeau `truncated`) ; la route lit 4 Mo d'arbre et 1 Mo par fichier. Au-delà, le
  check 4 est `false` et l'analyse de chemins partielle — limite structurelle, pas un
  défaut de configuration.
- **Vercel teams** : non couvertes (pas de `teamId`, §6).
- **Erreurs de syntaxe URL** : le check 7 valide la forme, pas la vie ni la sûreté.
- **Rôles autorisés** : `development.view` + `github.view` — dépend de
  `PERMISSIONS_PAR_ROLE` (`lib/permissions-administration.ts`) ; tout changement de
  matrice de permissions modifie l'audience de la route sans toucher au code.
- **Fichiers de référence** : `lib/depot-analyse.ts` (pur), `…/github/analyser/route.ts`
  (réseau, gardes, contrat), `tests/depot-analyse.test.mjs` (preuve), migration
  `202611070002_limiter_acces_fournisseurs_admin.sql` (quota). Toute divergence entre
  cette fiche et ces fichiers se traite en faveur des fichiers.

## 11. Dépannage rapide (opérateur)

| Symptôme | Cause probable | Geste |
| --- | --- | --- |
| **400** à chaque tentative | Format `repository` non conforme (ex. `owner`/`repo`, majuscules OK mais espaces ou URL) | Corriger en `owner/repo` |
| **401** après une pause | Session inactive (inactivité admin) ou déconnectée | Se reconnecter ; le 401 n'est pas un bug |
| **403** « Accès aux dépôts GitHub refusé. » | Rôle sans `github.view` (ex. `support`, `accounting`) | Demander le rôle adéquat à un propriétaire/admin |
| **404** « Dépôt introuvable… » | Dépôt inexistant, **privé et hors portée du jeton**, ou faute de frappe | Vérifier la visibilité depuis le compte GitHub (mode avec `compte_id`) |
| **429** | Rafale : > 60 appels / 15 min pour l'admin (ou > 240 / IP) | Attendre le `Retry-After` (900 s) |
| **502** | GitHub renvoie un autre dépôt que celui demandé (redirection/renommage inattendu) | Re-demander le dépôt par son nom courant |
| **503** `MGS_GITHUB_TOKEN` | Variable d'environnement absente côté serveur | Configurer la variable, redémarrer |
| **503** « protection anti-abus » | Limiteur Supabase indisponible (RPC `consume_admin_provider_rate_limit` injoignable) | Vérifier Supabase ; ne pas contourner la garde |
| Checks 5–6 en `ok: false` sur gros monorepo | Arbre tronqué (see §10) | Considérer le résultat partiel ; ne pas conclure « pas de README » |
| `vercel.statut: "non_verifie"` en boucle | `MGS_VERCEL_TOKEN` absent/refusé (401/403/404) et aucun jeton personnel Vercel utilisable | Lire la `raison` : elle distingue `MGS_VERCEL_TOKEN: accès refusé` de `aucun jeton personnel Vercel configuré` ; brancher le jeton personnel de l’appelant ou corriger la variable |

## 12. Exemple de réponse dégradée (HTTP 200)

```json
{
  "repository": {
    "full_name": "owner/repo",
    "default_branch": "main",
    "archived": false,
    "pushed_at": null
  },
  "checks": [
    { "libelle": "Branche par défaut présente", "ok": true, "detail": null },
    { "libelle": "Dépôt non archivé", "ok": true, "detail": null },
    { "libelle": "Dépôt publié récemment", "ok": false,
      "detail": "Aucune date de push exploitable renvoyée par GitHub." },
    { "libelle": "Arbre de fichiers complet", "ok": false,
      "detail": "L’arbre de fichiers est indisponible : présence des fichiers non vérifiable." },
    { "libelle": "README présent", "ok": false,
      "detail": "Arbre indisponible : présence du README non vérifiable." },
    { "libelle": "package.json présent", "ok": false,
      "detail": "Arbre indisponible : présence du package.json non vérifiable." },
    { "libelle": "URLs en HTTPS", "ok": true, "detail": "Aucune URL détectée ; rien à valider." }
  ],
  "administrateur": { "emails": [], "source": null },
  "vercel": {
    "statut": "non_verifie",
    "projet": null,
    "raison": "Le jeton Vercel (MGS_VERCEL_TOKEN) n’est pas configuré côté serveur."
  }
}
```

C'est volontaire : la fiche est transmise à l'opérateur avec ce qui est connu, et les
`detail` disent précisément quoi revérifier — jamais de conclusion fausse par silence.

## 13. Annexe — points de preuve (constantes et chemins)

| Fait | Où (fichier:ligne, commit `ec94748`) |
| --- | --- |
| Seuil de fraîcheur échéance | `lib/depot-analyse.ts:23` — `SEUIL_PUSH_JOURS = 400` |
| Max fichiers candidats | `lib/depot-analyse.ts:17` — `MAX_FICHIERS_CANDIDATS = 4` |
| Max emails rendus | `lib/depot-analyse.ts:20` — `MAX_EMAILS = 10` |
| Exclusions (deps/verrous/.env) | `lib/depot-analyse.ts:25-53` — `SEGMENTS_INTERDITS`, `cheminExclu` |
| Priorités de candidats | `lib/depot-analyse.ts:63-79` — `prioriteCandidat` |
| Placeholders email | `lib/depot-analyse.ts:107-130` — `DOMAINES_REMPLACEMENT`, `PREFIXES_REMPLACEMENT`, `MARQUEURS_REMPLACEMENT` |
| Liaison Vercel par nom | `lib/depot-analyse.ts:164-179` — `trouverProjetVercelPeigne` |
| Construction des checks | `lib/depot-analyse.ts:231-309` — `construirePeigne` |
| Détection `type_site` | `lib/depot-analyse-type.ts` — `detecterTypeSite`, `cheminPackageJsonPrioritaire` ; câblage route : lecture du package.json le plus proche de la racine, réponse `type_site` |
| Limites réseau route | `app/api/admin/development/providers/github/analyser/route.ts:20-26` — `LIMITE_REPONSE` (1 Mo), `LIMITE_ARBRE` (4 Mo), `DELAI_REQUETE_MS` (8 s), `MAX_PAGES_VERCEL` (5 × 100), `MAX_URLS` (50) |
| Troncature arbre | `…/route.ts:143` — `.slice(0, 100_000)` |
| Gardes (permissions) | `requirePlatformPermission` (`lib/platform-admin-auth.ts`), `roleAutorisePermission` (`lib/permissions-administration.ts`) |
| Quota `provider_repository` | RPC `consume_admin_provider_rate_limit`, `supabase/migrations/202611070002_limiter_acces_fournisseurs_admin.sql` — 60/15 min admin, 240/15 min IP |
| Preuve de comportement | `tests/depot-analyse.test.mjs` (14 cas `node:test`, assert strict) |
| CI qui l'exécute | `.github/workflows/ci.yml` — step `node --experimental-strip-types --test "tests/*.test.mjs" …` |

## 14. Vérification rapide (checklist auditeur)

1. `grep -rn "github/analyser" --exclude-dir=node_modules .` → les chemins de cette
   fiche et l'appel client du wizard (`components/admin/provisionner-site.tsx`,
   déclenché automatiquement à la sélection d'un dépôt) ; aucun autre appel.
2. `sed -n '295,330p' …/route.ts` → ordre des gardes : `development.view` → `github.view`
   → zod → `verifierLimiteFournisseur("provider_repository")` → jeton GitHub.
3. `node --experimental-strip-types --test tests/depot-analyse.test.mjs` → 14 tests verts.
4. Vérifier qu'aucune réponse ne contient de valeur de jeton : `grep -n "MGS_" …/route.ts`
   → lectures d'environnement serveur et nom de variable dans un message d'erreur,
   jamais de valeur ; le corps 200 ne renvoie que des données du dépôt.
5. Confronter cette fiche aux fichiers en cas de doute — les fichiers font foi.

