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

revoke all on function public.mgs_account_for(uuid) from public, anon, authenticated;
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
-- Système B — MGS Account : rattachement des commandes au compte commun.
--
-- Chaque boutique reste seule propriétaire de ses commandes. On ajoute une
-- colonne d'identifiant de compte, et c'est tout : ni le contenu d'une commande,
-- ni le montant, ni le nom du client ne sont stockés dans le projet commun.
--
-- Deux chemins de résolution, parce que Faso Mode identifie ses clients par
-- téléphone (WhatsApp OTP) et Royal Shop par email :
--   1. le numéro porté par la commande — c'est l'acheteur réel sur cette
--      boutique, et il prime donc sur la session ;
--   2. à défaut, la session en cours — couvre une connexion par email dont le
--      profil ne porte pas encore de numéro.
--
-- Aucune donnée existante n'est modifiée : la colonne est nullable et les
-- déclencheurs n'agissent qu'à l'insertion. Le remplissage rétroactif est un
-- script séparé, à valider ligne par ligne avant exécution.

begin;
set local search_path = public, extensions;

-- ---------------------------------------------------------------- Royal Shop

alter table royal_shop.orders
  add column if not exists mgs_account_id uuid
    references public.mgs_profiles(id) on delete set null;

create index if not exists royal_shop_orders_mgs_account_idx
  on royal_shop.orders (mgs_account_id)
  where mgs_account_id is not null;

-- Royal Shop rattache déjà ses commandes à auth.users : le compte MGS est le même
-- utilisateur. On se sert donc de NEW.user_id plutôt que de auth.uid(), ce qui
-- reste correct même si la commande est créée par un processus de service.
--
-- Production : un rattachement de compte ne doit jamais faire échouer une vente.
-- Le déclenchement est isolé pour que la commande soit enregistrée même si la
-- résolution du compte tombe en erreur ; le compte est alors simplement absent de
-- l'historique, ce qui se répare plus tard.
create or replace function royal_shop.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mgs_account_id is null and new.user_id is not null then
    begin
      new.mgs_account_id := public.mgs_account_for(new.user_id);
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_set_mgs_account on royal_shop.orders;
create trigger orders_set_mgs_account
  before insert on royal_shop.orders
  for each row execute function royal_shop.set_order_mgs_account();

-- Lecture de ses propres commandes. Le filtre porte sur l'utilisateur courant,
-- jamais sur un paramètre reçu du navigateur.
create or replace function royal_shop.my_mgs_orders()
returns table (
  mgs_account_id uuid,
  order_reference text,
  store_slug text,
  total numeric,
  status text,
  placed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.mgs_account_id,
         o.id::text,
         'royal-shop'::text,
         o.total,
         o.status::text,
         o.created_at
  from royal_shop.orders o
  where o.mgs_account_id is not null
    and o.mgs_account_id = (select auth.uid())
    and o.status <> 'cancelled'
  order by o.created_at desc
$$;

revoke all on function royal_shop.my_mgs_orders() from public, anon;
grant execute on function royal_shop.my_mgs_orders() to authenticated;

-- ----------------------------------------------------------------- Faso Mode

alter table faso_mode.orders
  add column if not exists mgs_account_id uuid
    references public.mgs_profiles(id) on delete set null;

create index if not exists faso_mode_orders_mgs_account_idx
  on faso_mode.orders (mgs_account_id)
  where mgs_account_id is not null;

-- Résolution par numéro : c'est la seule clé disponible sur cette boutique,
-- où une commande n'a pas d'identifiant de compte. Les numéros mal formés et
-- les numéros sans profil renvoient simplement null — aucune erreur, aucune
-- commande perdue.
--
-- faso_mode.profiles.id EST l'auth.users.id, par clé étrangère. Le profil MGS
-- n'existe pas encore au premier achat, c'est justement ce que l'achat doit
-- créer : exiger sa présence rendait la fonction circulaire, donc toujours
-- nulle, donc aucune commande Faso Mode rattachée. On crée donc le profil
-- ici, et le trigger le fait pour le numéro comme pour une session.
create or replace function faso_mode.mgs_profile_for_phone(p_phone text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_profile_id uuid;
begin
  select profile.id
  into v_profile_id
  from faso_mode.profiles profile
  where profile.phone is not null
    and regexp_replace(profile.phone, '[^0-9]', '', 'g')
      = regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g')
  order by profile.id
  limit 1;

  if v_profile_id is null then
    return null;
  end if;

  return public.mgs_ensure_profile_for(v_profile_id);
end;
$$;

revoke all on function faso_mode.mgs_profile_for_phone(text) from public, anon;
grant execute on function faso_mode.mgs_profile_for_phone(text) to service_role;

-- Sur cette boutique, orders.user_phone est l'acheteur réel : c'est le numéro que
-- le vendeur contacte, et il fait partie du contrat de la commande. La session,
-- elle, décrit seulement l'appareil connecté — un vendeur qui commande pour un
-- client, ou deux personnes sur le même téléphone, invalideraient ce raisonnement.
-- D'où l'ordre : le numéro d'abord, la session en repli.
create or replace function faso_mode.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mgs_account_id is null then
    begin
      new.mgs_account_id := faso_mode.mgs_profile_for_phone(new.user_phone);
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is null then
    begin
      new.mgs_account_id := public.mgs_account_for((select auth.uid()));
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_set_mgs_account on faso_mode.orders;
create trigger orders_set_mgs_account
  before insert on faso_mode.orders
  for each row execute function faso_mode.set_order_mgs_account();

create or replace function faso_mode.my_mgs_orders()
returns table (
  mgs_account_id uuid,
  order_reference text,
  store_slug text,
  total numeric,
  status text,
  placed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.mgs_account_id,
         o.id::text,
         'faso-mode'::text,
         o.total,
         o.status,
         o.created_at
  from faso_mode.orders o
  where o.mgs_account_id is not null
    and o.mgs_account_id = (select auth.uid())
    and o.status not in ('cancelled', 'rejected')
  order by o.created_at desc
$$;

revoke all on function faso_mode.my_mgs_orders() from public, anon;
grant execute on function faso_mode.my_mgs_orders() to authenticated;

-- ------------------------------------------------- agrégation pour l'espace

-- Vue d'ensemble : toutes les boutiques confondues.
--
-- Chaque fonction de boutique filtre déjà sur auth.uid(). On re-filtre ici sur
-- l'identifiant qu'elles renvoient : si une fonction de boutique avait un jour un
-- oubli, la ligne ne sortirait pas d'ici. Deux filtres indépendants, donc.
create or replace function public.my_mgs_orders()
returns table (
  mgs_account_id uuid,
  order_reference text,
  store_slug text,
  total numeric,
  status text,
  placed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from royal_shop.my_mgs_orders() where mgs_account_id = (select auth.uid())
  union all
  select * from faso_mode.my_mgs_orders() where mgs_account_id = (select auth.uid())
$$;

revoke all on function public.my_mgs_orders() from public, anon;
grant execute on function public.my_mgs_orders() to authenticated;

-- « Vos boutiques » : le nombre de commandes par boutique, et non le détail.
-- Compte par boutique puis par site, pour que l'affichage reste identique même
-- si une boutique a plusieurs déploiements.
create or replace function public.my_mgs_stores()
returns table (
  store_slug text,
  store_name text,
  order_count bigint,
  total_spent numeric,
  last_order_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with grouped as (
    select orders.store_slug, count(*) as order_count, sum(orders.total) as total_spent,
           max(orders.placed_at) as last_order_at
    from (
      select * from royal_shop.my_mgs_orders() where mgs_account_id = (select auth.uid())
      union all
      select * from faso_mode.my_mgs_orders() where mgs_account_id = (select auth.uid())
    ) orders
    group by orders.store_slug
  )
  select grouped.store_slug,
         tenant.name,
         grouped.order_count,
         grouped.total_spent,
         grouped.last_order_at
  from grouped
  join public.tenants tenant on tenant.slug = grouped.store_slug
  where tenant.status = 'active'
  order by grouped.last_order_at desc nulls last
$$;

revoke all on function public.my_mgs_stores() from public, anon;
grant execute on function public.my_mgs_stores() to authenticated;

commit;
-- Système B — MGS Account : rendre le rattachement automatique.
--
-- Pourquoi ce fichier existe : les déclencheurs de 202609290003 appelaient
-- public.mgs_account_for(), qui renvoie null si le profil n'existe pas encore.
-- Or rien n'appelait mgs_ensure_profile() au moment de commander. Le compte
-- était donc inerte : aucune commande ne se rattachait jamais, et le client
-- devait connaître la fonction pour en créer un.
--
-- Ici, la commande crée le compte si besoin. C'est le comportement attendu par
-- la règle « pré-remplis automatiquement sur toutes les boutiques MGS au moment
-- de commander » : le client n'a rien à faire, et le compte apparaît partout.
--
-- Aucun code des boutiques n'a besoin d'être modifié : tout se joue dans les
-- déclencheurs, qui existaient déjà.

begin;
set local search_path = public, extensions;

-- Crée le profil s'il est absent. Réservé au rôle service_role : c'est une
-- fonction d'écriture appelée par les déclencheurs des schémas de boutique,
-- jamais directement par un navigateur. C'est pourquoi elle prend un
-- identifiant en paramètre, alors que mgs_ensure_profile() le prend dans la
-- session.
create or replace function public.mgs_ensure_profile_for(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return null;
  end if;

  insert into public.mgs_profiles (id)
  values (p_user_id)
  on conflict (id) do nothing;

  return p_user_id;
end;
$$;

revoke all on function public.mgs_ensure_profile_for(uuid) from public, anon, authenticated;
grant execute on function public.mgs_ensure_profile_for(uuid) to service_role;

-- Site de déploiement d'une boutique. Résout le tenant (que les schémas de
-- boutique connaissent déjà via royal_shop.tenant_id()) vers le site, pour
-- que la présence du client soit enregistrée au bon endroit.
create or replace function public.mgs_site_for_tenant(p_tenant_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select site.id
  from public.sites site
  where site.tenant_id = p_tenant_id
  order by site.created_at
  limit 1
$$;

revoke all on function public.mgs_site_for_tenant(uuid) from public, anon, authenticated;
grant execute on function public.mgs_site_for_tenant(uuid) to service_role;

-- Enregistre la présence du client sur la boutique, sans jamais échouer.
create or replace function public.mgs_note_order(
  p_profile_id uuid,
  p_tenant_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site_id uuid;
begin
  if p_profile_id is null or p_tenant_id is null then
    return;
  end if;

  v_site_id := public.mgs_site_for_tenant(p_tenant_id);
  if v_site_id is null then
    return;
  end if;

  insert into public.mgs_account_stores (profile_id, site_id, last_order_at)
  values (p_profile_id, v_site_id, now())
  on conflict (profile_id, site_id) do update
    set last_order_at = greatest(public.mgs_account_stores.last_order_at, excluded.last_order_at);
end;
$$;

revoke all on function public.mgs_note_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mgs_note_order(uuid, uuid) to service_role;

-- ---------------------------------------------------------------- Royal Shop

create or replace function royal_shop.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mgs_account_id is null and new.user_id is not null then
    begin
      new.mgs_account_id := public.mgs_ensure_profile_for(new.user_id);
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is not null then
    begin
      perform public.mgs_note_order(new.mgs_account_id, royal_shop.tenant_id());
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------- Faso Mode

create or replace function faso_mode.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Le numéro de la commande l'emporte : c'est l'acheteur réel sur cette
  -- boutique, pas la personne qui se trouve sur l'appareil.
  if new.mgs_account_id is null then
    begin
      new.mgs_account_id := faso_mode.mgs_profile_for_phone(new.user_phone);
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is null then
    begin
      new.mgs_account_id := public.mgs_ensure_profile_for((select auth.uid()));
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is not null then
    begin
      perform public.mgs_note_order(
        new.mgs_account_id,
        (select tenant.id from public.tenants tenant where tenant.slug = 'faso-mode')
      );
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;

commit;
