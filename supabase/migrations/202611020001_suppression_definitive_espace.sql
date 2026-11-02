-- Suppression atomique d'un espace client et de tous ses sites archives.
-- Les ressources GitHub/Vercel sont verifiees et supprimees par la route admin.

create or replace function public.supprimer_espace_client_definitivement(
  p_tenant_id uuid,
  p_site_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sites_existants uuid[];
  sites_demandes uuid[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;

  if p_tenant_id is null or p_site_ids is null or cardinality(p_site_ids) = 0 then
    raise exception 'Identifiants de suppression invalides' using errcode = '22023';
  end if;

  perform 1
  from public.tenants
  where id = p_tenant_id
  for update;

  if not found then
    raise exception 'Espace client introuvable' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(site.id order by site.id), array[]::uuid[])
  into sites_existants
  from public.sites as site
  where site.tenant_id = p_tenant_id;

  select coalesce(array_agg(demande.site_id order by demande.site_id), array[]::uuid[])
  into sites_demandes
  from (
    select distinct identifiant as site_id
    from unnest(p_site_ids) as identifiants(identifiant)
  ) as demande;

  if cardinality(sites_demandes) <> cardinality(p_site_ids)
    or sites_existants is distinct from sites_demandes then
    raise exception 'La liste des sites du client a change' using errcode = '40001';
  end if;

  perform 1
  from public.sites
  where tenant_id = p_tenant_id
    and archived_at is null
  for update;

  if found then
    raise exception 'Tous les sites doivent rester archives' using errcode = '55000';
  end if;

  -- La cle sites.tenant_id ne cascade pas ; ses dependances ont leurs propres
  -- regles de conservation et de cascade declarees dans les migrations.
  delete from public.sites where tenant_id = p_tenant_id;
  delete from public.tenants where id = p_tenant_id;
end;
$$;

revoke all on function public.supprimer_espace_client_definitivement(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.supprimer_espace_client_definitivement(uuid, uuid[]) to service_role;
