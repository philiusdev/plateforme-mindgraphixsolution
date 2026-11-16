# Budgets de performance — Centre de controle MGS

Phase 4 (performance base de donnees & application). Mesures locales de ce
poste, build de production, cloture de la branche `agents/performance-db`.

Convention de lecture : chaque chiffre est tiquete `PROUVE` (mesure ici),
`NON PROUVE` (mesure ici mais pas sur la cible) ou `BLOQUE` (non mesurable
depuis ce poste). Le cahier des charges de la plateforme vise les budgets
LCP < 2,5 s, INP < 200 ms, CLS < 0,1 et, si possible, < 200 Ko compresse par
page.

---

## 1. Build de production : avant / apres

**Methode.** `npm run build` (Turbopack par defaut) **echoue dans ce
worktree** : `error: Could not find the Next.js package (next/package.json)`,
parce que `node_modules` est un lien symbolique vers le checkout principal et
que le `turbopack.root` de `next.config.ts` est le worktree lui-meme
(« files outside of the workspace root are not compiled »). C'est une
propriete de l'environnement du worktree, pas du code : le meme repertoire
construit sans erreur dans le checkout principal. Les chiffres ci-dessous
viennent donc d'un build **webpack** (`npm run build -- --webpack`, meme
Next 16.4.6, meme TypeScript), exerce sur le MEME source avant et apres les
changements. Un build Turbopack cote checkout principal reste a faire pour
relever le cout exact en chunks Turbopack ; la tendance (un chunk de page qui
baisse fortement) est structurelle et ne depend pas du bundler.

### Chunks de la console (`/`, page `app/page-*.js`)

| Mesure (octets) | Avant | Apres | Delta |
| --- | --- | --- | --- |
| `app/page-*.js` (chunk de la page console) | 776 063 | 244 348 | **−531 715 (−68,5 %)** |
| Ensemble de chunks servis par la page (`1501`, `7789`, `9310`→supprime, `app/page`, `app/error`, `app/layout`, `app/not-found`) | 929 746 | 300 975 | **−628 771 (−67,6 %)** |
| Total JS initial pour `/` (polyfills + framework + webpack + main-app + shared `fe7121e4` + `3310` + chunks page) | ~1 688 089 | 1 055 484 | **−632 605 (−37,5 %)** |
| Total JS initial pour `/`, gzip (mesure apres uniquement ; le build initial avant rebuild a ete ecrase) | non mesure | **321 924 (≈ 314,4 Ko, a 9)** | — |
| Total repertoire `.next/static/chunks` (*toutes routes*, code decoupe en plus de fichiers) | 3,1 Mo (161 fichiers) | 3,1 Mo (175 fichiers) | ~ egal (le code est deplace, pas supprime) |

Lecture : la coquille de la console ne livre plus les ~530 Ko des panneaux
d'onglets ; chaque onglet est un chunk asynchrone charge au premier affichage.
Les nombres « apres » valent pour la source finale de la branche ; le build
n'a pas ete rejoue apres l'edition de deux attributs `width`/`height` cote
vitrine (images), qui ne change pas la composition des chunks JS.

### Chunks asynchrones crees par le code-splitting (chargement a la demande)

Tous deja registres dans `.next/react-loadable-manifest.json` :

| Panneau | Chunks (Ko brut) |
| --- | --- |
| `tableau-sites` + partage avec `panneau-developpement` (`1172.*.js`, `3881.*.js` mutualise) | 93 + 78 |
| `panneau-developpement` seul (`3881.*.js` partage, `6453.*.js` partage avec facturation) | ~80 (partage) |
| `admin-agency` (onglet Agence) | `1932.*` 91 + `1873.*` 108 + `6453.*` 49 (partage) |
| `admin-vitrine` | `7856.*` 68 |
| `admin-journal` | `7024.*` 21 |
| `admin-activite-clients` | `420.*` 20 |
| `admin-securite` | `1491.*` 27 |
| `admin/panneau-facturation` (tire `admin-billing` + preuves en cascade) | `6942.*` 8 + `6453.*` 49 (partage) |
| `admin/onglets-plateforme` (registre + comptes fournisseurs) | `7840.*` 21 |
| `admin/registre-admins` | `8145.*` 18 |
| `admin/panneau-annonces` | `5316.*` 14 |
| `admin/panneau-commerce` | `8834.*` 12 |
| `admin/panneau-demandes` | `6998.*` 24 |
| Editeur CodeMirror `editeur-code` / `edition-sources` (inchangé, deja `next/dynamic`, `ssr: false`, ~600 Ko) | `2903.*` 429 + `9415.*` 76 + `ffaef6b3.*` 196 (partage) |

La charge initiale de `/` ne contient plus l'editeur ni aucun panneau.

`PROUVE (build local, webpack) / NON PROUVE (bundler de production Turbopack
sur Vercel)`.

---

## 2. Web vitals locaux — `/connexion` uniquement

Mesure headless Playwright (Chromium) contre `next start` **local** (build de
production webpack), 10 passages avec contexte neuf a chaque iteration :

| Metrique | Mediane | Min | Max |
| --- | --- | --- | --- |
| TTFB | 28,3 ms | 17,0 | 48,8 |
| FCP | 244,0 ms | 184,0 | 380,0 |
| LCP | 244,0 ms | 184,0 | 380,0 |
| CLS | **0,0** | 0 | 0 |
| DOMContentLoaded | 166,4 ms | 74,0 | 298,7 |
| load | 453,5 ms | 332,0 | 682,9 |

HTTP 200 sur les 10 passages. La suite Playwright existante passe
(`connexion.spec.ts` : 5/5 — le passage avec compte de test se marque
« compte absent » volontairement, comme en CI).

`PROUVE (local, build de production) / NON PROUVE (INP reelle, donnees reelles,
reseau reel : non mesurable depuis ce poste) / BLOQUE (la console authentifiee`
ne peut etre ouverte sans session ; les panneaux charges a l'ouverture d'onglet
n'ont pas pu etre exerces dans un navigateur ici — voir §9).

---

## 3. Budgets du cahier vs mesures

| Budget cahier | Cible | Mesure locale | Verdict |
| --- | --- | --- | --- |
| LCP < 2,5 s | < 2500 ms | 244 ms (`/connexion`) | ATTEINT en local (page legere) ; NON PROUVE pour la console `/` (non mesurable sans session) |
| INP < 200 ms | < 200 ms | non mesurable localement (pas d'interaction instrumentee produite) | **BLOQUE** |
| CLS < 0,1 | < 0,1 | 0,0 (`/connexion`) | ATTEINT en local ; console non mesuree |
| < 200 Ko compresse par page | < 200 Ko gzip | ~314 Ko gzip JS initial pour `/` | **NON ATTEINT** pour la console : ~187 Ko viennent du shell/framework/polyfills/React ; le budget n'etait probablement pense que pour le contenu applicatif. A trancher par le cahier ; ce qui est prouvable : le code applicatif de la coquille est 70 Ko gzip apres split (89 Ko → 70 Ko pour le chunk page). |

Reste `BLOQUE` : INP production, LCP/CLS sur la console authentifiee, taille
gzip telle que mesuree par Vercel (analyse de build Turbopack), temps reel en
reseau mobile Burkinabè (connexion 3G/4G degradee).

---

## 4. Les 10 lectures les plus frequentes de la console

Classement etabli par lecture du code (frequence de sondage du client :
cloche ~1 min, auto-actualisation de la console 15–120 s configurable —
`components/admin/centre-notifications.tsx`, `components/admin/actualisation.ts`)
et par cout de requete, pas par frequence supposee. `GET /api/health` est la
sonde de la plateforme (cache 60 s, PR #90), comptee ici.

| # | Route / source | Requete (fichier:ligne) | Predicate | Index existant | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET /api/admin/notifications` (cloche) | `app/api/admin/notifications/route.ts:84` tickets `in status(ouvert,en_cours) in priority(urgent,high) is archived_at=null order created_at desc limit 50` | ecurie `priority` | `tickets_actifs_queue_idx (status_rank,priority_rank,created_at desc,id) where archived_at is null` (202610300001) — le tri final par `created_at` n'est pas servi sans passer par `priority_rank` | **GAP → index propose** (§5) |
| 2 | `GET /api/admin/notifications` (cloche) | `app/api/admin/notifications/route.ts:143` sites `eq deployment_status=error, is archived_at=null, order deployment_updated_at desc nullsFirst:false limit 50` | `deployment_status`, tri `deployment_updated_at` | aucun (verifie sur toutes les migrations : aucune occurrence `create index` sur `deployment_status` / `deployment_updated_at`) | **GAP → index propose** |
| 3 | `GET /api/admin` (bandeau + onglet Sites) | `app/api/admin/route.ts:705` sites `count exact` + `order name/created_at` + `or ilike` | `isarchived_at`, tri | `sites_name_idx`, `sites_espace_nom_idx`, `sites_nom_trgm`, `sites_url_trgm`, `sites_reachable_vus_idx`, `sites_archives/actifs_created_at_idx` | COUVERT |
| 4 | `GET /api/admin/journal` | `app/api/admin/journal/route.ts:157` `admin_audit_log` `eq acteur?/cible?`, `gte/lt at`, `order at desc, id desc`, `count planned` | `acteur`, `cible`, `at` | `admin_audit_log_at_idx`, `admin_audit_log_acteur_idx (acteur, at desc)`, `admin_audit_log_cible_idx`, `admin_audit_log_cible_id_idx (where not null)` | COUVERT |
| 5 | `GET /api/admin/activite-clients` | `app/api/admin/activite-clients/route.ts:405` `customer_activity` `gte created_at (90 j)`, `order created_at desc, id desc`, `count exact` | `created_at` (+ `tenant_id` optionnel) | `customer_activity_created_idx (created_at desc, id desc)`, `customer_activity_tenant_created_idx`, trigrammes recherche (202610150002) | COUVERT |
| 6 | `GET /api/admin` (files Devis/Tickets) | `app/api/admin/route.ts:902` et `:960` leads/tickets `count exact` + `order created_at desc` / `status_rank, priority_rank, created_at desc`, plage archive | `archived_at`, `created_at` | `leads_actifs/archives_created_at_idx`, `tickets_actifs_queue_idx`, `tickets_archives_created_at_idx`, `tickets_priority_queue_idx`, `leads_created_at_idx`, `leads_status_created_at_idx` | COUVERT |
| 7 | `GET /api/admin/sites/operations` (+ appels archives) | `lib/site-operations.ts:62` (`eq site_id, in status(pending,running)`) et `:196` (`eq site_id, order created_at desc limit 1`) | `site_id`, `status` | index unique partiel `site_operations_en_cours_par_site (site_id) where status in ('pending','running')`, `site_operations_site_created_at_idx (site_id, created_at desc)` | COUVERT |
| 8 | `GET /api/health` (sonde, cache 60 s) | sondes via RPC (`derniere_migration`, `table_manquante` sur ~70 tables) — pas de SELECT table metier | RPC securisees | n/a (les RPC sont `stable security definer`) | COUVERT |
| 9 | `GET /api/admin/securite` (onglet Acces) | `app/api/admin/securite/route.ts:81` `api_request_log` `gte created_at`, `order created_at desc, id desc`, `count exact`, `range` | `created_at` | `api_request_log_created_at_idx (created_at desc)`, `api_request_log_site_creee_idx (site_id, created_at desc)`, `api_request_log_rate_idx` | COUVERT (voir §5, composite `id` discute et ECARTE) |
| 10 | `GET /api/admin/announceme…` / annonces | `app/api/admin/route.ts:993` `announcements` `order starts_at desc limit 20` ; `app/api/v1/announcements/route.ts:13` filtre `starts_at` + `target_site_ids` | `starts_at` | `announcements_starts_at_idx (starts_at desc)` | COUVERT (GIN `target_site_ids` evalue et ECARTE : table tres petite) |

Lectures edge (mentionnees, non classees) : `payment_proofs` file de l'onglet
Preuves → **GAP → index propose** (§5). `billing_invoices` (cloche echeances
et tableau debord) : l'index existant `billing_invoices_impayees_echeance_idx
(due_at, tenant_id) where status in ('open','uncollectible')` couvre deja la
lecture par echeance ; l'onglet billing du tableau de bord (`app/api/admin/
route.ts:1167-1182`, tri `issued_at`) n'a pas d'index de tri — **ECARTE
volontairement** : flux de paiement, zone intouchable (§8).

---

## 5. Index proposes — `supabase/migrations/202611160005_index_console_mgs.sql`

Fichier **cree**, jamais execute depuis ce poste (pas d'acces aux bases
projet depuis ce poste — voir §10). Application prevue par le workflow
`.github/workflows/base-de-donnees.yml` apres confirmation manuelle explicite
du mainteneur (« Run workflow » + `appliquer_migrations_production = true`).
`npm run migrations:verifier` passe (« la sonde attend bien 202611160005, qui
est la derniere migration livree »).

| Index | Cible | Predicate | Gain attendu | Poids estime | Risque |
| --- | --- | --- | --- | --- | --- |
| `payment_proofs_status_created_idx (status, created_at desc)` | onglet Preuves `payment_proofs` `eq status, order created_at desc limit 20/50` | tout | aujourd'hui l'index `payment_proofs_status_idx (status)` filtre mais le `ORDER BY` (puis `LIMIT`) reste en tri memoire a chaque ouverture de la file | ~24 o/ligne ; 10 000 preuves ≈ 300 Ko | ecriture legerement ralentie (+1 index) ; negligable, table peu ecrite |
| `tickets_alertes_actives_idx (priority, created_at desc) where archived_at is null` | cloche notifications `tickets` | partiel | sert exactement `in(priority in urgent,high) and archived_at is null order created_at desc limit 50` sans tri ; complete (ne remplace pas) les index de file existants | vivier actifs uniquement ; quelques centaines de lignes aujourd'hui | partiel : pages d'archives non couvertes (volontaire) |
| `sites_deploiements_erreur_idx (deployment_status, deployment_updated_at desc nulls last) where archived_at is null and deployment_status = 'error'` | cloche notifications `sites` | partiel | evite le parcours de `sites` entier a chaque minute pour la liste « deploiements en echec » ; ordre servi sans tri, terminaux nuls en dernier | qq dizaines de lignes | partiel tres petit |

Elimination documentee (proposition evaluee puis ecartee) :

- `api_request_log (created_at desc, id desc)` — le composite ajouterait le
  second niveau de tri de la pagination console (`order created_at desc, id
  desc`, `app/api/admin/securite/route.ts:80-86`). **Ecarte** : l'index
  mono-colonne existant sert deja l'ordre majeur, les egalites d'horodatage
  sont resolues par l'affichage (`id` embarque dans la ligne), et la table est
  la plus volumineuse de la plateforme (une ligne par requete API) : le
  surcout d'ecriture de ~15–25 % sur les inserts n'est pas justifie pour ce
  gain. A reconsiderer sur une replica si `EXPLAIN` montre un tri.
- `customer_activity` / `admin_audit_log` / `announcements` : rien a ajouter,
  les index existants couvrent les predicats.

**EXPLAIN a rejouer** (staging / replica, PAS sur la production depuis ce
poste — acces non autorise) :

```sql
-- Preuves : attendu "Index Scan using payment_proofs_status_created_idx"
EXPLAIN (ANALYZE, BUFFERS) select * from public.payment_proofs
 where status = 'en_attente' order by created_at desc limit 20;

-- Cloche : attendu "Index Scan using tickets_alertes_actives_idx"
EXPLAIN (ANALYZE, BUFFERS) select id, subject, created_at, priority from public.tickets
 where status in ('ouvert','en_cours') and priority in ('urgent','high')
   and archived_at is null order by created_at desc limit 50;

-- Deploiements en echec : attendu "Index Scan using sites_deploiements_erreur_idx"
EXPLAIN (ANALYZE, BUFFERS) select id, name, deployment_updated_at from public.sites
 where deployment_status = 'error' and archived_at is null
 order by deployment_updated_at desc nulls last limit 50;

-- Securite (reference, index existant) : voir plan avant tout nouvel ajout
EXPLAIN (ANALYZE, BUFFERS) select id, endpoint, status, created_at, site_id
 from public.api_request_log
 where created_at >= now() - interval '7 days'
 order by created_at desc, id desc limit 20;
```

`NON PROUVE` : aucun de ces plans n'a pu etre observe ici (aucune connexion
base depuis ce poste). Les colonnes, predicats et types ont ete verifies sur
les migrations livrees (202611160002, 202610180002, 202610300001,
202610180003/202610180005), pas sur la base reelle.

---

## 6. N+1 : constat du coup par code

Recherche systematique dans `app/api/admin/**`, `app/api/health/route.ts` et
`lib/**` : motifs `for (...)` contenant `await` + `.from(` dans le corps de la
boucle. Resultat :

- **Aucune boucle `select` par ligne** n'existe dans les routes de la console.
  Les occurrences trouvees sont des traitements en memoire (`journal`,
  `notifications`, `recherche`, `formules`, `abonnements`) ou des lookups
  groupes (`in(...)` + `Promise.all` — `journal` lignes 307/361/398, `preuves`
  lignes 45-61, `integrations` lignes 245-250) : deja en lot.
- `app/api/admin/agency/vitrine/medias/route.ts:43` : une lecture
  `storage.list()` par journee de media (jusqu'a 30). **Non N+1** : ce sont des
  objets Storage, pas des lignes SQL ; le parcours est volontairement
  paresseux (s'arrete a 100 medias). Non modifie.
- `lib/tenant-public-access.ts` : ecritures par site en boucle (sauvegarde /
  restauration de protection Vercel). Ecritures idempotentes, pas des lectures
  N+1 ; hors lot.
- `lib/jobs/queue.ts:298-345` : prise optimiste de batches (5) avec courses —
  par conception, pas un N+1.

**Correction appliquee** (independent calls, passes sequentielles →
paralleles, `Promise.allSettled` uniquement) :

1. `app/api/admin/sites/[siteId]/redeploy/route.ts` — `lireNomProjetVercel`
   et `lireDernierDeploiementProduction` (deux GET independants, meme projet
   Vercel) partaient l'un apres l'autre ; ils partent ensemble. Le contrat de
   reponse est inchange (404 introuvable / 409 rien a redeployer / 502 Vercel
   en echec).
2. `lib/comptes-fournisseurs.ts` (`jetonsSite`, mode `unique`) — les deux
   lectures `admin_provider_accounts` (compte unique GitHub et Vercel)
   partaient sequentiellement ; elles partent ensemble. L'ordre d'assemblage
   (GitHub puis Vercel) et les messages d'erreur sont inchanges.
3. `lib/comptes-fournisseurs.ts` (`configurationPublication`, mode `unique`)
   — meme paire, meme traitement (GitHub relayee en premier, comportement
   ancien preserve).
4. `app/api/admin/sites/suppression/route.ts` — les 7 comptages
   pre-suppression (tickets/leads/customer_activity/factures/agency_requests/
   agency_quotes/agency_invoices) partaient sequentiellement ; ils partent
   ensemble via `allSettled`. Tolerance conservee : chaque comptage garde son
   `try/catch` (table absente → `null`), donc le bloc ne peut pas echouer.
5. Avant / apres : a behavior identical, 2–6 aller-retours reseau en moins par
   appel (non chronometrable depuis ce poste ; l'economie theorique = la
   latence d'un aller-retour par appel fusionne).

`PROUVE (par lecture de code) / NON PROUVE (mesure de latence sur charge
reelle)`.

---

## 7. Debounce des champs de recherche

Inventaire complet des saisies qui interrogent le serveur dans `components/` :

| Champ | Fichier:ligne | Delai |
| --- | --- | --- |
| Recherche globale (⌘K) | `components/admin-recherche.tsx:325` | 250 ms (+ abort en vol) |
| Tableau des sites | `components/admin/tableau-sites.tsx:764` — `ChampRecherche` | 300 ms (defaut du composant, `components/ui/recherche.tsx`) |
| Onglet Demandes/tickets (filtre local/sync a l'affichage) | `components/admin/panneau-demandes.tsx:447`, `:512` | 300 ms |
| Journal d'audit | `components/admin-journal.tsx:573` (`DELAI_FILTRE_MS`) | 300 ms |
| Activite clients (recherche principale + boutiques) | `components/admin-activite-clients.tsx:386`, `:394` | 250 ms |
| Panneau developpement (sites a deployer/integrer) | `components/admin/panneau-developpement.tsx:356` | 300 ms |
| Registre des membres (recherche serveur) | `components/admin/registre-admins.tsx:103` | 250 ms |
| Admin/agence (ChampRecherche dans demandes, billing, espaces, billing-formules) | `components/admin/panneau-demandes.tsx`, `admin-billing.tsx`, `admin/liste-espaces.tsx`, `admin/panneau-facturation.tsx` | 300 ms |
| ChampRecherche par defaut | `components/ui/recherche.tsx:38` (`delaiMs = 300`) | 300 ms |

Les filtres multiselects/selects (`select`) ne sont pas debouncees : juste,
pas de frappe libre. Aucune saisie serveur sans debounce n'a ete trouvee.
`hooks/use-debounce.ts` est inutilise dans le depot (double de `ChampRecherche`)
— note, non supprime (hors perimetre, sans effet runtime).

`PROUVE (par lecture de code)`.

---

## 8. Pagination serveur / virtualisation

- Journal (`app/api/admin/journal/route.ts`) : `range()` borne, `taille <= 100`
  (schema `schemaFiltres`), tri `at desc, id desc` departageant les egalites —
  OK, non casse.
- Activite clients (`…/activite-clients/route.ts`) : `range` borne + `count
  exact` + retention 90 j en predicat — OK, non casse.
- Files Devis/Tickets (`app/api/admin/route.ts`) : `range` + `count exact` —
  OK, non casse.
- Sites / espaces / annonces / preuves / securite : pages serveur plafonnees
  (20–100) — OK.
- Virtualisation : non necessaire en l'etat (aucune liste client ne depasse
  100 lignes) ; a reevaluer si un ecran passe a 500+ lignes affichees.
  Aucune migration requise.

`PROUVE (par lecture de code)`.

---

## 9. Code-splitting : ce qui a change

`components/admin-dashboard.tsx` n'importe plus statiquement les panneaux
d'onglets ; ils sont charges a la premiere ouverture de leur onglet via
`next/dynamic` + `ssr: false` (meme patron que l'editeur CodeMirror, qui
restait statiquement telecharge en entier auparavant — il l'est toujours a
l'ouverture des onglets Developpement/Depots, jamais a l'ouverture de la
console). `AccueilConsole` (onglet par defaut) et `AdminRecherche` (⌘K)
restent statiques — le premier rendu doit les afficher sans aller-retour.
Repli partage `ChargementConsole variante="panneau"`.

Re-exports de types (`PanneauDemandes` → `SelectionDemandesRecherche`,
`tableau-sites` → `IdentifiantsRenouveles`/`ProjetCree`, `panneau-annonces` →
`BrouillonAnnonce`) convertis en `import type` (effaces a la compilation).

Verifie : `npx tsc --noEmit`, `npm run lint`, `node --experimental-strip-types
--test tests/*.test.mjs "services/*.test.mjs" "services/site-runner/*.test.mjs"`
(594 tests : 593 passent, 1 skip pre-existant, 0 echec) et
`npm run migrations:verifier`. Un test qui ghipait la source de
`lib/comptes-fournisseurs.ts` a ete mis a jour pour la nouvelle ecriture
(`tests/admin-development-provider-access.test.mjs`, assertion `allSettled`
ajoutee) — inchange dans son intention.

**Non verifie en navigateur** : les panneaux en chargement asynchrone ne
peuvent etre exerces ici — la console exige une session, et aucune session
n'est disponible sur ce poste (ni compte de test). Le build passe, les types
passent ; l'ouverture de chaque onglet en production doit etre verifiee par le
mainteneur (et les chunks listes en §1 confirment que le split a eu lieu).
`PROUVE (build + types) / NON PROUVE (execution navigateur)`.

---

## 10. Application des index et acces — ce qui est BLOQUE depuis ce poste

- **Aucune connexion a la base** (production ou replica) n'est disponible
  depuis ce poste : ni `EXPLAIN ANALYZE`, ni `pg_relation_size`, ni
  demonstration du plan reel. Le fichier 202611160005 est ecrit pour etre
  "jouable" (idempotent, `if not exists`, transaction-compatible —
  application via `supabase db push`). Si le volume d'une table se revele
  trop grand pour un `create index` ordinaire, suivre la procedure documentee
  en tete du fichier (`create index concurrently` hors transaction, puis
  reapplication en no-op).
- **`public.payment_proofs`** porte des donnees de paiement : les lectures
  ont ete analysees, mais **aucun flux d'ecriture n'a ete touche**
  (`lib/billing/*`, `app/api/v1/billing/**`, `app/api/admin/billing/**`,
  `components/admin-preuves-paiement.*` : intacts).
- **INP production, LCP/CLS reels sur reseau reel** : necessitent des
  utilisateurs reels ; non mesurables depuis ce poste.
- **Budgets production Turbopack** (Vercel) : a relever apres deploiement
  (« Route / (console) » dans les analytics de build) — attendu : forte
  baisse du « First Load JS » de `/`, mais NON PROUVE ici.
- **PR et fusion** : la branche `agents/performance-db` est poussee et une PR
  est ouverte ; la fusion reste au demandeur.

---

## 11. Restes BLOQUEs (recap de vol)

1. Migration 202611160005 creees mais **non appliquee** — workflow a lancer
   avec autorisation explicite. La sonde `/api/health` annoncera
   `migrations: a revoir` tant que la base est sous 202611160005 — c'est le
   comportement attendu de la sonde (PR #90), pas une regression.
2. `EXPLAIN (ANALYZE, BUFFERS)` reel — BLOQUE (pas d'acces base).
3. INP / LCP / CLS production — BLOQUE.
4. Budget < 200 Ko gzip par page — NON ATTEINT pour `/` (~314 Ko gzip JS
   initial, dont ~187 Ko de shell/framework/polyfills). Non mesure sur
   Turbopack.
5. verification navigateur des panneaux asynchroniques — BLOQUE (pas de
   session).
6. Table `billing_invoices` — index de tri `issued_at` evalue et ECARTE
   (zone flux de paiement ; a arbitrer par le mainteneur hors de ce lot).
7. `api_request_log (created_at desc, id desc)` — evalue et ECARTE (§5).
8. GIN `announcements.target_site_ids` — evalue et ECARTE (table petite).
9. Tests e2e avec compte reel : `PLAYWRIGHT_LOGIN_EMAIL` /
   `PLAYWRIGHT_LOGIN_PASSWORD` non fournis ; la spec se marque « compte
   absent » volontairement.
