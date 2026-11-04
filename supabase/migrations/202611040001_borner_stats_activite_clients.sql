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

  with activites as (
    select activite.tenant_id, activite.actor_id, activite.actor_kind,
      activite.action, activite.resource, activite.resource_id, activite.details
    from public.customer_activity activite
    where activite.created_at >= now() - interval '90 days'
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
      coalesce(sum(commande.montant), 0)::numeric as montant
    from commandes_uniques commande
    group by commande.tenant_id
  )
  select jsonb_build_object(
    'periode_jours', 90,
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

revoke all on function public.statistiques_activite_clients_admin(uuid) from public, anon, authenticated;
grant execute on function public.statistiques_activite_clients_admin(uuid) to service_role;

commit;
