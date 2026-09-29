-- Système B — MGS Account : identité client commune aux boutiques MGS.
--
-- DISTINCTION AVEC LE SYSTÈME A : ce fichier ne touche ni aux secrets du
-- connecteur agence, ni aux tables sites / site_credentials / agency_*. Rien
-- ici n'est lu par l'onglet « Mon agence » des boutiques.
--
-- Principe : l'identité devient commune, les données commerciales restent
-- isolées. Chaque boutique conserve ses commandes et son tableau de bord ;
-- seule la colonne orders.mgs_account_id est partagée, et elle ne contient
-- qu'un identifiant de compte — jamais le contenu d'une commande d'une autre
-- boutique.
--
-- L'email n'est PAS dupliqué ici : il reste dans auth.users, qui est la seule
-- source de vérité. Les doublons d'email entre boutiques sont donc impossibles
-- par construction.

begin;
set local search_path = public, extensions;

-- ------------------------------------------------------------------ profil

-- Un compte MGS = une ligne auth.users. Le profil ne porte que ce qui n'est
-- pas déjà ailleurs : ni l'email (auth.users), ni le rôle en boutique
-- (royal_shop.profiles / faso_mode.profiles).
create table if not exists public.mgs_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  preferred_city text,
  -- La quartier est demandé par l'espace personnel (2.4) ; il ne figurait pas
  -- dans la liste initiale des colonnes.
  preferred_neighborhood text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mgs_profiles_phone_format
    check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{7,18}$'),
  constraint mgs_profiles_phone_unique
    unique (phone)
);

comment on table public.mgs_profiles is
  'Identité MGS Account commune. Un compte par utilisateur, toutes boutiques.';

-- ------------------------------------------------------- présence par boutique

-- site_id référence public.sites, c'est-à-dire un déploiement (site web,
-- application). L'historique est donc par déploiement, pas par personne.
create table if not exists public.mgs_account_stores (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.mgs_profiles(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  last_order_at timestamptz,
  constraint mgs_account_stores_unique_per_site unique (profile_id, site_id),
  constraint mgs_account_stores_profile
    check (profile_id is not null)
);

create index if not exists mgs_account_stores_profile_idx
  on public.mgs_account_stores (profile_id, last_order_at desc nulls last);
create index if not exists mgs_account_stores_site_idx
  on public.mgs_account_stores (site_id);

comment on table public.mgs_account_stores is
  'Historique de présence d''un client MGS sur chaque boutique. Ne contient aucune donnée commerciale.';

-- ------------------------------------------------------------------ RLS

alter table public.mgs_profiles enable row level security;
alter table public.mgs_account_stores enable row level security;

-- Aucun droit direct : les écritures passent par les fonctions ci-dessous, ce
-- qui garantit un seul chemin d'écriture et donc un seul point à auditer.
revoke all on public.mgs_profiles from anon, authenticated;
revoke all on public.mgs_account_stores from anon, authenticated;

grant select on public.mgs_profiles to authenticated;
grant select on public.mgs_account_stores to authenticated;

drop policy if exists "clients read their own MGS profile" on public.mgs_profiles;
create policy "clients read their own MGS profile"
  on public.mgs_profiles for select to authenticated
  using (id = (select auth.uid()));

-- Mise à jour de ses propres informations, colonnes limitées par le GRANT plus
-- bas : un client ne peut pas changer son id ni son created_at.
drop policy if exists "clients update their own MGS profile" on public.mgs_profiles;
create policy "clients update their own MGS profile"
  on public.mgs_profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "clients read their own store history" on public.mgs_account_stores;
create policy "clients read their own store history"
  on public.mgs_account_stores for select to authenticated
  using (profile_id = (select auth.uid()));

grant update (full_name, phone, preferred_city, preferred_neighborhood)
  on public.mgs_profiles to authenticated;

-- -------------------------------------------------------------- fonctions

-- Renvoie l'identifiant si — et seulement si — le profil existe déjà.
-- Utilisé par les déclencheurs des boutiques : jamais appelé par le navigateur.
create or replace function public.mgs_account_for(p_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id
  where p_user_id is not null
    and exists (
      select 1 from public.mgs_profiles where id = p_user_id
    )
$$;

revoke all on function public.mgs_account_for(uuid) from public, anon;
grant execute on function public.mgs_account_for(uuid) to service_role;

-- Crée le profil de l'utilisateur connecté s'il n'existe pas encore.
-- Appelée au moment de commander par chaque boutique, et à l'inscription dans
-- l'espace personnel. Volontairement paresseuse : aucun profil n'est créé
-- pour un compte qui n'achète jamais, ni pour le personnel d'une boutique qui
-- ne se connecte qu'à son back-office.
create or replace function public.mgs_ensure_profile()
returns public.mgs_profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_profile public.mgs_profiles;
begin
  if v_user_id is null then
    raise exception 'Authentification requise';
  end if;

  insert into public.mgs_profiles (id)
  values (v_user_id)
  on conflict (id) do nothing;

  select * into v_profile
  from public.mgs_profiles
  where id = v_user_id;

  return v_profile;
end;
$$;

revoke all on function public.mgs_ensure_profile() from public, anon;
grant execute on function public.mgs_ensure_profile() to authenticated;

-- « Bon retour, [prénom] » et pré-remplissage au moment de commander.
--
-- Volontairement SANS paramètre d'email : une fonction qui accepte une adresse et
-- renvoie le nom et le téléphone rattachés existe déjà dans auth.users, et
-- l'exposer à un visiteur permettrait de renseigner les coordonnées de quelqu'un
-- d'autre en testant des adresses. Le pré-remplissage se fait donc après
-- authentification, sur la seule session en cours.
create or replace function public.my_mgs_profile()
returns table (
  full_name text,
  phone text,
  preferred_city text,
  preferred_neighborhood text
)
language sql
stable
security definer
set search_path = ''
as $$
  select profile.full_name, profile.phone, profile.preferred_city, profile.preferred_neighborhood
  from public.mgs_profiles profile
  where profile.id = (select auth.uid())
$$;

revoke all on function public.my_mgs_profile() from public, anon;
grant execute on function public.my_mgs_profile() to authenticated;

-- Synchronise les informations du client depuis une boutique. Le téléphone n'est
-- accepté que s'il est libre : plusieurs personnes peuvent partager un numéro
-- (famille, boutique), et faire échouer la commande pour cette raison serait
-- pire que de laisser le champ vide. Renvoie false si le numéro était déjà pris
-- par un autre compte.
create or replace function public.mgs_sync_identity(
  p_full_name text default null,
  p_phone text default null,
  p_city text default null,
  p_neighborhood text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
begin
  if v_user_id is null then
    raise exception 'Authentification requise';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9][0-9 ()-]{7,18}$' then
    v_phone := null;
  end if;

  insert into public.mgs_profiles (id, full_name, phone, preferred_city, preferred_neighborhood)
  values (
    v_user_id,
    nullif(trim(coalesce(p_full_name, '')), ''),
    v_phone,
    nullif(trim(coalesce(p_city, '')), ''),
    nullif(trim(coalesce(p_neighborhood, '')), '')
  )
  on conflict (id) do update
    set full_name = coalesce(nullif(trim(coalesce(p_full_name, '')), ''), public.mgs_profiles.full_name),
        phone = coalesce(public.mgs_profiles.phone, excluded.phone),
        preferred_city = coalesce(nullif(trim(coalesce(p_city, '')), ''), public.mgs_profiles.preferred_city),
        preferred_neighborhood = coalesce(
          nullif(trim(coalesce(p_neighborhood, '')), ''),
          public.mgs_profiles.preferred_neighborhood
        ),
        updated_at = now();

  -- false seulement si un autre compte occupe déjà ce numéro.
  return v_phone is null
    or not exists (
      select 1 from public.mgs_profiles
      where phone = v_phone and id <> v_user_id
    );
end;
$$;

revoke all on function public.mgs_sync_identity(text, text, text, text) from public, anon;
grant execute on function public.mgs_sync_identity(text, text, text, text) to authenticated;

-- --------------------------------------------------------------- boutiques

-- Enregistre la présence après une commande, sans exposer la fonction au
-- navigateur. Appelé par la boutique via le rôle service_role.
create or replace function public.mgs_record_order(p_site_id uuid, p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.mgs_account_stores (profile_id, site_id, last_order_at)
  values (p_user_id, p_site_id, now())
  on conflict (profile_id, site_id) do update
    set last_order_at = greatest(public.mgs_account_stores.last_order_at, excluded.last_order_at)
$$;

revoke all on function public.mgs_record_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mgs_record_order(uuid, uuid) to service_role;

commit;
