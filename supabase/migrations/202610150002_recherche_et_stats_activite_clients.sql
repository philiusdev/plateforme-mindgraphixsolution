begin;
set local search_path = public, extensions;

do $$
declare
  v_schema_extension text;
  v_cible record;
begin
  select n.nspname into v_schema_extension
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  if v_schema_extension is null then
    raise exception 'L''extension pg_trgm doit etre installee avant la recherche d''activite';
  end if;

  for v_cible in
    select cible.*
    from (values
      ('actor_label'::text, null::text, 'customer_activity_actor_label_trgm_idx'::text),
      ('action', null, 'customer_activity_action_trgm_idx'),
      ('resource', null, 'customer_activity_resource_trgm_idx'),
      ('resource_id', null, 'customer_activity_resource_id_trgm_idx'),
      ('details', 'article', 'customer_activity_article_trgm_idx'),
      ('details', 'commande', 'customer_activity_commande_trgm_idx'),
      ('details', 'statut_apres', 'customer_activity_statut_trgm_idx')
    ) as cible(column_name, detail_key, index_name)
  loop
    if to_regclass(format('public.%I', v_cible.index_name)) is not null then
      continue;
    end if;

    if v_cible.detail_key is null then
      execute format(
        'create index %I on public.customer_activity using gin (%I %I.gin_trgm_ops)',
        v_cible.index_name, v_cible.column_name, v_schema_extension
      );
    else
      execute format(
        'create index %I on public.customer_activity using gin ((details ->> %L) %I.gin_trgm_ops)',
        v_cible.index_name, v_cible.detail_key, v_schema_extension
      );
    end if;
  end loop;
end;
$$;

create or replace function public.statistiques_activite_clients_admin(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
begin
  if p_tenant_id is not null and not exists (
    select 1 from public.tenants espace where espace.id = p_tenant_id
  ) then
    raise exception 'Boutique inconnue';
  end if;

  with boutiques as (
    select espace.id, espace.name
    from public.tenants espace
  ),
  activites as (
    select activite.tenant_id, activite.actor_id, activite.actor_kind,
      activite.action, activite.resource, activite.resource_id, activite.details
    from public.customer_activity activite
    where activite.created_at >= now() - interval '90 days'
      and activite.tenant_id is not null
  ),
  actions_par_boutique as (
    select activite.tenant_id,
      count(*)::integer as actions,
      count(distinct activite.actor_id) filter (
        where activite.actor_kind = 'client' and activite.actor_id is not null
      )::integer as clients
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
      coalesce(sum(commande.montant), 0)::numeric as montant
    from commandes_uniques commande
    group by commande.tenant_id
  ),
  detail_boutiques as (
    select boutique.id, boutique.name,
      coalesce(actions.actions, 0) as actions,
      coalesce(actions.clients, 0) as clients,
      coalesce(commandes.commandes, 0) as commandes,
      coalesce(commandes.montant, 0) as montant,
      exists (
        select 1
        from public.sites site
        join public.site_credentials identifiants on identifiants.site_id = site.id
        where site.tenant_id = boutique.id and identifiants.revoked_at is null
      ) as identifiants_actifs
    from boutiques boutique
    left join actions_par_boutique actions on actions.tenant_id = boutique.id
    left join commandes_par_boutique commandes on commandes.tenant_id = boutique.id
  )
  select jsonb_build_object(
    'periode_jours', 90,
    'actions', coalesce((
      select sum(detail.actions) from detail_boutiques detail
      where p_tenant_id is null or detail.id = p_tenant_id
    ), 0),
    'clients', (
      select count(distinct activite.actor_id)::integer
      from activites activite
      where activite.actor_kind = 'client' and activite.actor_id is not null
        and (p_tenant_id is null or activite.tenant_id = p_tenant_id)
    ),
    'commandes', coalesce((
      select sum(detail.commandes) from detail_boutiques detail
      where p_tenant_id is null or detail.id = p_tenant_id
    ), 0),
    'montant', coalesce((
      select sum(detail.montant) from detail_boutiques detail
      where p_tenant_id is null or detail.id = p_tenant_id
    ), 0),
    'boutiques_actives', (
      select count(*)::integer from detail_boutiques detail
      where detail.actions > 0 and (p_tenant_id is null or detail.id = p_tenant_id)
    ),
    'boutiques', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tenant_id', detail.id,
        'name', detail.name,
        'actions', detail.actions,
        'clients', detail.clients,
        'commandes', detail.commandes,
        'montant', detail.montant,
        'identifiants_actifs', detail.identifiants_actifs
      ) order by detail.name, detail.id)
      from detail_boutiques detail
    ), '[]'::jsonb)
  )
  into v_resultat;

  return v_resultat;
end;
$$;

revoke all on function public.statistiques_activite_clients_admin(uuid) from public, anon, authenticated;
grant execute on function public.statistiques_activite_clients_admin(uuid) to service_role;

create or replace function public.rechercher_achats_clients_admin(
  p_tenant_id uuid,
  p_page integer,
  p_taille integer,
  p_recherche text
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

revoke all on function public.rechercher_achats_clients_admin(uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.rechercher_achats_clients_admin(uuid, integer, integer, text) to service_role;

commit;
