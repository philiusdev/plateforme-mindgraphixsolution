-- Registre unique des administrateurs de la plateforme MGS.
--
-- Objectif : une seule adresse pilote l'administration de tous les espaces
-- MGS (plateforme, FasoMode, Royal Shop) et de ceux qui seront crees
-- ensuite, sans avoir a la redeclarer dans chaque schema.
--
-- Avant, l'acces etait decide separement :
--   - plateforme  : comparaison avec la variable MGS_ADMIN_EMAIL
--   - faso_mode   : faso_mode.profiles.role = 'FASOMODE'
--   - royal_shop  : royal_shop.profiles.role = 'admin'
-- Un administrateur de la plateforme pouvait donc etre refuse par un schema
-- qui ne le connaissait pas, et la regle ne s'appliquait pas aux schemas
-- ajoutes ulterieurement.

create table if not exists public.platform_admins (
  email text primary key,
  created_at timestamptz not null default now()
);

comment on table public.platform_admins is
  'Administrateurs de la plateforme MGS, autorises sur tous les espaces.';

insert into public.platform_admins (email)
values ('philippefaizsanon@gmail.com')
on conflict (email) do nothing;

-- Securite indispensable : sans RLS, le role `anon` -- dont la cle est
-- publique, embarquee dans le site vitrine -- herite des droits INSERT,
-- UPDATE et DELETE accordes par defaut. N'importe quel visiteur aurait pu
-- ajouter son adresse au registre et prendre le controle de tous les espaces.
--
-- On active donc la RLS et on n'accorde qu'une lecture de sa propre ligne.
-- Aucune politique d'ecriture n'est creee : passer par l'API avec la cle
-- anonyme est impossible, la gestion se fait via la cle `service_role`.
alter table public.platform_admins enable row level security;

drop policy if exists platform_admins_lire_soi_meme on public.platform_admins;
create policy platform_admins_lire_soi_meme
  on public.platform_admins
  for select
  to authenticated
  using (email = lower(trim(coalesce(auth.jwt() ->> 'email', ''))));

revoke insert, update, delete, truncate on public.platform_admins from anon, authenticated;

-- Fonction de reference, appelee par les politiques RLS des autres schemas.
-- SECURITY DEFINER car les schemas clients n'ont pas les droits de lecture
-- sur public.platform_admins.
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_admins a
    where a.email = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
  );
$$;

-- Les fonctions d'administration de chaque schema reconnaissent desormais le
-- registre, en plus de leur propre role. On elargit l'acces, on ne retire
-- aucun droit existant.
create or replace function faso_mode.is_fasomode()
returns boolean
language sql
stable
security definer
set search_path = 'faso_mode'
as $$
  select
    public.is_platform_admin()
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
    or exists (
      select 1 from royal_shop.profiles
      where id = (select auth.uid()) and role = 'admin'
    );
$$;

-- L'administrateur de la plateforme n'avait aucun profil Royal Shop : il ne
-- pouvait pas etre reconnu comme administrateur de cet espace. On cree le
-- profil a partir du compte existant, sans modifier son role client.
insert into royal_shop.profiles (id, email, role, full_name)
select
  u.id,
  u.email,
  'admin',
  coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email)
from auth.users u
where lower(u.email) = 'philippefaizsanon@gmail.com'
  and not exists (select 1 from royal_shop.profiles p where p.id = u.id);
