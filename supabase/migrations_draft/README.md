# Migrations de durcissement (brouillons)

Ces fichiers sont des **brouillons à valider** sur une base de test avant toute application.  
Ne pas les déplacer dans `supabase/migrations/` ni les exécuter sans revue, car des politiques/grants trop restrictifs peuvent casser des fonctionnalités.

## Contenu
- `202611120000_durcissement_rls_a_verifier.sql` : requêtes de vérification et exemples de durcissement à adapter après inventaire complet (RLS, policies, grants, fonctions `security definer`).

## Démarche recommandée
1. Exécuter les requêtes de vérification sur un environnement local/staging.
2. Comparer avec `docs/security/rls-inventaire-extrait.md`.
3. Pour chaque table exposable : confirmer RLS activée, policies minimales, absence d’accès `anon/authenticated` non intentionnel, justification des `security definer`.
4. Créer une migration numérotée unique et idempotente dans `supabase/migrations/` une fois validée.
5. Mettre à jour `DERNIERE_MIGRATION_ATTENDUE` dans `app/api/health/route.ts` et exécuter `npm run migrations:verifier` si une migration réelle est ajoutée.
