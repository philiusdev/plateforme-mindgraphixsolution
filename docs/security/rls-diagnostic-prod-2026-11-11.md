# Diagnostic RLS (base liée Supabase) — 2026-11-11

Source : requêtes en lecture seule via `supabase db query --linked` sur le projet lié `cfzkeffycmwcigznmjgj` ("MindGraphix - Backend commun", `ACTIVE_HEALTHY`). **Aucune modification appliquée.**

> Contexte migrations : au moment du diagnostic, 3 migrations distantes (`202611090001`, `202611090002`, `202611090003`) n’étaient pas présentes en local ; elles ont depuis été **synchronisées dans `supabase/migrations/`** (contenu issu de `supabase_migrations.schema_migrations`) et `DERNIERE_MIGRATION_ATTENDUE` mise à jour dans `app/api/health/route.ts`. Toute nouvelle migration doit s’appuyer sur cet état.

## Synthèse

| Contrôle                                                  | Résultat                                                                                                                     | Interprétation                                                                                                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tables sans RLS (`public`, `royal_shop`, `faso_mode`)     | **0**                                                                                                                        | RLS activée partout dans ces schémas (bon signal).                                                                                                                                          |
| Policies `USING (true)` / `WITH CHECK (true)` permissives | **6** (SELECT)                                                                                                               | Principalement lectures publiques intentionnelles de storefront/catalogue/réglages (à confirmer métier).                                                                                    |
| Tables RLS activée **sans policy**                        | **Nombreuses** (dont `public.admin_*`, `public.agency_*`, `faso_mode.admin_gate_attempts`, etc., liste partielle ci-dessous) | Avec RLS activée et sans policy, l’accès est refusé aux rôles non-bypass/non-owner (deny-by-default) — souvent souhaité pour accès service_role uniquement, mais à valider table par table. |
| Grants `anon/authenticated` (`public`)                    | **Limité** : SELECT sur `mgs_account_stores`, `mgs_profiles`, `platform_admins`, `tenant_memberships`, `tenants`             | Le grant n’accorde pas l’accès si les policies RLS le refusent ; vérifier que les policies effectives correspondent à l’intention.                                                          |
| Grants `anon/authenticated` (`royal_shop`, `faso_mode`)   | **Présents** (extraits observés, notamment `faso_mode`)                                                                      | À analyser avec les policies RLS par table (l’accès effectif dépend des policies).                                                                                                          |
| Fonctions `SECURITY DEFINER`                              | **Nombreuses** (`public`, `faso_mode`)                                                                                       | Revue nécessaire : `search_path` explicite/sûr, propriétaire, privilèges d’exécution minimaux, surface d’appel.                                                                             |
| `supabase db advisors --linked`                           | **Aucun résultat rapporté** (sortie vide hors messages CLI) dans l’exécution effectuée                                       | Ne remplace pas une revue manuelle.                                                                                                                                                         |

## Détails observés

### Policies permissives `USING (true)` (SELECT)

- `faso_mode.products` — `products_select_active` (roles `public`, qual `((is_active = true) OR faso_mode.is_fasomode())`) : conditionnel (pas un vrai `true` global), cohérent avec lecture publique des produits actifs.
- `faso_mode.site_settings` — `site_settings_select` (roles `public`, qual `true`) : lecture publique des réglages vitrine (probablement intentionnel).
- `royal_shop.categories` — `public reads categories` (`anon,authenticated`, `true`).
- `royal_shop.cities` — `public reads cities` (`anon,authenticated`, `true`).
- `royal_shop.neighborhoods` — `public reads neighborhoods` (`anon,authenticated`, `true`).
- `royal_shop.settings` — `public reads shop settings` (`anon,authenticated`, `true`).

**Recommandation :** conserver si ces données sont volontairement publiques en lecture ; sinon restreindre. Éviter toute modification sans validation fonctionnelle des storefronts.

### Tables RLS activée sans policy (inventaire complet observé)

`faso_mode.admin_gate_attempts`, `faso_mode.whatsapp_otp_challenges`, `public.admin_audit_log`, `public.admin_auth_rate_limit_events`, `public.admin_authenticators`, `public.admin_dossier_suivi`, `public.admin_login_attempts`, `public.admin_notification_preferences`, `public.admin_notification_state`, `public.admin_provider_accounts`, `public.admin_provider_mode`, `public.admin_provider_rate_limit_events`, `public.admin_security_attempts`, `public.admin_security_events`, `public.admin_security_phrases`, `public.agency_contracts`, `public.agency_invoices`, `public.agency_offers`, `public.agency_quote_items`, `public.agency_quotes`, `public.agency_request_events`, `public.agency_request_messages`, `public.agency_requests`, `public.agency_services`, `public.agency_settings`, `public.agency_site_content`, `public.announcements`, `public.api_request_log`, `public.auth_email_branding`, `public.backups`, `public.billing_invoice_lines`, `public.billing_invoices`, `public.billing_plans`, `public.billing_settings`, `public.billing_subscriptions`, `public.customer_activity`, `public.evenements_analytics`, `public.factures`, `public.jobs`, `public.leads`, `public.membres_cache`, `public.monitoring_alertes`, `public.monitoring_metrics`, `public.notifications_envoyees`, `public.site_credentials`, `public.site_runner_snapshot_tickets`, `public.sites`, `public.tickets`, `public.users_2fa`, `public.vercel_deployment_events`, `public.webhooks_config`, `royal_shop.auth_rate_limit_events`.

**Interprétation :** RLS activée sans policy = accès refusé aux rôles non-bypass/non-owner (deny-by-default), ce qui est généralement approprié pour des tables gérées via `service_role`/backend. **Recommandation :** valider table par table que aucun client `anon`/`authenticated` ne doit y accéder directement ; si un accès est requis, ajouter des policies explicites minimales et ciblées. Ne pas ajouter de policies permissives par défaut sur des données sensibles.

### Grants `public` (anon/authenticated) observés

- `authenticated` SELECT : `mgs_account_stores`, `mgs_profiles`, `platform_admins`, `tenant_memberships`, `tenants`
- `anon` SELECT : `tenants`

**Recommandation :** vérifier les policies RLS de ces tables pour s’assurer que les lignes exposées sont strictement celles autorisées (scoping tenant/user). Révoquer les grants inutiles uniquement après validation.

### Fonctions `SECURITY DEFINER` (extrait observé)

Nombreuses fonctions en `faso_mode` et `public` (ex. `handle_new_user`, `agency_*`, `admin_*`, `activer_abonnement_apres_reglement`, etc.).  
**Recommandation :** revue ciblée de chaque fonction (`search_path = public, pg_temp` ou schémas explicites sûrs selon cas, `owner`/privilèges, validation des arguments, usage de `auth.uid()`/rôles approprié).

## Décision / périmètre appliqué en production

- **2026-11-12** — Confirmation reçue : `APPLIQUER EN PROD: aucun changement RLS/policies/grants (état actuel accepté selon diagnostic 2026-11-11).`
- **Action base de données** : aucune (aucune migration RLS créée/appliquée, aucun `db push`, aucune modification de policy/grant/RLS).

## Actions proposées (prudentes)

1. **Ne pas appliquer de changements RLS en production sans validation** sur un environnement de test/staging (ou fenêtre contrôlée + rollback plan).
2. **Migrations distantes synchronisées en local** : `202611090001`, `202611090002`, `202611090003` présentes dans `supabase/migrations/`, `DERNIERE_MIGRATION_ATTENDUE` à jour.
3. **Conserver** les policies de lecture publique clairement intentionnelles (storefront/catalogue/réglages) sauf décision contraire et périmètre explicite.
4. **Revue ciblée prioritaire** : grants `anon/authenticated` sur `public` (`mgs_account_stores`, `mgs_profiles`, `platform_admins`, `tenant_memberships`, `tenants`) et grants larges `faso_mode`/`royal_shop` — confirmer que les policies RLS effectives bornent strictement l’accès (tenant/user/rôle).
5. **Fonctions `SECURITY DEFINER`** (`public`, `faso_mode`) : vérifier `search_path` explicite/sûr, propriétaire, privilèges `EXECUTE` minimaux, validation des entrées et usage correct du contexte auth.
6. **Préparer migrations idempotentes** dans `supabase/migrations/` uniquement après validation, puis appliquer en test avant prod. Si migration ajoutée/appliquée : mettre à jour `DERNIERE_MIGRATION_ATTENDUE` dans `app/api/health/route.ts` et exécuter `npm run migrations:verifier`.

## Tentatives non abouties (contraintes d’environnement)

- `supabase migration fetch --linked` : échec de connexion DB (`password authentication failed for user "cli_login_postgres"`).
- `supabase inspect db table-stats --linked` : même contrainte d’auth DB.
- Local Supabase (`supabase start`) : accès Docker refusé (`/var/run/docker.sock`).

**Aucune modification de schéma/policy/grant appliquée.**

## Limites

- Diagnostic en lecture seule, partiel sur certaines sorties tronquées.
- Base analysée = projet lié **production/actif** (`cfzkeffycmwcigznmjgj`) ; les recommandations doivent être validées fonctionnellement avant application.
- Aucun changement de schéma/policy/grant appliqué.

## Mise à jour du 2026-11-12 — RPC admin `SECURITY DEFINER`

Une revue ciblée des privilèges de fonctions a révélé que les cinq anciennes fonctions `public.admin_*` de gestion des tentatives de connexion étaient exécutables par `PUBLIC`, `anon` et `authenticated`. Ces fonctions `SECURITY DEFINER` lisaient ou modifiaient `public.admin_login_attempts`, table sans policy RLS : l’appel RPC contournait donc la protection directe de la table.

La migration `202611120002_revoke_legacy_admin_login_rpc.sql` a été appliquée au projet de production `cfzkeffycmwcigznmjgj` via le workflow contrôlé `base-de-donnees.yml` (exécution 43200292605). Vérification post-migration : les cinq fonctions refusent `EXECUTE` à `anon` et `authenticated`, et conservent `EXECUTE` pour `service_role`. La base enregistre `202611120002` comme dernière migration. Le flux d’authentification actuel utilise des RPC distinctes côté serveur ; aucun appel applicatif aux cinq fonctions historiques n’a été trouvé.

Les policies RLS des tables et les lectures publiques de storefront n’ont pas été modifiées. La mise à jour de la sonde de santé et de son test de régression a été fusionnée dans la PR #70 (commit `dba604f`). Le workflow de migration a réussi (43200292605), le déploiement Vercel Production est terminé (7734687646) et `/api/health` répond HTTP 200 avec les vérifications de migrations et de privilèges au vert.

## Mise à jour complémentaire du 2026-11-12 — RPC d’aide inter-comptes

La revue élargie a relevé deux fonctions `SECURITY DEFINER` encore exécutables par `authenticated` : `public.mgs_account_for(uuid)` acceptait l’UUID arbitraire d’un utilisateur et révélait si son profil MGS existait, alors que son commentaire la réserve aux déclencheurs ; `public.tenant_has_active_subscription(uuid)` révélait le statut d’abonnement d’un tenant arbitraire. Aucun appel client ni aucune policy RLS active ne dépend de ces accès ; l’usage restant est dans du code serveur `SECURITY DEFINER`.

La migration `202611120003_restrict_unscoped_helper_rpcs.sql` a été appliquée via `base-de-donnees.yml` (exécution 43218270182). Le contrôle de production confirme, pour ces deux fonctions comme pour les cinq RPC admin ci-dessus, `EXECUTE` refusé à `anon`/`authenticated` et conservé pour `service_role`; la dernière migration est `202611120003`. La PR #72 (commit `62b5a82`) est fusionnée, le déploiement Vercel Production est réussi et `/api/health` répond HTTP 200. Les policies RLS et lectures publiques des storefronts restent inchangées.
