-- PROPOSITION (DRAFT, NON APPLIQUÉE) — revue RLS « pro » basée sur diagnostics 2026-11-11
-- Projet lié (diagnostic lecture seule) : cfzkeffycmwcigznmjgj (ACTIVE_HEALTHY, production)
-- A VALIDER SUR BASE DE TEST/STAGING AVANT TOUTE APPLICATION. Ne pas appliquer en production sans validation fonctionnelle.
-- Tenir compte des migrations distantes non synchronisées localement : 202611090001, 202611090002, 202611090003.

-- =========================
-- 1) Constats sûrs (aucun changement requis)
-- =========================
-- - Aucune table sans RLS dans public/royal_shop/faso_mode.
-- - Tables sensibles avec RLS activée SANS policy => deny-by-default pour anon/authenticated (comportement sécurisé attendu pour accès service_role/backend). Ne pas ajouter de policies permissives.
-- - Policies SELECT USING (true) observées sur données storefront/catalogue/réglages (royal_shop.categories/cities/neighborhoods/settings, faso_mode.site_settings) et policy conditionnelle sur faso_mode.products : à CONSERVER si lecture publique intentionnelle (vérifier storefronts).
-- - Grants public SELECT sur mgs_account_stores, mgs_profiles, platform_admins, tenant_memberships, tenants cohérents avec policies restrictives observées.

-- =========================
-- 2) Revue ciblée recommandée (à décider/valider, pas à appliquer aveuglément)
-- =========================
-- 2.a Grants anon/authenticated (faso_mode, royal_shop, et autres schémas)
--   - Vérifier table par table que chaque GRANT est nécessaire ET couvert par une policy RLS minimale (tenant/user/rôle).
--   - Révoquer uniquement les grants prouvés inutiles après tests.
-- Exemple (À ADAPTER, NE PAS EXÉCUTER TEL QUEL) :
--   -- revoke select on table <schema>.<table> from anon, authenticated;

-- 2.b Fonctions SECURITY DEFINER (public, faso_mode)
--   - Échantillons contrôlés (ex. faso_mode.current_profile_phone/current_user_role/is_fasomode, public.handle_new_user, faso_mode.handle_new_user) montrent déjà `SET search_path TO ''` (bon point).
--   - Revue complète requise : search_path explicite/sûr, owner, privilèges EXECUTE minimaux (revoke execute from public/anon/authenticated si non nécessaire), validation des arguments.
-- Exemple (À ADAPTER, NE PAS EXÉCUTER TEL QUEL) :
--   -- alter function <schema>.<fn>(...) set search_path = '';
--   -- revoke execute on function <schema>.<fn>(...) from public, anon, authenticated;
--   -- grant execute on function <schema>.<fn>(...) to <role_minimal>;

-- 2.c Policies/grants sensibles
--   - Priorité : données admin/sécurité/facturation/contrats/clés/messages/données personnelles.
--   - S’assurer qu’aucun accès anon/authenticated direct non intentionnel n’existe (grants + policies).

-- =========================
-- 3) Requêtes de vérification (lecture seule) — à relancer sur base de test/staging
-- =========================
-- Tables sans RLS :
-- select n.nspname as schema, c.relname as table_name
-- from pg_class c join pg_namespace n on n.oid = c.relnamespace
-- where n.nspname in ('public','royal_shop','faso_mode') and c.relkind='r' and c.relrowsecurity=false;

-- Tables RLS sans policy :
-- select n.nspname as schema, c.relname as table_name
-- from pg_class c join pg_namespace n on n.oid = c.relnamespace
-- where n.nspname in ('public','royal_shop','faso_mode') and c.relkind='r' and c.relrowsecurity=true
--   and not exists (select 1 from pg_policies p where p.schemaname=n.nspname and p.tablename=c.relname)
-- order by 1,2;

-- Policies permissives / USING true :
-- select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
-- from pg_policies
-- where schemaname in ('public','royal_shop','faso_mode')
--   and (coalesce(qual,'') ilike '%true%' or coalesce(with_check,'') ilike '%true%');

-- Grants anon/authenticated :
-- select table_schema, table_name, grantee, privilege_type
-- from information_schema.role_table_grants
-- where table_schema in ('public','royal_shop','faso_mode') and grantee in ('anon','authenticated')
-- order by 1,2,3,4;

-- SECURITY DEFINER :
-- select n.nspname as schema, p.proname as function, p.prosecdef as security_definer,
--        pg_get_function_identity_arguments(p.oid) as args
-- from pg_proc p join pg_namespace n on n.oid=p.pronamespace
-- where n.nspname in ('public','royal_shop','faso_mode') and p.prosecdef
-- order by 1,2;

-- =========================
-- 4) Mise en œuvre (quand validé)
-- =========================
-- - Synchroniser les migrations distantes 202611090001-003 en local.
-- - Créer une migration numérotée idempotente dans supabase/migrations/ (ex. 202611120001_...).
-- - Tester en local/staging, puis appliquer ; mettre à jour DERNIERE_MIGRATION_ATTENDUE dans app/api/health/route.ts et exécuter npm run migrations:verifier.
-- - Aucune application automatique effectuée par cet audit.