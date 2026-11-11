# Reste à faire (après correctifs code appliqués)

Date de synthèse : 2026-11-11.  
Périmètre déjà traité en code local : durcissements auth/API v1/admin sensibles (fail-closed clé API, validation stricte, projections explicites là où sûres, suppression de champs factices/sensibles comme le `secret` webhook, `Cache-Control: no-store, private`), correction d’ETag/ordre de sync, contrôle des gardes admin, artefacts d’inventaire RLS, documentation. **Aucune migration appliquée, aucun déploiement, aucun secret manipulé.**

## 1) Base de données / RLS (validation requise avant application)
- [x] Diagnostics en lecture seule exécutés sur le projet lié `cfzkeffycmwcigznmjgj` (2026-11-11) → voir `docs/security/rls-diagnostic-prod-2026-11-11.md`. **Aucune modification appliquée.**
- [ ] Compléter l’inventaire (listes complètes tables sans policy, grants `royal_shop/faso_mode`, fonctions `SECURITY DEFINER`) et valider l’intention pour chaque cas (notamment policies `USING (true)` storefront et grants `public`).
- [x] Migrations distantes `202611090001-003` synchronisées en local (`supabase/migrations/`, contenu issu de la base liée) et `DERNIERE_MIGRATION_ATTENDUE` mise à jour (`app/api/health/route.ts`).
- [ ] Sur une base de **test/staging** (recommandé avant prod), confirmer les écarts et préparer des migrations **numérotées, idempotentes et ciblées** dans `supabase/migrations/` (ne pas appliquer les brouillons tels quels).
- [ ] Revoir `SECURITY DEFINER` (`search_path`, propriétaire, privilèges d’exécution) et restreindre grants/policies uniquement là où validé.
- [ ] Si une migration réelle est ajoutée/appliquée : mettre à jour `DERNIERE_MIGRATION_ATTENDUE` dans `app/api/health/route.ts` puis exécuter `npm run migrations:verifier`.

## 2) Réduction des `select("*")` restants (validation contrat consommateur/UI)
- [x] Réductions prouvables effectuées (routes v1/admin ciblées, sync, agence/facturation, libs `analytics`, `jobs`, `webhooks`, `workflow`, `monitoring`, `graphql`, `backup/scheduler`) avec `tsc`/`lint` OK.
- [ ] Résiduels intentionnels/génériques : `lib/backup/exporter.ts` (export complet) et `app/api/admin/route.ts` (handlers dynamiques multi-tables/audit/diff/retours). Réduction possible uniquement par refonte table-par-table avec contrats consommateur/UI confirmés.
- [ ] Valider en tests d’intégration/UI que les projections strictes existantes ne cassent pas les écrans, exports ou consommateurs API.

## 3) Chaîne d’approvisionnement / CI
- [x] `npm audit` et `npm audit --omit=dev` à **0** vulnérabilité (override `minimatch@^11.0.7` ajouté dans `package.json` ; `tsc`/`lint` validés). À re-vérifier régulièrement/en CI.
- [ ] Revue lockfile, permissions CI/workflows, gestion des secrets CI, et politique de mise à jour des dépendances.

## 4) Performance & robustesse (mesures requises)
- [x] Baseline build statique : `npm run build` OK (Next.js 16.4.3, Turbopack).
- [ ] Mesurer bundle/chunks et opportunités de lazy-load des panneaux/pages lourds (analyse `.next`/bundle analyzer).
- [ ] Mesurer latences requêtes, requêtes N+1, et besoin d’index côté base (sur données réelles/staging, `EXPLAIN ANALYZE`).
- [ ] Mesurer Web Vitals (LCP/INP/CLS) sur parcours clés.
- [ ] Vérifier timeouts/retries/circuit-breakers/caches sur intégrations externes et tâches longues.

## 5) Décisions produit/sécurité (gouvernance)
- [ ] Formaliser/activer : MFA obligatoire rôles sensibles, TTL session absolue + inactivité confirmée, rotation secrets/clés, rétention par catégorie. Contrôles existants et propositions par défaut : `docs/security/politiques-et-controles.md`, `docs/security/solutions-reste.md`.

## 6) Validation finale recommandée
- [ ] Exécuter lint, typecheck, tests (si présents), build, et `npm run migrations:verifier` en CI.
- [ ] Tests de non-régression API/UI sur les contrats modifiés (champs retirés, `secret` webhook non exposé, projections strictes, en-têtes cache).
- [ ] Revue sécurité ciblée des endpoints modifiés et des exceptions de garde admin documentées.