-- Administrateurs par site, nommes depuis la plateforme.
--
-- Objectif : pouvoir nommer un administrateur pour un espace precis depuis le
-- tableau de bord, sans aller le declarer dans la base de chaque application.
--
-- La table public.tenant_memberships existe deja (migration de fondation) avec
-- les roles owner / admin / customer, mais aucune fonction d'administration ne
-- la consultait : nommer un administrateur n'aurait donc rien change a l'acces
-- reel. On raccorde les deux plutot que de creer une seconde table, pour ne
-- pas avoir deux listes qui divergent.

-- Fonction de reference, appelee par les politiques RLS des schemas clients.
-- SECURITY DEFINER : les schemas clients n'ont pas les droits de lecture sur
-- public.tenant_memberships.
create or replace function public.is_tenant_admin(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenant_memberships m
    join public.tenants t on t.id = m.tenant_id
    where t.slug = p_slug
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  );
$$;

revoke all on function public.is_tenant_admin(text) from public, anon;
grant execute on function public.is_tenant_admin(text) to authenticated;

comment on function public.is_tenant_admin(text) is
  'Vrai si la personne connectee est owner ou admin du tenant de ce slug.';

-- Chaque schema reconnait desormais trois origines d'administration :
--   - le registre de la plateforme (tous les espaces)
--   - le role historique de son propre schema
--   - l'appartenance nommee depuis la plateforme
-- On elargit l'acces, on ne retire aucun droit existant.
create or replace function faso_mode.is_fasomode()
returns boolean
language sql
stable
security definer
set search_path = 'faso_mode'
as $$
  select
    public.is_platform_admin()
    or public.is_tenant_admin('faso-mode')
    or exists (
      select 1 from faso_mode.profiles
      where id = auth.uid() and role = 'FASOMODE'
    );
$$;

create or replace function royal_shop.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_platform_admin()
    or public.is_tenant_admin('royal-shop')
    or exists (
      select 1 from royal_shop.profiles
      where id = (select auth.uid()) and role = 'admin'
    );
$$;

-- Un administrateur nomme herite de la lecture des annonces et de l'offre de
-- l'agence, qui passent par ces deux memes fonctions. Rien d'autre a faire.

-- ----------------------------------------------------------------------------
-- Lectures pour le tableau de bord
--
-- Le tableau de bord doit afficher le nom des administrateurs de chaque site.
-- Or PostgREST n'expose pas le schema `auth` : il faut donc une fonction.
--
-- Elle est en SECURITY DEFINER et son execution n'est accordee a personne d'autre
-- que `service_role`. C'est indispensable : elle joint `auth.users`, qui
-- contient les adresses de tous les comptes. Une simple vue heriterait des
-- droits de ses tables sous-jacentes et la rendrait lisible par erreur.
-- ----------------------------------------------------------------------------
create or replace function public.admin_roster()
returns table (
  tenant_id uuid,
  slug text,
  tenant_name text,
  tenant_status text,
  user_id uuid,
  email text,
  role text,
  confirmed boolean,
  joined_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id,
    t.slug,
    t.name,
    t.status,
    m.user_id,
    u.email,
    m.role,
    (u.email_confirmed_at is not null),
    m.created_at
  from public.tenants t
  left join public.tenant_memberships m on m.tenant_id = t.id
  left join auth.users u on u.id = m.user_id
  order by t.name, m.role, u.email;
$$;

revoke all on function public.admin_roster() from public, anon, authenticated;

-- Recherche d'un compte par adresse, pour rattacher une appartenance a un
-- `user_id` : la colonne est une cle etrangere vers auth.users. Meme
-- restriction que ci-dessus.
create or replace function public.user_id_par_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1;
$$;

revoke all on function public.user_id_par_email(text) from public, anon, authenticated;
