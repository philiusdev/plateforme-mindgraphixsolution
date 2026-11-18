# Reste à faire (après correctifs code appliqués)

Date de synthèse : 2026-11-12.
Périmètre traité : durcissements auth/API v1/admin sensibles, migrations ciblées `202611120002` et `202611120003` appliquées en production, et restauration visuelle du Centre de contrôle déployée sur Vercel (`dpl_EiZmtvSHYu7nshLBY4sTQ3t1L76C`). Lors de la vérification du 2026-11-12 à 14:40 UTC, aucune migration ni modification de données n’a été appliquée.

Vérifications récentes : 321 tests Node réussis, lint, TypeScript, build, vérificateur de migrations et `npm audit` (0 vulnérabilité) réussis. Le déploiement Vercel est `Ready`; `/`, `/connexion` et `/api/health` répondent HTTP 200, et les vérifications de santé de la base sont au vert.

## 1) Base de données / RLS (validation requise avant application)

- [x] Diagnostics en lecture seule exécutés sur le projet lié `cfzkeffycmwcigznmjgj` (2026-11-11) → voir `docs/security/rls-diagnostic-prod-2026-11-11.md`. **Aucune modification appliquée.**
- [x] Inventaire de la base locale fraîche (2026-11-12) : les tables applicatives de `public`, `faso_mode` et `royal_shop` ont RLS activée ; aucune permission de table directe à `PUBLIC` trouvée ; les tables sans policy restent deny-by-default ; les fonctions `SECURITY DEFINER` inventoriées fixent leur `search_path`. Aucun problème exploitable confirmé dans ce périmètre local.
- [x] Vérification en lecture seule de la production : RLS activée sur 92 tables (`public`, `faso_mode`, `royal_shop`, `storage`), aucune policy d’écriture non bornée; les cinq policies `USING (true)` observées sont des lectures de catalogue/réglages. Les policies `mgs_profiles`, `tenant_memberships` et `platform_admins` sont bornées à l’identité. Le propriétaire a confirmé que les destinations `payment_wallets` sont destinées au public; leurs valeurs n’ont pas été lues.
- [x] Migrations distantes `202611090001-003` synchronisées en local (`supabase/migrations/`, contenu issu de la base liée) et `DERNIERE_MIGRATION_ATTENDUE` mise à jour (`app/api/health/route.ts`).
- [x] Démarrage Supabase sur une base locale vierge : 114 migrations appliquées après avoir rendu conditionnels les deux rattrapages de tables historiques absentes (`public.rfqs` et `public.messages`). Leur comportement est inchangé quand ces tables existent.
- [ ] Sur une base de **test/staging** (recommandé avant prod), confirmer les écarts et préparer des migrations **numérotées, idempotentes et ciblées** dans `supabase/migrations/` (ne pas appliquer les brouillons tels quels).
- [x] Vérification en production des sept RPC précédemment corrigées : `anon` et `authenticated` n’ont pas `EXECUTE`; `service_role` l’a conservé.
- [x] Compléter l’inventaire des propriétaires et privilèges d’exécution de toutes les fonctions `SECURITY DEFINER` — 124 fonctions inventoriées, toutes avec `search_path` explicite ; aucun point d'incidence. Résultat complet : `docs/security/inventaire-security-definer.md` (workflow ré-jouable `Inventaire SECURITY DEFINER (audit)`).
- [ ] Limite de couverture : `public.rfqs` et `public.messages` sont des tables historiques hors du schéma créé par les migrations du dépôt ; elles sont absentes d’une base fraîche et ne sont donc pas couvertes par l’inventaire local.
- [ ] Si une migration réelle est ajoutée/appliquée : mettre à jour `DERNIERE_MIGRATION_ATTENDUE` dans `app/api/health/route.ts` puis exécuter `npm run migrations:verifier`.

## 2) Réduction des `select("*")` restants (validation contrat consommateur/UI)

- [x] Réductions prouvables effectuées (routes v1/admin ciblées, sync, agence/facturation, libs `analytics`, `jobs`, `webhooks`, `workflow`, `monitoring`, `graphql`, `backup/scheduler`) avec `tsc`/`lint` OK.
- [ ] Résiduels intentionnels/génériques : `lib/backup/exporter.ts` (export complet) et `app/api/admin/route.ts` (handlers dynamiques multi-tables/audit/diff/retours). Réduction possible uniquement par refonte table-par-table avec contrats consommateur/UI confirmés.
- [ ] Valider en tests d’intégration/UI que les projections strictes existantes ne cassent pas les écrans, exports ou consommateurs API.

## 3) Chaîne d’approvisionnement / CI

- [x] `npm audit` et `npm audit --omit=dev` à **0** vulnérabilité (override `minimatch@^11.0.7` ajouté dans `package.json` ; `tsc`/`lint` validés). À re-vérifier régulièrement/en CI.
- [x] `package-lock.json` présent ; workflow CI ajouté sur push/PR avec permissions `contents: read`, aucun secret et identifiants checkout non persistés ; audit npm, lint, typecheck, migrations, tests, Deno et build vérifiés en CI.
- [x] Les workflows de diagnostic n'exposent plus la liste des comptes admin ni les corps de réponses Auth/SMTP ; l'adresse de compte cible est un secret dédié, les secrets d'intégration sont limités aux étapes qui en ont besoin et les checkouts ne conservent pas leurs identifiants.
- [x] Actions GitHub `setup-node`, `setup-deno` et `setup-cli` épinglées à des commits vérifiés dans leurs dépôts officiels ; version Deno elle-même fixée à `2.9.8`. Le test de non-régression échoue si une action réintroduit une référence mobile.
- [ ] Vérifier dans GitHub les règles de protection de branche et le renouvellement des secrets/actions : l’API de protection/règlesets répond HTTP 403 (limitation de l’offre du dépôt privé). L’API des environnements montre `Production` sans règle d’approbation configurée.

## 4) Performance & robustesse (mesures requises)

- [x] Baseline build statique : `npm run build` OK (Next.js 16.4.3, Turbopack).
- [x] Mesure des chunks client et lazy-load des éditeurs : avant changement, chunk CodeMirror de 1 436 387 octets (425 438 gzip) ; après découpage, chunk éditeur de 623 060 octets (210 266 gzip), soit environ 57 % de moins en brut et 51 % en gzip. Il n’est chargé qu’à l’ouverture de l’éditeur. Les octets totaux de tous les chunks émis ne représentent pas le transfert initial de la page.
- [x] Mesure locale synthétique de `/connexion` avec Chromium headless : TTFB 52 ms, FCP 192 ms, LCP 560 ms, CLS 0, 18 ressources et 284 890 octets transférés dans cette navigation. Ce n'est pas une mesure de production ni un parcours authentifié.
- [x] Mesure locale du rendu serveur authentifié de `/` avec un compte jetable créé puis supprimé sur Supabase local : médiane de 75,2 ms sur cinq réponses chaudes, HTML de 31 922 octets. Mesure HTTP de développement, sans données réelles ; elle ne représente pas le LCP/INP du navigateur.
- [x] Parcours Chromium local authentifié jusqu’à l’onglet Sites : TTFB 1 822 ms, LCP 2 580 ms, CLS 0,0271, événement d’interaction observé 88 ms, 12 appels API même origine (médiane 547 ms, max. 1 883 ms), 6 réponses 2xx et aucune 4xx/5xx. Un seul clic et base vide en mode développement : ce n’est pas un INP formel ni une mesure de production.
- [x] Smoke test Chromium local authentifié des 14 onglets : 14/14 activés, aucune exception JavaScript ni réponse 5xx ; 24 réponses 2xx et deux 404 sur `GET /api/admin/development/local`. Ces 404 sont attendues : la route renvoie explicitement `active: false` quand `MGS_DOSSIERS_LOCAUX_RACINE` n’est pas défini, et l’interface traite alors l’édition locale comme désactivée. Aucun correctif de comportement n’est indiqué.
- [ ] Mesurer latences requêtes, requêtes N+1, et besoin d’index côté base (sur données réelles/staging, `EXPLAIN ANALYZE`).
- [ ] Compléter les mesures Web Vitals sur plusieurs interactions, routes et un build/staging représentatif ; l’interaction Sites ci-dessus ne suffit pas à établir l’INP.
- [ ] Bloqué sans données représentatives/staging : mesurer les latences requêtes, les requêtes N+1 et les index. La base locale fraîche ne contient que des données synthétiques ; les tables historiques `public.rfqs` et `public.messages` en sont absentes.
- [ ] Vérifier timeouts/retries/circuit-breakers/caches sur intégrations externes et tâches longues.

## 5) Décisions produit/sécurité (gouvernance)

- [x] MFA admin obligatoire par code e-mail et code personnel individuel ; step-up e-mail + code personnel pour les actions critiques.
- [x] TTL absolue de 12 h et expiration après 30 min d’inactivité appliquées côté serveur.
- [x] Suivi d’âge des jetons GitHub/Vercel dans le Centre : échéance à 90 jours depuis `verified_at`, avertissement dans les 7 derniers jours et état « inconnue » si la date manque. Le remplacement reste manuel et passe par le fournisseur ; aucune rotation ou notification automatique.
- [x] Décision de rétention : aucune nouvelle purge automatique des journaux d’audit admin, tickets/messages, factures/contrats ou sauvegardes avant validation métier/juridique ; les règles déjà codées restent inchangées.
- [ ] Définir après validation métier/juridique la procédure d’effacement/anonymisation des données personnelles.

## 6) Validation finale recommandée

- [x] Pipeline CI défini pour lint, typecheck, tests, build, audit des dépendances et `npm run migrations:verifier`.
- [ ] Tests de non-régression API/UI sur les contrats modifiés (champs retirés, `secret` webhook non exposé, projections strictes, en-têtes cache).
- [ ] Revue sécurité ciblée des endpoints modifiés et des exceptions de garde admin documentées.
