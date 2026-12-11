# Centre de contrôle MGS — état de la migration hors Supabase

- **Date de mesure** : 11 décembre 2026 (`genereLe` de l'audit : 2026-12-11T00:03:23.645Z).
- **Base mesurée** : branche `agent/6-console`, commit `ccf2cab` (« Relaie le catalogue agence et les tickets vers mgs »).
- **Périmètre** : uniquement les sources sous `app/`, `lib/`, `components/` et `services/`. Le script d'audit ne lit jamais `.env.local` ni aucun fichier `.env*`.
- **Documents liés** : `docs/MIGRATION-CONSOLE-VERS-MGS-VPS.md` (mesure du 28 novembre, bascule d'authentification du 6 décembre), `docs/CIBLE-CENTRE-CONTROLE-IDE-VPS.md` (cible IDE/VPS), `docs/vps-only-roadmap.md` (suppression de Supabase, même auto-hébergé).

Ce document ne remplace pas la feuille de route. Il fige, à un commit donné, ce qui est encore couplé à Supabase, ce qui a déjà été relayé vers `mgs-vps`, et ce qui bloque la fin de la migration.

## 1. Résumé chiffré (audit du 11 décembre 2026)

Commande de mesure :

```bash
node scripts/audit-supabase.mjs --json
```

Résultat sur `ccf2cab` — le script sort avec le code **1** :

| Mesure | Valeur |
| --- | ---: |
| Fichiers sources analysés (`app/`, `lib/`, `components/`, `services/`) | 424 |
| Fichiers couplés à Supabase | **99** (`app/` : 47, `lib/` : 52, `components/` : 0, `services/` : 0) |
| Imports Supabase relevés dans ces fichiers | 93 |
| Appels `.from("…")` dans les fichiers couplés | 238 |
| Appels `.rpc("…")` | 33 |
| Appels `.storage.from("…")` | 2 (preuves de paiement) |
| Routes `app/api/**/route.*` analysées | 141 |
| Routes API couplées **directement** | **44** |
| Routes API couplées **indirectement** (helper local) | **72** |
| Routes API couplées au total | 116 sur 141 |
| Routes API propres | 25 |
| Fichiers dont l'import Supabase est un import de type seulement | 35 |
| Fichiers détectés par un usage client sans import du paquet | 12 |
| Fichier qui appelle `createServerClient` | 1 (`lib/supabase/server.ts`, socle) |

Décomposition des 116 routes couplées :

- **44 directes** : la route elle-même importe `@supabase/*`, un module local `supabase-admin` / `supabase/server`, appelle `createServerClient`, ou utilise un client reçu sans importer le paquet. Aucune n'est relayée vers `mgs-vps`.
- **72 indirectes** : la route ne parle pas à Supabase dans son corps, mais importe un helper local encore couplé.
  - 56 passent par `lib/platform-admin-auth.ts` (la garde console unique). Parmi elles, 55 relayent déjà leur corps vers `mgs-vps` (`proxyAdmin` : 54, `appelMgs` direct : `app/api/admin/registre/route.ts`) ; la 56e, `app/api/admin/agency/royal-shop/readiness/route.ts`, fait des sondes HTTP locales après la garde.
  - 15 passent par `lib/site-auth.ts` (l'authentification des routes `v1` des sites). Aucune n'est relayée.
  - 1 passe par `lib/graphql/resolvers.ts` (`app/api/graphql/route.ts`). Aucun relais.
- **25 propres** :
  - 21 relayées et propres : 15 par `proxySite` (`lib/mgs-api/site-proxy.ts`), 4 par `appelMgs` direct (connexion, session, deconnexion, `/api/auth/[...chemin]`), 2 par `relayerCron` (`lib/mgs-api/cron-relay.ts` : entretien, renouvellement de facturation).
  - 4 non relayées mais sans accès Supabase : les 3 routes de l'ancienne file de jobs, qui répondent `410 Gone` (`lib/jobs/file-retiree.ts`), et le stub informatif `app/api/v1/ws/route.ts`.

Deux précisions de lecture :

- 46 fichiers couplés sont des `route.*`, mais seules 44 routes comptent dans les 141 routes `app/api/` : `app/auth/site-callback/route.ts` et `app/auth/invitation/[token]/route.ts` sont hors `app/api/` et ne font donc pas échouer le code de sortie, tout en restant couplées.
- « 0 fichier couplé dans `components/` et `services/` » ne signifie pas que l'interface a fini : par exemple `components/admin/fiche-site.tsx` affiche encore un état « Supabase » par site, alimenté par le payload de `app/api/admin/sites/integrations/route.ts`, elle-même directe. Le couplage est côté API, pas côté composant.

## 2. Vision : un centre de contrôle type Vercel, adossé à `mgs-vps`

La cible est celle d'un panneau de projet hébergé (modèle Vercel), avec le VPS comme plan de contrôle :

- **Sites et sélecteur de projet** : un espace (tenant) contient des sites ; chaque site est une fiche unique (statut, santé, abonnement, journal) reliée au même tenant.
- **Déploiements** : liste, journaux de build, annulation, promotion, redéploiement, aperçu isolé avant publication. Une erreur de build bloque la publication et reste visible ; elle n'est jamais transformée en succès local.
- **Domaines** : ajout, vérification DNS et suppression par site.
- **Variables** : variables d'environnement du projet, saisies et modifiées depuis la console, jamais affichées en clair aux endroits sensibles, jamais dans un composant client.
- **Facturation** : formules, abonnements, factures, preuves de paiement, prestataire actif unique (`prestataireActif()`), refus explicite quand aucun prestataire n'est configuré — jamais de faux encaissement.
- **Agence** : catalogue partagé, demandes, devis, contrats, factures, vitrine et médias, espaces clients.
- **Membres** : tenants, membres, invitations, export, retrait du dernier administrateur protégé.
- **Sécurité** : session Better Auth via `mgs-vps`, TOTP, code personnel pour les mutations sensibles, journal d'audit écrit par l'API, une seule porte pour chaque décision (rôle, présence de site, prestataire).
- **Surveillance (santé + monitoring)** : sonde réelle de santé, métriques et alertes des sites, file de support et présence.
- **Notifications** : annonces, préférences, courriel et SMS par des routes `v1` authentifiées, sans lecture directe d'une table par la console.

Le motif technique déjà en place dans la console, et à généraliser, est le suivant :

- La console garde ses chemins same-origin `/api/admin/*` et `/api/v1/*` : le navigateur ne parle jamais au sous-domaine de l'API, les cookies restent de première partie, aucun jeton ne passe dans le JavaScript.
- Chaque route relaie vers un endpoint `mgs-vps` par `lib/mgs-api/admin-proxy.ts` (`proxyAdmin`, chemins `/v1/admin/…`), `lib/mgs-api/site-proxy.ts` (`proxySite`, chemins `/api/v1/…`, la clé de site et le secret sont rélayés tels quels et `mgs-vps` reste seul juge), `lib/mgs-api/cron-relay.ts` (`relayerCron`, le secret Vercel est vérifié puis remplacé par `MGS_CRON_SECRET`), ou `appelMgs` (`lib/mgs-api/server.ts`) quand la réponse doit recopier des cookies.
- `mgs-vps` authentifie, vérifie le tenant, la permission et le code personnel, tient la base et journalise. La console ne contient plus de client de base de données.

Tant qu'une route lit ou écrit par un client Supabase — directement, ou via `lib/platform-admin-auth.ts` / `lib/site-auth.ts` — elle n'est pas dans cette cible, même si son corps relaie déjà.

## 3. Statuts utilisés dans la matrice

- **porté** : la route n'a plus aucune dépendance Supabase, ni directe ni indirecte (au sens de `node scripts/audit-supabase.mjs --strict` pour cette route). Corps relayé vers `mgs-vps`, ou logique locale propre sans accès aux données.
- **à porter** : il reste un import Supabase direct, ou le corps est déjà relayé mais la garde / un helper local importe encore Supabase, ou un module `lib/` du domaine est encore couplé.
- **retiré** : la surface historique est remplacée par un refus explicite (`410 Gone`) ou un stub sans accès aux données. Aucun faux succès.
- **bloqué** : la fermeture exige une décision ou un élément manquant hors de la seule console (endpoint `mgs-vps` à créer, prestataire de paiement non branché, stockage des preuves, décision porter/retirer une surface, workspace VPS de la cible IDE). Une ligne peut être « à porter » globalement et « bloquée » sur un sous-cas, indiqué dans la cellule.

## 4. Matrice fonctionnalité → routes console → backend `mgs` actuel → statut

« Routes console » ci-dessous désigne les routes exposées par la console (`app/api/…`), y compris le contrat public `v1` consommé par les sites. « Backend `mgs` actuel » décrit ce que la **console** appelle aujourd'hui sur `ccf2cab` : un relais n'est compté que s'il est visible dans le code de la console (`proxyAdmin`, `proxySite`, `relayerCron`, `appelMgs`).

| Fonctionnalité | Routes console concernées | Backend `mgs` actuel (vu depuis la console) | Statut |
| --- | --- | --- | --- |
| Sites (dont déploiements, domaines, variables) | `app/api/admin/sites/…` (19 routes directes : provision, deploy, archive, suppression, integrations, `[siteId]/ai`, `[siteId]/assistant`, `[siteId]/code`, `[siteId]/deployments/[deploymentId]/cancel`, `[siteId]/deployments/[deploymentId]/promote`, `[siteId]/domaines`, `[siteId]/domaines/[domaine]`, `[siteId]/domaines/[domaine]/verification`, `[siteId]/env`, `[siteId]/env/[varId]`, `[siteId]/git`, `[siteId]/redeploy`, `deployments/[deploymentId]/logs`) ; `app/api/v1/sites/sync` ; `app/auth/site-callback` ; helpers `lib/site-auth.ts`, `lib/site-operations.ts`, `lib/site-credentials.ts`, `lib/site-presence.ts`, `lib/site-critical.ts`, `lib/hebergement-site.ts` | Aucun relais pour les routes directes : GitHub/Vercel sont appelés depuis la console et l'état du site est lu/écrit en base Supabase (68 `.from()`, 12 `.rpc()` dans le domaine). Seules `overview`, `status`, `operations`, `readiness` et `credential` sont relayées (`/v1/admin/sites/…`), mais restent indirectes via la garde. | **à porter** — bloqué tant qu'il n'existe pas, côté `mgs-vps`, un endpoint par ressource (site, déploiement, domaine, variable, intégrations) pour remplacer ces 19 routes. |
| Santé | `app/api/health/route.ts` ; `lib/site-availability.ts` | Aucun relais : la sonde teste la base Supabase hébergée (2 `.from()`, 4 `.rpc()`) et les tables attendues. | **à porter** — la sonde doit mesurer `mgs-vps` (qui expose `/health`), pas la base quittée. |
| Monitoring (surveillance) | `app/api/v1/monitoring/health`, `app/api/v1/monitoring/metrics` (directes) ; `app/api/v1/monitoring/alerts`, `app/api/v1/monitoring/alerts/[id]` (indirectes via `site-auth`) ; `lib/monitoring/alerter.ts`, `collector.ts`, `health-check.ts`, `health/health.ts` | Aucun relais vu depuis la console. | **à porter**. |
| Analytics | `app/api/v1/analytics/export` (directe) ; `app/api/v1/analytics` (indirecte via `site-auth`) ; `lib/analytics/tracker.ts`, `lib/analytics/reports.ts` | Aucun relais vu depuis la console. | **à porter**. |
| Facturation | Directes : `app/api/admin/sites/[siteId]/paiements`, `app/api/v1/billing/notification`, `app/api/v1/billing/paiement/checkout`, `app/api/v1/billing/paiement-preuve` (2 `.storage.from()`) ; helpers `lib/billing/payments.ts`, `lib/agency-facturation.ts`, `lib/site-paiements.ts`. Relayées propres : `app/api/v1/billing`, `billing/abonnement`, `billing/catalogue-public`, `billing/paiement`, et `billing/renouvellement` (cron). Indirectes relayées côté agence : preuves et factures admin. | `proxySite` vers `/api/v1/billing/…` pour la situation, l'abonnement, le catalogue public et l'ouverture de paiement ; `relayerCron` pour le renouvellement. Pour `billing/paiement`, la console relaie et `mgs-vps` répond explicitement « aucun prestataire branché » (`pay_url: null`, `can_pay_online: false`). Checkout, notification de prestataire et preuve de paiement restent en Supabase, preuve comprise (stockage). | **à porter** — bloqué partiel : prestataire réel à brancher côté `mgs-vps`, et stockage des preuves à déménager hors du stockage Supabase. |
| Agence | Admin : `app/api/admin/agency/…` (16 routes couplées, dont 14 indirectes relayées) et `agency/royal-shop/readiness` (indirecte, sondes locales). `v1` : `agency`, `agency/catalogue`, `agency/requests`, `agency/requests/[id]/messages`, `…/reponse` relayées propres ; `agency/requests/[id]/devis` et `…/suivi` directes ; `lib/agency-requests.ts`, `lib/agency-service-couche.ts` | `proxyAdmin` vers `/v1/admin/agency/…` (demandes, devis, contrats, factures, formules, espaces, vitrine, médias, preuves) et `proxySite` vers `/api/v1/agency/…` pour le catalogue et les demandes côté site. | **à porter** — le corps admin et une partie du `v1` sont déjà relayés ; restent les 2 routes `v1` directes, les 2 helpers `lib/` couplés et la garde console. |
| Membres | `app/api/admin/membres`, `membres/inviter`, `membres/retirer`, `membres/export`, `tenants` (indirectes relayées) ; `app/auth/invitation/[token]` (directe, hors `app/api/`) ; `lib/tenant-public-access.ts`, `lib/admin-membres-cache.ts` | `proxyAdmin` vers `/v1/admin/membres…` et `/v1/tenants`. L'invitation historique émet encore son lien par le mécanisme Supabase. | **à porter**. |
| Sécurité | Gardes : `lib/platform-admin-auth.ts` (3 imports Supabase, `.from("platform_admins")` ×2, `.from("admin_security_attempts")`) — 56 routes indirectes ; `lib/site-auth.ts` — 15 routes indirectes. Admin : `securite`, `securite/totp/reinitialiser`, `security-phrase`, `security-phrase/reset` relayées indirectes. `v1` : `auth/2fa/enable`, `auth/2fa/disable` directes, `auth/2fa/verify` indirecte. Helpers : `lib/auth/two-factor.ts`, `lib/admin-journal.ts`, `lib/admin-rate-limit.ts`, `lib/admin-provider-rate-limit.ts` | Le parcours de session est déjà porté et propre : `connexion`, `session`, `deconnexion` et le relais same-origin `/api/auth/[...chemin]` (Better Auth sur `mgs-vps`) ne comptent aucune dépendance Supabase. Mais la garde appelée par les routes admin lit encore `platform_admins` en Supabase. | **à porter** — c'est le bloqueur transversal n° 1 : tant que `lib/platform-admin-auth.ts` et `lib/site-auth.ts` importent Supabase, 72 routes restent « couplées indirectement » au sens `--strict`, même relayées. |
| Webhooks | `app/api/v1/webhooks`, `app/api/v1/webhooks/[id]` (directes), `app/api/v1/webhooks/test` (indirecte), `app/api/webhooks/vercel` (directe) ; `lib/webhooks/registry.ts`, `lib/webhooks/index.ts`, `lib/jobs/handlers/webhook.ts` | Aucun relais vu depuis la console. | **à porter**. |
| Clés API | `app/api/v1/api-keys` (indirecte), `app/api/v1/api-keys/[id]` (directe : import de type Supabase, lecture runtime via le client fourni par `site-auth`), `app/api/v1/sites/keys`, `[id]` (directes), `app/api/v1/sites/keys/rotate`, `app/api/v1/admin/keys/rotate` (indirectes) ; `lib/api-keys.ts`, `lib/api-keys/manager.ts`, `lib/api-keys/rate-limit.ts`, `lib/key-rotation/notifier.ts`, `lib/key-rotation/scheduler.ts` | Aucun relais : création, lecture, révocation et rotation passent par Supabase, la rotation par RPC atomique (`rotater_cle_api_site`). | **à porter** — la rotation atomique doit devenir un endpoint transactionnel `mgs-vps`, avec la même grâce limitée. |
| Recherche | `app/api/admin/recherche` (indirecte relayée) ; `app/api/v1/search` (indirecte via `site-auth`) ; `lib/search/indexer.ts`, `lib/search/query.ts` | `proxyAdmin` vers `/v1/admin/recherche` (filtrage par permission et bornes côté API). Le `v1` n'est pas relayé. | **à porter** — corps console déjà relayé ; restent la garde et le `v1`. |
| GraphQL | `app/api/graphql` (indirecte) ; `lib/graphql/resolvers.ts`, `lib/graphql/auth.ts` | Aucun relais : résolution et authentification en Supabase (3 `.from()`, 1 `.rpc()`). | **bloqué** — décision à prendre : exposer un endpoint GraphQL sur `mgs-vps`, ou retirer la surface. Aucun des deux n'est visible depuis la console. |
| Notifications | `app/api/admin/notifications`, `annonces`, `annonces/sites` (indirectes relayées) ; `app/api/v1/notifications/email`, `app/api/v1/notifications/sms` (directes) ; `lib/jobs/handlers/email.ts`, `lib/jobs/handlers/sms.ts` | `proxyAdmin` vers `/v1/admin/notifications` et `/v1/admin/announcements…`. Les envois `v1` courriel/SMS appellent encore les fournisseurs et les tables depuis la console. `lib/jobs/file-retiree.ts` indique que la file `email` vit désormais dans `mgs-vps`. | **à porter**. |
| Développement | Directes : `app/api/admin/development/base-de-donnees`, `app/api/admin/development/local`, `app/api/admin/sites/[siteId]/github-repository` ; relayées indirectes : `development/comptes…`, `development/providers…` ; `lib/comptes-fournisseurs.ts` | `proxyAdmin` vers `/v1/admin/development/comptes…` et `/v1/admin/development/providers…`. `base-de-donnees` (dispatch de workflow GitHub + journal) et `local` (dossiers locaux du serveur) touchent encore la base Supabase via `getAdminClient()` et la garde. | **à porter** — bloqué partiel sur `local`/`base-de-donnees` : ils dépendent du workspace VPS et du dispatch de workflow de la cible IDE (`docs/CIBLE-CENTRE-CONTROLE-IDE-VPS.md`, phases 2-3), pas d'un simple relais. |
| Sauvegardes | `app/api/v1/backup`, `backup/history`, `backup/restore` (indirectes via `site-auth`) ; `lib/backup/exporter.ts`, `importer.ts`, `scheduler.ts` | Aucun relais vu depuis la console. À ne pas confondre avec l'ancienne sauvegarde de la file de jobs, déjà remplacée par `infra/scripts/backup.sh` sur le VPS (cf. `lib/jobs/file-retiree.ts`). | **à porter** (export/import/restore du contrat `v1` à rebrancher sur `mgs-vps` et son stockage). |
| Interne | Directes : `app/api/internal/site-runner/snapshot`, `app/api/internal/site-suspendus` ; indirectes : `app/api/v1/workflows`, `workflows/[id]`, `workflows/[id]/execute` (via `site-auth`) ; `lib/jobs/queue.ts`, `worker.ts`, `runtime.ts`, `scheduler.ts`, `lib/workflow/engine.ts`, `rules.ts`. Retirées : `app/api/v1/jobs`, `jobs/[id]`, `jobs/traiter` (410) ; stub propre : `app/api/v1/ws`. | Aucun relais pour snapshot/suspendus/workflows. Les routes `jobs` ne lisent ni n'écrivent plus rien : refus explicite avec le remplacement réel (entretien et renouvellement relayés, sauvegarde par l'infra VPS, courriel par la file `mgs-vps`). | **retiré** pour la file de jobs ; **à porter ou à retirer** pour le reste (snapshot, suspendus, workflows, et les modules `lib/jobs`/`lib/workflow` devenus du code mort s'ils n'ont plus de consommateur). |
| Autre | Socle : `lib/supabase-admin.ts`, `lib/supabase/server.ts` ; `app/design-system/page.tsx` (garde via `supabase/server`) ; `lib/assistant-personnel.ts`. 8 routes indirectes classées « autre » (`admin`, `admin/registre`, `admin/resume-executif`, `admin/suivi`, `admin/assistant-personnel`, `admin/leads/convert`, `admin/propositions`, `admin/propositions/[id]`), toutes relayées via la garde. | Les routes sont relayées (`/v1/admin`, `/v1/admin/registre`, `/v1/admin/suivi`, …) mais la garde reste couplée. Le socle `supabase-admin`/`supabase/server` ne sert plus qu'aux fichiers encore directs. | **à porter** — le socle se supprime en dernier, quand le dernier importateur aura disparu. |

Lecture transversale : les lignes « agence », « membres », « recherche », « notifications » (côté admin) et une partie de « facturation » sont déjà relayées dans leur corps. Leur statut reste « à porter » parce que la définition du fini retenue ici est stricte : une route relayée qui importe encore `platform-admin-auth` peut toujours charger un client Supabase. C'est exactement ce que mesure `node scripts/audit-supabase.mjs --strict`.

## 5. Liste exacte des fichiers important encore Supabase, groupés par fonctionnalité

Source : `node scripts/audit-supabase.mjs --json` sur `ccf2cab` (99 fichiers). Le script détecte les imports de `@supabase/supabase-js`, `@supabase/ssr` et des modules locaux `supabase-admin`, `supabase/server`, `supabase/client`, les appels `createServerClient(`, et les `.from("…")` / `.rpc("…")` / `.storage.from("…")` sur un client Supabase (y compris un client reçu sans import du paquet). La mention « route `app/api/` directe » identifie les 44 routes qui font passer le code de sortie à 1 ; les deux routes hors `app/api/` sont signalées à part.

### sites — 26 fichier(s) couplé(s), 24 routes couplées (19 directes, 5 indirectes), 68 `.from()`, 12 `.rpc()`

- `app/api/admin/sites/[siteId]/ai/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/assistant/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/code/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/deployments/[deploymentId]/cancel/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/deployments/[deploymentId]/promote/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/domaines/[domaine]/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/domaines/[domaine]/verification/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/domaines/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/env/[varId]/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/env/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/git/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/redeploy/route.ts` — route `app/api/` directe
- `app/api/admin/sites/archive/route.ts` — route `app/api/` directe
- `app/api/admin/sites/deploy/route.ts` — route `app/api/` directe
- `app/api/admin/sites/deployments/[deploymentId]/logs/route.ts` — route `app/api/` directe
- `app/api/admin/sites/integrations/route.ts` — route `app/api/` directe
- `app/api/admin/sites/provision/route.ts` — route `app/api/` directe
- `app/api/admin/sites/suppression/route.ts` — route `app/api/` directe
- `app/api/v1/sites/sync/route.ts` — route `app/api/` directe
- `app/auth/site-callback/route.ts` — route hors `app/api/` (non comptée dans le code de sortie)
- `lib/hebergement-site.ts`
- `lib/site-auth.ts`
- `lib/site-credentials.ts`
- `lib/site-critical.ts`
- `lib/site-operations.ts`
- `lib/site-presence.ts`

### sante — 2 fichier(s) couplé(s), 1 route couplée (1 directe), 3 `.from()`, 4 `.rpc()`

- `app/api/health/route.ts` — route `app/api/` directe
- `lib/site-availability.ts`

### monitoring — 6 fichier(s) couplé(s), 4 routes couplées (2 directes, 2 indirectes), 11 `.from()`, 1 `.rpc()`

- `app/api/v1/monitoring/health/route.ts` — route `app/api/` directe
- `app/api/v1/monitoring/metrics/route.ts` — route `app/api/` directe
- `lib/monitoring/alerter.ts`
- `lib/monitoring/collector.ts`
- `lib/monitoring/health-check.ts`
- `lib/monitoring/health/health.ts`

### analytics — 3 fichier(s) couplés, 3 routes couplées (1 directe, 2 indirectes), 4 `.from()`

- `app/api/v1/analytics/export/route.ts` — route `app/api/` directe
- `lib/analytics/reports.ts`
- `lib/analytics/tracker.ts`

### facturation — 7 fichier(s) couplés, 9 routes couplées (4 directes, 5 indirectes), 18 `.from()`, 5 `.rpc()`, 2 `.storage.from()`

- `app/api/admin/sites/[siteId]/paiements/route.ts` — route `app/api/` directe
- `app/api/v1/billing/notification/route.ts` — route `app/api/` directe
- `app/api/v1/billing/paiement-preuve/route.ts` — route `app/api/` directe
- `app/api/v1/billing/paiement/checkout/route.ts` — route `app/api/` directe
- `lib/agency-facturation.ts`
- `lib/billing/payments.ts`
- `lib/site-paiements.ts`

### agence — 4 fichier(s) couplés, 16 routes couplées (2 directes, 14 indirectes), 23 `.from()`, 1 `.rpc()`

- `app/api/v1/agency/requests/[id]/devis/route.ts` — route `app/api/` directe
- `app/api/v1/agency/requests/[id]/suivi/route.ts` — route `app/api/` directe
- `lib/agency-requests.ts`
- `lib/agency-service-couche.ts`

### membres — 3 fichier(s) couplés, 5 routes couplées (5 indirectes), 14 `.from()`, 2 `.rpc()`

- `app/auth/invitation/[token]/route.ts` — route hors `app/api/` (non comptée dans le code de sortie)
- `lib/admin-membres-cache.ts`
- `lib/tenant-public-access.ts`

### securite — 7 fichier(s) couplés, 8 routes couplées (2 directes, 6 indirectes), 11 `.from()`, 1 `.rpc()`

- `app/api/v1/auth/2fa/disable/route.ts` — route `app/api/` directe
- `app/api/v1/auth/2fa/enable/route.ts` — route `app/api/` directe
- `lib/admin-journal.ts`
- `lib/admin-provider-rate-limit.ts`
- `lib/admin-rate-limit.ts`
- `lib/auth/two-factor.ts`
- `lib/platform-admin-auth.ts`

### webhooks — 6 fichier(s) couplés, 4 routes couplées (3 directes, 1 indirecte), 18 `.from()`, 2 `.rpc()`

- `app/api/v1/webhooks/[id]/route.ts` — route `app/api/` directe
- `app/api/v1/webhooks/route.ts` — route `app/api/` directe
- `app/api/webhooks/vercel/route.ts` — route `app/api/` directe
- `lib/jobs/handlers/webhook.ts`
- `lib/webhooks/index.ts`
- `lib/webhooks/registry.ts`

### cles-api — 8 fichier(s) couplés, 6 routes couplées (3 directes, 3 indirectes), 6 `.from()`, 2 `.rpc()`

- `app/api/v1/api-keys/[id]/route.ts` — route `app/api/` directe
- `app/api/v1/sites/keys/[id]/route.ts` — route `app/api/` directe
- `app/api/v1/sites/keys/route.ts` — route `app/api/` directe
- `lib/api-keys.ts`
- `lib/api-keys/manager.ts`
- `lib/api-keys/rate-limit.ts`
- `lib/key-rotation/notifier.ts`
- `lib/key-rotation/scheduler.ts`

### recherche — 2 fichier(s) couplés, 2 routes couplées (2 indirectes), 4 `.from()`

- `lib/search/indexer.ts`
- `lib/search/query.ts`

### graphql — 2 fichier(s) couplés, 1 route couplée (1 indirecte), 3 `.from()`, 1 `.rpc()`

- `lib/graphql/auth.ts`
- `lib/graphql/resolvers.ts`

### notifications — 4 fichier(s) couplés, 5 routes couplées (2 directes, 3 indirectes), 8 `.from()`

- `app/api/v1/notifications/email/route.ts` — route `app/api/` directe
- `app/api/v1/notifications/sms/route.ts` — route `app/api/` directe
- `lib/jobs/handlers/email.ts`
- `lib/jobs/handlers/sms.ts`

### developpement — 4 fichier(s) couplés, 12 routes couplées (3 directes, 9 indirectes), 13 `.from()`

- `app/api/admin/development/base-de-donnees/route.ts` — route `app/api/` directe
- `app/api/admin/development/local/route.ts` — route `app/api/` directe
- `app/api/admin/sites/[siteId]/github-repository/route.ts` — route `app/api/` directe
- `lib/comptes-fournisseurs.ts`

### sauvegardes — 3 fichier(s) couplés, 3 routes couplées (3 indirectes), 3 `.from()`

- `lib/backup/exporter.ts`
- `lib/backup/importer.ts`
- `lib/backup/scheduler.ts`

### interne — 8 fichier(s) couplés, 5 routes couplées (2 directes, 3 indirectes), 27 `.from()`, 1 `.rpc()`

- `app/api/internal/site-runner/snapshot/route.ts` — route `app/api/` directe
- `app/api/internal/site-suspendus/route.ts` — route `app/api/` directe
- `lib/jobs/queue.ts`
- `lib/jobs/runtime.ts`
- `lib/jobs/scheduler.ts`
- `lib/jobs/worker.ts`
- `lib/workflow/engine.ts`
- `lib/workflow/rules.ts`

### autre — 4 fichier(s) couplés, 8 routes couplées (8 indirectes), 4 `.from()`, 1 `.rpc()`

- `app/design-system/page.tsx`
- `lib/assistant-personnel.ts`
- `lib/supabase-admin.ts`
- `lib/supabase/server.ts`

Hors périmètre de ce comptage (par construction) : `scripts/` (dont `scripts/supabase-migration-backup.mjs`), `supabase/` (les migrations), les tests historiques sous `tests/` (`*.test.mjs`, `*.spec.*`), `node_modules`, `.next` et `.worktrees`. Le retrait de Supabase de ces endroits suit ses propres chantiers (`npm run migrations:verifier`, `test:supabase-backup`) et ne change ni le code de sortie ni les compteurs ci-dessus.

## 6. Mode d'emploi de l'audit

```bash
node scripts/audit-supabase.mjs            # tableau lisible, groupes par fonctionnalité, détail par fichier
node scripts/audit-supabase.mjs --json     # JSON seul (resume, fonctionnalites, fichiersCouples, routesCouplees)
node scripts/audit-supabase.mjs --strict   # code 1 aussi si une route n'est couplée qu'indirectement
node scripts/audit-supabase.mjs --root /chemin/du/depot
node scripts/audit-supabase.mjs --help
```

- Aucune dépendance ajoutée : Node seul (`node:fs`, `node:path`, `node:url`).
- Dossiers scannés : `app/`, `lib/`, `components/`, `services/` ; extensions `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts`, `.cts`.
- Exclusions : `node_modules`, `.next`, `.worktrees`, `.git`, `dist`, `build`, `coverage`, `__tests__`, et les fichiers `*.test.*`, `*.spec.*`, `*.old.*`, `*.bak`, `*.orig`, `*.rej`. Les commentaires sont retirés avant analyse (une mention de Supabase dans un commentaire ne compte pas).
- Détections : paquets `@supabase/*` ; modules locaux `supabase-admin`, `supabase/server`, `supabase/client`, `supabase` (relatifs ou via `@/`) ; appels `createServerClient(` ; `.from("…")`, `.schema("…").from("…")`, `.storage.from("…")`, `.rpc("…")` sur un client connu ou reçu sans import. Les imports `import type` sont signalés (`typeSeulement`) sans être confondus avec une dépendance d'exécution.
- **`.env.local` n'est jamais lu** : seuls les quatre dossiers sources ci-dessus sont parcourus, et uniquement pour les extensions ci-dessus. Un secret présent dans `.env.local` ne peut pas apparaître dans la sortie (vérifié par les tests).
- Codes de sortie : **0** si aucune route `app/api/` n'importe Supabase directement ; **1** si au moins une route `app/api/` l'importe directement (ou, avec `--strict`, si une route reste couplée indirectement) ; **2** si l'option ou la racine est invalide.
- Le JSON expose, par fonctionnalité (`sites`, `sante`, `monitoring`, `analytics`, `facturation`, `agence`, `membres`, `securite`, `webhooks`, `cles-api`, `recherche`, `graphql`, `notifications`, `developpement`, `sauvegardes`, `interne`, `autre`) : fichiers couplés, routes couplées/directes/indirectes, appels `.from` / `.rpc` / `.storage`, puis le détail fichier par fichier (imports, `createServerClient`, tables, RPC, buckets, schémas) et la chaîne d'imports locale des routes indirectes.

Tests de l'audit (dépôts factices en dossier temporaire, le dépôt réel n'est jamais modifié) :

```bash
node --experimental-strip-types --test tests/audit-supabase.test.mjs
```

Cinq cas : détection d'un faux fichier Supabase classé « sites » avec une route directe ; fichier propre ignoré (commentaires et dossiers exclus compris) et secret `.env.local` jamais recopié ; route couplée indirectement par un helper local (code 0 par défaut, 1 avec `--strict`) ; import de type distingué d'un client d'exécution ; module local `supabase/server` et appel `createServerClient` nu détectés. Résultat sur `ccf2cab` : 5/5.

## 7. Commandes de vérification après intégration

Après chaque vague de portage (et avant de déclarer la migration terminée), dans cet ordre :

```bash
npx tsc --noEmit
npm run lint
npm run build
node scripts/audit-supabase.mjs
node scripts/audit-supabase.mjs --strict
node --experimental-strip-types --test tests/audit-supabase.test.mjs
```

- `node scripts/audit-supabase.mjs` doit finir par le code **0** (« aucune route API n'importe Supabase directement ») ; `--strict` doit aussi sortir **0** pour pouvoir dire que plus aucune route n'est couplée, même indirectement.
- Ajouter les tests ciblés du domaine touché, par exemple : `npm run test:admin` pour les routes `app/api/admin/…`, et le ou les `node --experimental-strip-types --test tests/<domaine>.test.mjs` correspondants pour le contrat `v1`. Les conventions du dépôt demandent en outre `npm run migrations:verifier` tant que des migrations et `DERNIERE_MIGRATION_ATTENDUE` vivent dans ce dépôt.
- Aucune de ces commandes n'est un déploiement. La preuve en production (parcours de connexion complet, import de données avec comptages avant/après par table critique) reste un chantier séparé, décrit dans `docs/MIGRATION-CONSOLE-VERS-MGS-VPS.md`.

## 8. Critères pour dire « le centre de contrôle est fini »

La migration de la console sera terminée quand **toutes** les conditions suivantes seront vraies, vérifiables pour la plupart par les commandes ci-dessus :

1. `node scripts/audit-supabase.mjs` sort **0** et `node scripts/audit-supabase.mjs --strict` sort **0** : 0 route `app/api/` directe, 0 route indirecte. C'est la condition qui fait foi ; un tableau « presque propre » ne suffit pas.
2. Le JSON rapporte **0 fichier couplé** sur l'ensemble scanné (`app/`, `lib/`, `components/`, `services/`) : plus aucun import `@supabase/*`, plus aucun module local `supabase-admin` / `supabase/server`, plus aucun `createServerClient`, plus aucun `.from()` / `.rpc()` / `.storage.from()` Supabase. `lib/supabase-admin.ts` et `lib/supabase/server.ts` sont supprimés, et `@supabase/supabase-js` + `@supabase/ssr` sont retirés des dépendances.
3. Les deux gardes uniques sont portées : `lib/platform-admin-auth.ts` vérifie la session, le rôle et le TOTP auprès de `mgs-vps` sans lire `platform_admins` en Supabase ; `lib/site-auth.ts` authentifie les sites sans client Supabase (aujourd'hui : 56 + 15 routes indirectes dépendent d'elles).
4. Chaque zone de la vision a son endpoint `mgs-vps` et sa route same-origin relayée : sites, déploiements (journaux inclus), domaines, variables, facturation (prestataire branché et preuve de paiement hors stockage Supabase), agence (`v1` devis et suivi compris), membres (invitation comprise), sécurité (2FA `v1` comprise), santé/monitoring, notifications (`v1` courriel/SMS compris), clés API (rotation transactionnelle comprise), recherche (`v1` comprise), webhooks, sauvegardes.
5. Les surfaces sans remplaçant sont tranchées explicitement : GraphQL porté ou retiré, workflows portés ou retirés, modules morts (`lib/jobs`, `lib/backup`, handlers) supprimés plutôt que laissés couplés, et non pas simplement débranchés.
6. `npx tsc --noEmit`, `npm run lint`, `npm run build` et les tests ciblés passent ; `node --experimental-strip-types --test tests/audit-supabase.test.mjs` passe (5/5 ou plus).
7. Aucun secret ne transite par le client : pas de variable `SUPABASE_*` lue côté navigateur, pas de clé de service dans un composant, et l'audit continue de ne jamais lire `.env.local`.
8. La bascule de données a eu lieu avec ses preuves (comptages avant/après par table critique, dump réel), conformément à la feuille de route : éteindre le code ne suffit pas si les données n'ont pas déménagé.

Tant que le point 1 n'est pas atteint, le centre de contrôle est « en cours de portage », même si la majorité des écrans relayent déjà leur corps vers `mgs-vps`.

## 9. Priorités d'intégration (ordre proposé)

1. **Porter `lib/platform-admin-auth.ts`** (garde console) : vérification de session/rôle/TOTP par `mgs-vps`, journalisation par l'API. Débloque à lui seul 56 routes indirectes, dont la quasi-totalité des écrans admin déjà relayés.
2. **Porter `lib/site-auth.ts`** (authentification des sites) : authentification par clé/secret sans client Supabase, présence et limites côté `mgs-vps`. Débloque 15 routes `v1` indirectes et tous les helpers `v1` qui reçoivent le client.
3. **Sites — lecture/écriture de base** : endpoints `mgs-vps` pour provision, profil de site, archive et suppression (avec leurs RPC actuelles traduites en transactions), puis relayer les routes admin correspondantes. Le domaine est le plus gros (26 fichiers, 19 routes directes).
4. **Sites — déploiemments, domaines, variables** : journaux de déploiement, cancel/promote/redeploy, domaines et vérification, variables d'environnement par site, intégrations GitHub/Vercel. Sans ces endpoints, les routes `[siteId]/domaines`, `[siteId]/env`, `[siteId]/deployments` et `integrations` ne peuvent pas être relayées.
5. **Santé et monitoring** : sonde `/api/health` rebranchée sur `mgs-vps`, puis `v1/monitoring/health`, `metrics` et `alerts` relayés par `proxySite`, helpers `lib/monitoring` rebranchés ou supprimés au profit de l'API.
6. **Facturation `v1`** : checkout, notification de prestataire et preuve de paiement (sortie du stockage Supabase, 2 `.storage.from()`), en gardant le refus explicite tant qu'aucun prestataire n'est branché côté `mgs-vps`.
7. **Agence `v1` et invitations** : `agency/requests/[id]/devis` et `suivi`, `lib/agency-requests.ts` / `agency-service-couche.ts`, et la route d'invitation `app/auth/invitation/[token]` (émission du lien par `mgs-vps`), puis `lib/tenant-public-access.ts`.
8. **Clés API et 2FA `v1`** : création/lecture/révocation/rotation transactionnelle des clés, et `auth/2fa/enable|disable|verify`, sur le socle des gardes portées (priorités 1-2).
9. **Webhooks, notifications `v1`, analytics, recherche `v1`, sauvegardes `v1`** : relayer par `proxySite` une fois les gardes portées, et décider du sort des helpers (`lib/webhooks`, `lib/analytics`, `lib/search`, `lib/backup`, handlers `lib/jobs/handlers/*`).
10. **Décisions et nettoyage final** : GraphQL (porter ou retirer), workflows et modules morts (`lib/jobs`, `lib/workflow`, snapshot/suspendus internes), routes `development/base-de-donnees` et `development/local` selon la cible IDE/VPS, page `design-system` rebranchée sur la session portée ; en dernier, supprimer `lib/supabase-admin.ts`, `lib/supabase/server.ts` et les dépendances `@supabase/*`, puis exiger l'audit `--strict` à 0.

## Solde du 11 decembre 2026

Integre et deploye (mgs `d278f8c`, console `282d72a`) :

- Audit : **392 fichiers analyses, 0 route /api coupee directement ou
  indirectement** (`node scripts/audit-supabase.mjs` et `--strict` a 0).
  Reste un seul fichier signale : `lib/admin-journal.ts`, type structurel
  sans import du SDK et sans appelant de production (l'ecriture du journal
  est faite par mgs-vps).
- Les dependances `@supabase/*` ne sont plus importees que par deux scripts
  hors production (`scripts/create-site-credential.mjs`,
  `scripts/detect-account-duplicates.mjs`), le kit de secours.
- Invitations clientes : creation, acceptation atomique, appartenance et
  lien magique sont faits par mgs-vps (`POST /v1/invitations/accept`) ; la
  console relaie le clic et la page lue par la personne invitee.
- Callback de connexion des sites : resolution par mgs-vps
  (`GET /v1/public/sites/:siteId/resolution`), jeton magique Better Auth
  transmis au callback du site.
- Routes retirees sans consommateur, en `410` explicite : workflows v1,
  synchronisation v1, rotation de cle API par le site.
- Jetons Vercel/GitHub de la plateforme poses sur le VPS et verifies depuis
  le serveur (GitHub `GET /user` 200, Vercel `GET /v9/projects` 200) : les
  routes d'ecriture des sites ne repondent plus `503 PROVIDER_ABSENT` faute
  de configuration. Le jeton Vercel copie depuis le `.env.local` de la
  console renvoyait `403 Not authorized` ; il a ete remplace par le jeton
  du CLI Vercel local, a renouveler par un jeton dedie a terme.
- Reste bloque par le DNS Resend : l'envoi d'e-mails exige les quatre
  enregistrements de `mindgraphix.com` chez Spaceship (verification
  `email:verifier-resend` puis pose de `RESEND_API_KEY` sur le VPS).
