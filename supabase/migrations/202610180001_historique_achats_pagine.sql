-- Ajoute des filtres et une pagination a l'historique client MGS.
-- L'identite est toujours auth.uid(); aucun identifiant client n'est accepte.
-- Les telephones Faso Mode sont modifiables sans OTP : ils ne prouvent donc
-- pas la propriete des anciennes commandes.
begin;

create index if not exists royal_shop_orders_mgs_legacy_page_idx
  on royal_shop.orders (user_id, created_at desc)
  where mgs_account_id is null;

alter table faso_mode.orders
  add column if not exists mgs_account_link_source text not null default 'legacy_phone';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'faso_mode.orders'::regclass
      and conname = 'orders_mgs_account_link_source_check'
  ) then
    alter table faso_mode.orders
      add constraint orders_mgs_account_link_source_check
      check (mgs_account_link_source in (
        'legacy_phone', 'authenticated_session', 'unlinked'
      ));
  end if;
end;
$$;

comment on column faso_mode.orders.mgs_account_link_source is
  'Provenance du rattachement au compte MGS. Les rattachements historiques par telephone sont conserves mais ne sont pas exposes au client sans preuve de session authentifiee.';

create index if not exists faso_mode_orders_mgs_account_page_idx
  on faso_mode.orders (mgs_account_id, created_at desc)
  where mgs_account_id is not null
    and mgs_account_link_source = 'authenticated_session';

create or replace function faso_mode.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profil public.mgs_profiles;
begin
  if (select auth.role()) = 'service_role' then
    new.mgs_account_id := null;
    new.mgs_account_link_source := 'unlinked';
    return new;
  end if;

  new.mgs_account_id := null;
  new.mgs_account_link_source := 'unlinked';
  if (select auth.uid()) is null then
    return new;
  end if;
  if not exists (
    select 1
    from faso_mode.profiles profil
    where profil.id = (select auth.uid())
      and profil.role = 'CLIENT'
  ) then
    return new;
  end if;

  begin
    v_profil := public.mgs_ensure_profile();
    new.mgs_account_id := v_profil.id;
    if new.mgs_account_id is not null then
      new.mgs_account_link_source := 'authenticated_session';
    end if;
  exception when others then
    new.mgs_account_id := null;
    new.mgs_account_link_source := 'unlinked';
  end;
  return new;
end;
$$;

drop trigger if exists orders_set_mgs_account on faso_mode.orders;
create trigger orders_set_mgs_account
  before insert on faso_mode.orders
  for each row execute function faso_mode.set_order_mgs_account();

drop trigger if exists orders_set_mgs_account_on_link_change on faso_mode.orders;
create trigger orders_set_mgs_account_on_link_change
  before update of mgs_account_id, mgs_account_link_source on faso_mode.orders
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
  where o.mgs_account_id = (select auth.uid())
    and o.mgs_account_link_source = 'authenticated_session'
    and o.status not in ('cancelled', 'rejected')
  order by o.created_at desc
$$;

revoke all on function faso_mode.my_mgs_orders() from public, anon;
grant execute on function faso_mode.my_mgs_orders() to authenticated;

comment on function faso_mode.my_mgs_orders() is
  'Ne retourne au compte que les commandes rattachees par une session authentifiee. Les liens historiques par telephone et les insertions service_role non attribuees restent invisibles.';

create or replace function public.my_mgs_orders_page(
  p_page integer,
  p_taille integer,
  p_recherche text,
  p_boutique text,
  p_statut text,
  p_depuis timestamptz,
  p_jusqua timestamptz
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_utilisateur uuid := (select auth.uid());
  v_recherche text := nullif(lower(btrim(p_recherche)), '');
  v_total bigint;
  v_page integer;
  v_pages integer;
  v_lignes jsonb;
begin
  if v_utilisateur is null then
    raise exception 'Authentification requise' using errcode = '28000';
  end if;
  if p_page is null or p_taille is null
    or p_page < 1 or p_page > 10000
    or p_taille < 1 or p_taille > 100 then
    raise exception 'Pagination invalide' using errcode = '22023';
  end if;
  if length(coalesce(v_recherche, '')) > 120
    or length(coalesce(p_boutique, '')) > 80
    or length(coalesce(p_statut, '')) > 60 then
    raise exception 'Filtre trop long' using errcode = '22023';
  end if;
  if p_depuis is not null and p_jusqua is not null and p_depuis >= p_jusqua then
    raise exception 'Periode invalide' using errcode = '22023';
  end if;

  with commandes as (
    select coalesce(commande.mgs_account_id, commande.user_id) as mgs_account_id,
      commande.id::text as order_reference, 'royal-shop'::text as store_slug,
      commande.total, commande.status::text as status, commande.created_at as placed_at
    from royal_shop.orders commande
    where (
        commande.mgs_account_id = v_utilisateur
        or (
          commande.mgs_account_id is null
          and commande.user_id = v_utilisateur
        )
      )
      and commande.status <> 'cancelled'

    union all

    select commande.mgs_account_id,
      commande.id::text as order_reference, 'faso-mode'::text as store_slug,
      commande.total, commande.status::text as status, commande.created_at as placed_at
    from faso_mode.orders commande
    where commande.mgs_account_id = v_utilisateur
      and commande.mgs_account_link_source = 'authenticated_session'
      and commande.status not in ('cancelled', 'rejected')
  ),
  filtrees as (
    select commande.*
    from commandes commande
    where (p_boutique is null or commande.store_slug = p_boutique)
      and (p_statut is null or commande.status = p_statut)
      and (p_depuis is null or commande.placed_at >= p_depuis)
      and (p_jusqua is null or commande.placed_at < p_jusqua)
      and (
        v_recherche is null
        or position(v_recherche in lower(concat_ws(
          ' ', commande.order_reference, commande.store_slug,
          commande.status, commande.total::text
        ))) > 0
      )
  )
  select count(*) into v_total from filtrees;

  v_pages := greatest(1, ceil(v_total::numeric / p_taille)::integer);
  v_page := least(p_page, v_pages);

  with commandes as (
    select coalesce(commande.mgs_account_id, commande.user_id) as mgs_account_id,
      commande.id::text as order_reference, 'royal-shop'::text as store_slug,
      commande.total, commande.status::text as status, commande.created_at as placed_at
    from royal_shop.orders commande
    where (
        commande.mgs_account_id = v_utilisateur
        or (
          commande.mgs_account_id is null
          and commande.user_id = v_utilisateur
        )
      )
      and commande.status <> 'cancelled'

    union all

    select commande.mgs_account_id,
      commande.id::text as order_reference, 'faso-mode'::text as store_slug,
      commande.total, commande.status::text as status, commande.created_at as placed_at
    from faso_mode.orders commande
    where commande.mgs_account_id = v_utilisateur
      and commande.mgs_account_link_source = 'authenticated_session'
      and commande.status not in ('cancelled', 'rejected')
  ),
  filtrees as (
    select commande.*
    from commandes commande
    where (p_boutique is null or commande.store_slug = p_boutique)
      and (p_statut is null or commande.status = p_statut)
      and (p_depuis is null or commande.placed_at >= p_depuis)
      and (p_jusqua is null or commande.placed_at < p_jusqua)
      and (
        v_recherche is null
        or position(v_recherche in lower(concat_ws(
          ' ', commande.order_reference, commande.store_slug,
          commande.status, commande.total::text
        ))) > 0
      )
  )
  select coalesce(jsonb_agg(to_jsonb(page_commandes)
    order by page_commandes.placed_at desc, page_commandes.store_slug,
      page_commandes.order_reference desc), '[]'::jsonb)
    into v_lignes
  from (
    select commande.*
    from filtrees commande
    order by commande.placed_at desc, commande.store_slug,
      commande.order_reference desc
    limit p_taille
    offset (v_page - 1) * p_taille
  ) page_commandes;

  return jsonb_build_object(
    'lignes', v_lignes,
    'total', v_total,
    'page', v_page,
    'taille', p_taille,
    'pages', v_pages
  );
end;
$$;

revoke all on function public.my_mgs_orders_page(integer, integer, text, text, text, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.my_mgs_orders_page(integer, integer, text, text, text, timestamptz, timestamptz)
  to authenticated;

comment on function public.my_mgs_orders_page(integer, integer, text, text, text, timestamptz, timestamptz) is
  'Historique des commandes pagine et filtre, toujours borne a auth.uid(); aucun identifiant client ne vient de l''appelant.';

commit;
