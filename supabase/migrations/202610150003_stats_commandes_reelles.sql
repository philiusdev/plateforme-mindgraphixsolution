begin;
set local search_path = public, extensions;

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
    select espace.id, espace.slug, espace.name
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
      count(*)::integer as actions
    from activites activite
    group by activite.tenant_id
  ),
  commandes_journal as (
    select activite.tenant_id,
      coalesce(activite.details ->> 'commande', activite.resource_id) as commande_id,
      max(case
        when coalesce(activite.details ->> 'montant', '') ~ '^[0-9]+([.][0-9]+)?$'
          then (activite.details ->> 'montant')::numeric
        else null
      end) as montant
    from activites activite
    join boutiques boutique on boutique.id = activite.tenant_id
    where activite.action = 'creation'
      and (activite.resource = 'orders' or activite.resource like '%.orders')
      and boutique.slug not in ('faso-mode', 'royal-shop')
      and coalesce(activite.details ->> 'commande', activite.resource_id) is not null
    group by activite.tenant_id, coalesce(activite.details ->> 'commande', activite.resource_id)
  ),
  commandes as (
    select boutique.id as tenant_id, commande.id::text as commande_id, commande.total::numeric as montant
    from royal_shop.orders commande
    join boutiques boutique on boutique.slug = 'royal-shop'
    where commande.created_at >= now() - interval '90 days'

    union all

    select boutique.id, commande.id::text, commande.total::numeric
    from faso_mode.orders commande
    join boutiques boutique on boutique.slug = 'faso-mode'
    where commande.created_at >= now() - interval '90 days'

    union all

    select journal.tenant_id, journal.commande_id, journal.montant
    from commandes_journal journal
  ),
  commandes_par_boutique as (
    select commande.tenant_id,
      count(*)::integer as commandes,
      coalesce(sum(commande.montant), 0)::numeric as montant
    from commandes commande
    group by commande.tenant_id
  ),
  identites_clients as (
    select activite.tenant_id, activite.actor_id::text as identite
    from activites activite
    where activite.actor_kind = 'client' and activite.actor_id is not null

    union

    select boutique.id, coalesce(commande.mgs_account_id, commande.user_id)::text
    from royal_shop.orders commande
    join boutiques boutique on boutique.slug = 'royal-shop'
    where commande.created_at >= now() - interval '90 days'

    union

    select boutique.id, coalesce(
      commande.mgs_account_id::text,
      nullif(regexp_replace(coalesce(commande.user_phone, ''), '[^0-9]', '', 'g'), '')
    )
    from faso_mode.orders commande
    join boutiques boutique on boutique.slug = 'faso-mode'
    where commande.created_at >= now() - interval '90 days'
  ),
  clients_par_boutique as (
    select client.tenant_id, count(distinct client.identite)::integer as clients
    from identites_clients client
    where client.identite is not null
    group by client.tenant_id
  ),
  detail_boutiques as (
    select boutique.id, boutique.name,
      coalesce(actions.actions, 0) as actions,
      coalesce(clients.clients, 0) as clients,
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
    left join clients_par_boutique clients on clients.tenant_id = boutique.id
    left join commandes_par_boutique commandes on commandes.tenant_id = boutique.id
  )
  select jsonb_build_object(
    'periode_jours', 90,
    'actions', coalesce((
      select sum(detail.actions) from detail_boutiques detail
      where p_tenant_id is null or detail.id = p_tenant_id
    ), 0),
    'clients', (
      select count(distinct client.identite)::integer
      from identites_clients client
      where p_tenant_id is null or client.tenant_id = p_tenant_id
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
      where (detail.actions > 0 or detail.commandes > 0)
        and (p_tenant_id is null or detail.id = p_tenant_id)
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

commit;
