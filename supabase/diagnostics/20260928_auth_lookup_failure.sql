-- Diagnostic: GoTrue ne parvient pas a lire auth.users sur le projet
-- "MindGraphix - Backend commun" (cfzkeffycmwcigznmjgj).
--
-- Symptome observe depuis l'exterieur, avec une cle anon valide
-- (ref = cfzkeffycmwcigznmjgj, role = anon) :
--   POST /auth/v1/token?grant_type=password -> 500 "Database error querying schema"
--   POST /auth/v1/otp (utilisateur existant)  -> 500 "Database error finding user"
--   POST /auth/v1/otp (adresse inconnue)      -> 400 / 429, jamais 500
--
-- L'echec porte donc sur la lecture d'un utilisateur deja existant.
-- auth.users reste lisible via PostgREST avec service_role, ce qui pointe
-- vers les privileges du role utilise par GoTrue plutot que vers les donnees.
--
-- Aexecuter dans le SQL Editor du projet, en lecture seule.

-- 1. Le role de GoTrue existe-t-il et a-t-il toujours ses privileges ?
select
  r.rolname,
  r.rolcanlogin,
  has_schema_privilege(r.rolname, 'auth', 'USAGE') as usage_auth,
  has_table_privilege(r.rolname, 'auth.users', 'SELECT') as select_auth_users
from pg_roles r
where r.rolname in ('supabase_auth_admin', 'authenticator', 'service_role', 'anon', 'authenticated');

-- 2. Privileges effectivement accordes sur auth.users, role par role.
select
  grantee,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'auth' and table_name = 'users'
order by grantee, privilege_type;

-- 3. La lecture de la table est-elle encore possible pour le role de GoTrue ?
set local role supabase_auth_admin;
select count(*) as users_visibles_depuis_gotrue from auth.users;
reset role;

-- 4. Un declencheur pose sur auth.users pourrait-il faire echouer l'ecriture ?
--    On ne liste que les triggers, sans les declencher.
select
  tgname,
  tgenabled,
  pg_get_triggerdef(oid) as definition
from pg_trigger
where tgrelid = 'auth.users'::regclass
  and not tgisinternal;

-- 5. La colonne email est-elle la cible d'un index ou d'une contrainte invalide ?
select
  conname,
  contype,
  convalidated,
  pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'auth.users'::regclass
order by conname;

-- 6. Etat des policies RLS sur auth.users (une policy invalide bloque la lecture).
select
  polname,
  polcmd,
  polvalid,
  pg_get_expr(polqual, polrelid) as using_expr,
  pg_get_expr(polwithcheck, polrelid) as check_expr
from pg_policy
where polrelid = 'auth.users'::regclass;
