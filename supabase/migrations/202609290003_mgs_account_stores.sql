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
