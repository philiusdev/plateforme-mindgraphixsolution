-- Brouillon : vérifications et durcissements RLS/grants à valider.
-- NE PAS APPLIQUER TEL QUEL EN PRODUCTION SANS REVUE COMPLETE.
-- Objectif : confirmer la posture "deny by default" pour les tables exposables,
-- tout en préservant les accès serveur (service_role) et les besoins légitimes.

-- 1) Tables du schéma public sans RLS activée (à justifier ou corriger)
select n.nspname as schema, c.relname as table, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relrowsecurity = false
order by c.relname;

-- 2) Tables sans policy (RLS activée mais aucune policy = accès refusé aux rôles non bypass, souvent souhaité)
select n.nspname as schema, c.relname as table
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relrowsecurity = true
  and not exists (
    select 1 from pg_policies p
    where p.schemaname = n.nspname and p.tablename = c.relname
  )
order by c.relname;

-- 3) Policies permissives suspectes (à revoir manuellement)
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname in ('public', 'royal_shop', 'faso_mode')
  and (
    coalesce(qual, '') ilike '%true%'
    or coalesce(with_check, '') ilike '%true%'
  )
order by schemaname, tablename, policyname;

-- 4) Grants directs aux rôles anon/authenticated (à minimiser)
select table_schema, table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema in ('public', 'royal_shop', 'faso_mode')
  and grantee in ('anon', 'authenticated')
order by table_schema, table_name, grantee, privilege_type;

-- 5) Fonctions security definer (vérifier search_path, propriétaire, droits d’exécution)
select n.nspname as schema, p.proname as function, p.prosecdef as security_definer, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'royal_shop', 'faso_mode')
  and p.prosecdef
order by n.nspname, p.proname;

-- 6) Buckets/storage policies (si storage utilisé) : à vérifier dans le projet Supabase
--    - buckets privés par défaut
--    - policies de lecture/écriture bornées au propriétaire/tenant
--    - URLs signées avec expiration pour accès temporaire

-- Exemple de durcissement (À ADAPTER, ne pas copier tel quel) :
-- alter table public.ma_table enable row level security;
-- revoke all on public.ma_table from anon, authenticated;
-- grant select, insert, update, delete on public.ma_table to service_role;
-- create policy "service_role_only" on public.ma_table
--   for all to service_role using (true) with check (true);
-- (Préférer des policies métier explicites si un accès anon/authenticated est requis.)
