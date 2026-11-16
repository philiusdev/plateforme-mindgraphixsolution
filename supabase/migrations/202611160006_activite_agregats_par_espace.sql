-- Migration 202611160006 : periode dans les statistiques d'activite clients et
-- agregation des activites par espace.
--
-- JAMAIS appliquee depuis ce depot. Le projet applique ses migrations a la
-- fusion, via son processus (voir MIGRATION_SUPABASE_VERS_VPS.md). Fichier
-- idempotent : rejouable sans erreur, sans doublon de fonction.
--
-- Contenu :
--   1. statistiques_activite_clients_admin(uuid) est REMPLACEE par
--      (uuid, integer) : la periode n'est plus figee a 90 jours cote base.
--      Les montants y sont entiers (francs CFA), arrondis par la base.
--   2. rechercher_achats_clients_admin gagne une variante 5 arguments
--      (p_depuis). L'ancienne signature a 4 arguments devient un simple
--      relais vers la variante complete : une seule definition, zero derive.
--   3. agreger_activite_par_espace_admin(timestamptz, integer) est nouvelle :
--      elle alimente la section « Activite agregee par espace » de la
--      console. Une seule requete agregee (group by), aucune requete par
--      espace, aucun N+1.
--
-- Securite : toutes les fonctions sont `security definer`, `search_path = ''`,
-- reservees a `service_role`. Les agregats portent uniquement des compteurs :
-- aucun nom d'acheteur, aucun contact, aucune preuve de paiement.

begin;
set local search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Statistiques d'activite, desormais parametrees par periode
-- ---------------------------------------------------------------------------
drop function if exists public.statistiques_activite_clients_admin(uuid);

create or replace function public.statistiques_activite_clients_admin(
  p_tenant_id uuid,
  p_periode_jours integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
begin
  if p_periode_jours is null or p_periode_jours < 1 or p_periode_jours > 90 then
    raise exception 'Periode invalide';
  end if;

  if p_tenant_id is not null and not exists (
    select 1 from public.tenants espace where espace.id = p_tenant_id
  ) then
    raise exception 'Boutique inconnue';
  end if;

  with activites as (
    select activite.tenant_id, activite.actor_id, activite.actor_kind,
      activite.action, activite.resource, activite.resource_id, activite.details
    from public.customer_activity activite
    where activite.created_at >= now() - make_interval(days => p_periode_jours)
      and activite.tenant_id is not null
      and (p_tenant_id is null or activite.tenant_id = p_tenant_id)
  ),
  actions_par_boutique as (
    select activite.tenant_id,
      count(*)::integer as actions
    from activites activite
    group by activite.tenant_id
  ),
  commandes_uniques as (
    select activite.tenant_id,
      coalesce(activite.details ->> 'commande', activite.resource_id) as commande_id,
      max(case
        when coalesce(activite.details ->> 'montant', '') ~ '^[0-9]+([.][0-9]+)?$'
          then (activite.details ->> 'montant')::numeric
        else null
      end) as montant
    from activites activite
    where activite.action = 'creation'
      and (activite.resource = 'orders' or activite.resource like '%.orders')
      and coalesce(activite.details ->> 'commande', activite.resource_id) is not null
    group by activite.tenant_id, coalesce(activite.details ->> 'commande', activite.resource_id)
  ),
  commandes_par_boutique as (
    select commande.tenant_id,
      count(*)::integer as commandes,
      coalesce(round(sum(commande.montant)), 0)::bigint as montant
    from commandes_uniques commande
    group by commande.tenant_id
  )
  select jsonb_build_object(
    'periode_jours', p_periode_jours,
    'actions', coalesce((select sum(actions.actions) from actions_par_boutique actions), 0),
    'clients', (
      select count(distinct activite.actor_id)::integer
      from activites activite
      where activite.actor_kind = 'client' and activite.actor_id is not null
    ),
    'commandes', coalesce((select sum(commandes.commandes) from commandes_par_boutique commandes), 0),
    'montant', coalesce((select sum(commandes.montant) from commandes_par_boutique commandes), 0),
    'boutiques_actives', (
      select count(*)::integer
      from actions_par_boutique actions
      where actions.actions > 0
    )
  )
  into v_resultat;

  return v_resultat;
end;
$$;

revoke all on function public.statistiques_activite_clients_admin(uuid, integer) from public, anon, authenticated;
grant execute on function public.statistiques_activite_clients_admin(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Recherche des achats : la variante canonique borne par p_depuis
-- ---------------------------------------------------------------------------
create or replace function public.rechercher_achats_clients_admin(
  p_tenant_id uuid,
  p_page integer,
  p_taille integer,
  p_recherche text,
  p_depuis timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
  v_recherche text := nullif(lower(btrim(p_recherche)), '');
begin
  if p_page < 1 or p_page > 10000 or p_taille < 1 or p_taille > 100 then
    raise exception 'Pagination invalide';
  end if;

  if v_recherche is not null and length(v_recherche) > 120 then
    raise exception 'Recherche trop longue';
  end if;

  if p_depuis is null then
    raise exception 'Periode invalide';
  end if;

  if p_depuis > now() then
    raise exception 'Periode invalide';
  end if;

  if p_tenant_id is not null and not exists (
    select 1 from public.tenants espace where espace.id = p_tenant_id
  ) then
    raise exception 'Boutique inconnue';
  end if;

  with commandes as (
    select
      espace.id as tenant_id,
      espace.name as boutique,
      commande.id::text as commande_id,
      coalesce(nullif(profil.full_name, ''), nullif(profil.email, ''), 'Client') as acheteur,
      nullif(profil.email, '') as contact,
      commande.status::text as statut,
      commande.total::numeric as montant,
      commande.created_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'nom', article.product_name_snapshot,
          'quantite', article.quantity
        ) order by article.id)
        from royal_shop.order_items article
        where article.order_id = commande.id
      ), '[]'::jsonb) as articles
    from royal_shop.orders commande
    join royal_shop.profiles profil on profil.id = commande.user_id
    join public.tenants espace on espace.slug = 'royal-shop'
    where (p_tenant_id is null or espace.id = p_tenant_id)
      and commande.created_at >= p_depuis
      and (
        v_recherche is null
        or position(v_recherche in lower(concat_ws(' ', commande.id::text, profil.full_name, profil.email, commande.status::text, commande.total::text))) > 0
        or exists (
          select 1 from royal_shop.order_items article
          where article.order_id = commande.id
            and position(v_recherche in lower(coalesce(article.product_name_snapshot, ''))) > 0
        )
      )

    union all

    select
      espace.id as tenant_id,
      espace.name as boutique,
      commande.id::text as commande_id,
      coalesce(
        nullif(commande.customer_name, ''),
        nullif(profil.name, ''),
        nullif(btrim(concat_ws(' ', profil.first_name, profil.last_name)), ''),
        'Client'
      ) as acheteur,
      coalesce(nullif(profil.phone, ''), nullif(commande.user_phone, ''), nullif(profil.email, '')) as contact,
      commande.status::text as statut,
      commande.total::numeric as montant,
      commande.created_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'nom', coalesce(
            article.product_snapshot ->> 'title',
            article.product_snapshot ->> 'name',
            article.product_snapshot ->> 'product_name',
            'Article'
          ),
          'quantite', article.quantity
        ) order by article.id)
        from faso_mode.order_items article
        where article.order_id = commande.id
      ), '[]'::jsonb) as articles
    from faso_mode.orders commande
    left join lateral (
      select profil.*
      from faso_mode.profiles profil
      where profil.id = commande.mgs_account_id or profil.phone = commande.user_phone
      order by (profil.id = commande.mgs_account_id) desc nulls last, profil.id
      limit 1
    ) profil on true
    join public.tenants espace on espace.slug = 'faso-mode'
    where (p_tenant_id is null or espace.id = p_tenant_id)
      and commande.created_at >= p_depuis
      and (
        v_recherche is null
        or position(v_recherche in lower(concat_ws(
          ' ', commande.id::text, commande.customer_name, profil.name,
          profil.first_name, profil.last_name, profil.phone, profil.email,
          commande.user_phone, commande.status::text, commande.total::text
        ))) > 0
        or exists (
          select 1 from faso_mode.order_items article
          where article.order_id = commande.id
            and position(v_recherche in lower(concat_ws(
              ' ', article.product_snapshot ->> 'title',
              article.product_snapshot ->> 'name',
              article.product_snapshot ->> 'product_name'
            ))) > 0
        )
      )
  ),
  page_commandes as (
    select *
    from commandes
    order by created_at desc, commande_id desc
    limit p_taille
    offset (p_page - 1) * p_taille
  )
  select jsonb_build_object(
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(page_commandes) order by page_commandes.created_at desc, page_commandes.commande_id desc)
      from page_commandes
    ), '[]'::jsonb),
    'total', (select count(*) from commandes)
  )
  into v_resultat;

  return v_resultat;
end;
$$;

revoke all on function public.rechercher_achats_clients_admin(uuid, integer, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.rechercher_achats_clients_admin(uuid, integer, integer, text, timestamptz) to service_role;

-- L'ancienne signature devient un relais : une seule definition, jamais deux.
create or replace function public.rechercher_achats_clients_admin(
  p_tenant_id uuid,
  p_page integer,
  p_taille integer,
  p_recherche text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.rechercher_achats_clients_admin(p_tenant_id, p_page, p_taille, p_recherche, '-infinity'::timestamptz);
$$;

revoke all on function public.rechercher_achats_clients_admin(uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.rechercher_achats_clients_admin(uuid, integer, integer, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Agregat par espace : achats, montant et derniere activite, en une requete
-- ---------------------------------------------------------------------------
create or replace function public.agreger_activite_par_espace_admin(
  p_depuis timestamptz,
  p_limite integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
begin
  if p_depuis is null then
    raise exception 'Periode invalide';
  end if;

  if p_depuis > now() then
    raise exception 'Periode invalide';
  end if;

  if p_depuis < now() - interval '370 days' then
    raise exception 'Periode trop ancienne';
  end if;

  if p_limite is null or p_limite < 1 or p_limite > 500 then
    raise exception 'Limite invalide';
  end if;

  with activites as (
    select activite.tenant_id, activite.action, activite.resource,
      activite.resource_id, activite.details, activite.created_at
    from public.customer_activity activite
    where activite.created_at >= p_depuis
      and activite.tenant_id is not null
  ),
  actions_par_espace as (
    select activite.tenant_id,
      count(*)::integer as actions,
      max(activite.created_at) as derniere_activite
    from activites activite
    group by activite.tenant_id
  ),
  commandes_uniques as (
    select activite.tenant_id,
      coalesce(activite.details ->> 'commande', activite.resource_id) as commande_id,
      max(case
        when coalesce(activite.details ->> 'montant', '') ~ '^[0-9]+([.][0-9]+)?$'
          then (activite.details ->> 'montant')::numeric
        else null
      end) as montant
    from activites activite
    where activite.action = 'creation'
      and (activite.resource = 'orders' or activite.resource like '%.orders')
      and coalesce(activite.details ->> 'commande', activite.resource_id) is not null
    group by activite.tenant_id, coalesce(activite.details ->> 'commande', activite.resource_id)
  ),
  commandes_par_espace as (
    select commande.tenant_id,
      count(*)::integer as achats,
      coalesce(round(sum(commande.montant)), 0)::bigint as montant
    from commandes_uniques commande
    group by commande.tenant_id
  ),
  detail as (
    select espace.id as tenant_id, espace.slug, espace.name,
      actions.actions,
      actions.derniere_activite,
      coalesce(commandes.achats, 0) as achats,
      coalesce(commandes.montant, 0) as montant
    from public.tenants espace
    join actions_par_espace actions on actions.tenant_id = espace.id
    left join commandes_par_espace commandes on commandes.tenant_id = espace.id
  ),
  ordonnes as (
    select detail.*,
      count(*) over () as total_espaces
    from detail
    order by detail.montant desc, detail.achats desc, detail.actions desc, detail.name asc, detail.tenant_id asc
    limit p_limite
  )
  select jsonb_build_object(
    'lignes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tenant_id', ordonne.tenant_id,
        'slug', ordonne.slug,
        'name', ordonne.name,
        'actions', ordonne.actions,
        'achats', ordonne.achats,
        'montant', ordonne.montant,
        'derniere_activite', ordonne.derniere_activite
      ) order by ordonne.montant desc, ordonne.achats desc, ordonne.actions desc, ordonne.name asc, ordonne.tenant_id asc)
      from ordonnes ordonne
    ), '[]'::jsonb),
    'total_espaces', coalesce((select max(ordonne.total_espaces) from ordonnes ordonne), 0),
    'limite', p_limite
  )
  into v_resultat;

  return v_resultat;
end;
$$;

revoke all on function public.agreger_activite_par_espace_admin(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.agreger_activite_par_espace_admin(timestamptz, integer) to service_role;

commit;
