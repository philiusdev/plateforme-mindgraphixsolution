# Migration Supabase → VPS (guide de préparation)

> Objectif : faciliter un futur passage de Supabase vers un VPS **sans perte de données**. Ce document est basé sur l’état constaté dans ce dépôt (`plateforme-mindgraphixsolution-securite-centre-controle`) et doit être complété par un inventaire réel du projet Supabase (tables, données, utilisateurs Auth, buckets Storage, fonctions, secrets).

## 1) Ce que ce projet utilise côté Supabase (à ne pas oublier)

### Base PostgreSQL (cœur)

- **Migrations** : `supabase/migrations/*.sql` (116 migrations dans l'inventaire local; dernière migration observée : `202611120003`). Vérifier l'alignement avec `app/api/health/route.ts` et `npm run migrations:verifier` au moment de la migration.
- **Schémas exposés par `supabase/config.toml`** : `public`, `graphql_public`, `royal_shop`, `faso_mode`. Inclut tables, index, contraintes, vues, types, séquences, fonctions/RPC, triggers, politiques RLS.
- **RLS/policies/grants** : nombreuses tables avec RLS activée et politiques spécifiques ; le backend admin utilise aussi la clé `service_role` (contourne RLS). Toute migration doit préserver la sécurité et les droits.
- **RPC/fonctions appelées par le code** (exemples repérés) : `noter_presence_site`, `tenant_access_blocked`, `api_requete_admise`, `rotater_identifiants_site`, `recuperer_jobs_bloques`, `consume_admin_provider_rate_limit`, `consume_admin_auth_rate_limit`, `provisionner_site_client`, etc. Vérifier la liste complète dans le code (`.rpc(...)`).

### Authentification Supabase

- Clients : `lib/supabase/server.ts` (SSR/cookies), `lib/supabase-admin.ts` (service role), usages `createClient`/`auth.*` dans `lib/platform-admin-auth.ts`, routes admin (`connexion`, `session`), etc.
- Flux actuels : lien magique / OTP / échange PKCE, cookies de session, contrôle via registre `platform_admins`.
- Dépendances fortes : `auth.users`, sessions/tokens, redirections, modèles/courriels auth, et éventuelles fonctions/edge functions liées (`supabase/functions/auth-email-start`, `supabase/functions/auth-send-email`).

### Edge Functions / Deno

- `supabase/functions/auth-email-start/*`
- `supabase/functions/auth-send-email/*`
- `supabase/config.toml` (config locale Supabase : auth, MFA, templates email, etc.)

### Storage (à vérifier dans le projet réel)

- Les migrations du dépôt définissent `agency-showcase`, `royal-product-images`, `royal-payment-proofs`, `faso-product-images`, `faso-payment-proofs` et `faso-chat-attachments`. Confirmer la liste réelle dans le projet hébergé avant migration.
- Les octets des fichiers ne sont pas inclus dans un dump PostgreSQL. Exporter séparément objets, chemins, métadonnées et politiques Storage.

### Services et applications séparés

- Realtime est configuré pour des tables Royal Shop et Faso Mode; le valider sur la cible.
- Les métadonnées des sites clients sont dans la base de la plateforme, mais leur code/déploiement GitHub/Vercel est externe. Toute base Supabase propre à un site client doit être inventoriée séparément.

### Variables d’environnement / secrets (couplage)

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public/côté app)
- `SUPABASE_SERVICE_ROLE_KEY` (serveur uniquement, critique)
- Autres secrets applicatifs/fournisseurs dans `.env.example` (Vercel, GitHub, facturation, Resend, cron, etc.) — à recréer de façon sécurisée sur la cible.

### Intégrations dépendantes de la plateforme

- Webhooks/URLs de callback (ex. facturation, Vercel, courriels auth) pointant vers l’hébergement actuel.
- Cron/maintenance (`/api/v1/maintenance`, `CRON_SECRET`).

## 2) Stratégie recommandée (sans perte)

1. **Ne pas couper Supabase tout de suite** : garder le projet source en lecture/backup jusqu’à validation complète.
2. **Inventaire complet (source)** :
   - Export schéma + données de tous les schémas applicatifs.
   - Export `auth.users` et données auth nécessaires (selon cible).
   - Inventaire Storage (buckets, objets, policies).
   - Liste des extensions Postgres, fonctions, triggers, RLS policies, grants, rôles.
   - Liste des Edge Functions, webhooks, secrets, URLs de redirection.
3. **Choisir la cible VPS** :
   - **Option A (plus simple)** : auto-héberger la stack Supabase sur VPS (Postgres + Auth + Storage + API compatibles) pour limiter les changements de code.
   - **Option B (plus lourd)** : PostgreSQL seul + services de remplacement (auth, stockage, emails, API). Nécessite des adaptations importantes dans le code.
4. **Reproduire l’environnement** : Postgres version compatible, extensions requises, variables d’environnement, secrets, certificats/TLS.
5. **Restaurer/migrer** : appliquer migrations ou restaurer dump cohérent, puis importer données, auth, fichiers.
6. **Vérifier** : comptages, intégrité FK, RLS/policies, RPC, connexion, parcours admin/sites, webhooks, paiements, emails.
7. **Bascule progressive** : préproduction → smoke tests → bascule DNS/app → surveillance → conservation backup Supabase.

## 3) Checklist d’export/import (pratique)

### Base de données

- [ ] Sauvegarde complète (`pg_dump` / backup Supabase) : **schéma + données**.
- [ ] Sauvegarde séparée des rôles/globals si nécessaire (selon mode de restauration).
- [ ] Exporter aussi : fonctions, triggers, vues, types/enums, séquences, extensions, policies RLS, grants.
- [ ] Vérifier la présence de toutes les migrations et cohérence avec `DERNIERE_MIGRATION_ATTENDUE`.
- [ ] Tester restauration sur une base vierge (à blanc) avant toute bascule.

### Outil de sauvegarde locale sans migration

Le dépôt contient `scripts/supabase-migration-backup.mjs`, qui produit une archive PostgreSQL custom, la vérifie avec `pg_restore --list` et calcule un SHA-256. Cet outil ne restaure rien, ne modifie aucun projet et ne supprime aucune donnée.

Prérequis : `pg_dump`/`pg_restore` et une URL PostgreSQL administrateur ayant les droits nécessaires. Saisir l'URL sans l'écrire dans le dépôt, un fichier, une commande enregistrée ou un ticket :

```sh
read -rsp 'URL PostgreSQL Supabase: ' SUPABASE_DB_URL; export SUPABASE_DB_URL; echo
npm run supabase:backup
unset SUPABASE_DB_URL
```

Le script ne réaffiche pas l'URL et utilise un fichier `pgpass` temporaire aux permissions restrictives. SSL est obligatoire. Utiliser une URL PostgreSQL directe ou un pooler Supabase en mode session; le pooler transaction (port 6543) n'est pas compatible avec `pg_dump`. L'archive est écrite par défaut dans `~/.local/state/mgs-supabase-backups`; `MGS_SUPABASE_BACKUP_DIR` permet un autre dossier privé hors dépôt. Les archives et manifestes sont en mode privé.

Vérifier une archive avec :

```sh
npm run supabase:backup:verify -- /chemin/vers/supabase-....dump
```

Le dump inclut les objets et données PostgreSQL auxquels le compte a accès, y compris les schémas applicatifs et tables Auth accessibles. `--no-owner` écarte les propriétaires source; ACL et politiques RLS sont conservées. Les rôles PostgreSQL globaux ne sont pas inclus. Les octets Storage, secrets/configurations Supabase et fichiers Edge Functions doivent être exportés séparément. La vérification de l'archive ne remplace pas un test de restauration isolé.

### Auth (critique si comptes réels)

- [ ] Export des utilisateurs (`auth.users`) et identités liées.
- [ ] Décider la stratégie mots de passe/sessions/tokens (compatibilité selon cible).
- [ ] Reconfigurer URLs de redirection, templates/courriels, OTP/magic links.
- [ ] Valider les flux : connexion admin, lien magique, OTP, session, step-up/code sécurité.

### Storage (si utilisé)

- [ ] Lister tous les buckets et leurs règles d’accès.
- [ ] Exporter tous les objets/fichiers et métadonnées.
- [ ] Réimporter en conservant chemins/IDs attendus par l’application si nécessaire.

### Edge Functions / logique hors Postgres

- [ ] Porter `supabase/functions/auth-email-start` et `supabase/functions/auth-send-email` (ou équivalent) sur la cible.
- [ ] Rebrancher les secrets/providers email (Gmail/SendGrid/Resend selon config).

### Application & intégrations

- [ ] Mettre à jour les URLs/clés Supabase → nouvelle cible (sans exposer de secrets).
- [ ] Reconfigurer webhooks (Vercel, facturation, etc.) vers la nouvelle URL.
- [ ] Reconfigurer cron/maintenance et `CRON_SECRET`.
- [ ] Recréer les secrets serveur (service role/DB, providers, chiffrement `MGS_COMPTES_FOURNISSEURS_CLE`, etc.).

## 4) Vérifications avant bascule (go/no-go)

- [ ] Nombre de lignes par table critique identique (ou écart expliqué).
- [ ] Contraintes/FK/indexes/policies présents et valides.
- [ ] RPC/fonctions appelées par l’app répondent correctement.
- [ ] Connexion admin (lien/OTP/session/inactivité) fonctionne.
- [ ] Rôles/permissions (`platform_admins`, RBAC) corrects.
- [ ] Données “sites clients” lisibles/modifiables comme attendu.
- [ ] Webhooks reçus et traités (idempotence/signature).
- [ ] `/api/health` et vérifications de migrations OK.
- [ ] Sauvegarde de rollback disponible et testée.

## 5) Risques spécifiques à anticiper

- **Perte/surcasse Auth** : migrer uniquement les tables métier sans `auth.users`/identités casse les connexions.
- **Différences de comportement RLS** : si rôles JWT/claims/contextes changent, des accès peuvent être refusés ou trop ouverts.
- **Fonctions/extensions manquantes** : RPC, triggers ou extensions Postgres absentes = erreurs runtime.
- **Stockage oublié** : fichiers non migrés alors que la base référence leurs chemins.
- **Secrets/URLs non mis à jour** : webhooks, redirections auth, cron, fournisseurs externes pointent encore vers l’ancien projet.
- **Couplage code ↔ SDK Supabase** : l’option “Postgres seul sur VPS” demande de remplacer clients `@supabase/supabase-js`/`@supabase/ssr`, auth, storage et appels RPC.

## 6) Facilitateurs à ajouter (recommandé dans ce dépôt)

- [x] Outil local de **sauvegarde PostgreSQL et vérification SHA-256** (`npm run supabase:backup`, `npm run supabase:backup:verify`); ne migre pas et ne touche pas à la production.
- [ ] Script d’**inventaire** (tables, tailles, RPC utilisées, buckets, env requises) à lancer avant migration.
- [ ] Script de **préflight** post-migration (connexion DB, présence tables/fonctions, santé API, comptages clés).
- [ ] Documenter un **runbook de bascule/rollback** (ordre exact, responsables, durée, critères d’arrêt).
- [ ] Figer un **jeu de tests de non-régression** (login admin, lecture/écriture site, facturation, webhooks, restauration/archivage).

## Références officielles

- [Self-host Supabase avec Docker](https://supabase.com/docs/guides/self-hosting/docker)
- [Sauvegardes Supabase](https://supabase.com/docs/guides/platform/backups)
- [Documentation PostgreSQL `pg_dump`](https://www.postgresql.org/docs/current/app-pgdump.html)
- [Documentation PostgreSQL `pg_restore`](https://www.postgresql.org/docs/current/app-pgrestore.html)

---

**Note** : ce guide réduit le risque, mais ne remplace pas un test de restauration réel sur un environnement de préproduction avec données représentatives.
