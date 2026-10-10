-- Les evenements Preview restent consultables sans modifier le statut du site.
create or replace function public.enregistrer_evenement_deploiement_vercel(
  p_event_id text,
  p_site_id uuid,
  p_project_id text,
  p_deployment_id text,
  p_event_type text,
  p_target text,
  p_created_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id text;
  v_statut text;
  v_insere integer;
  v_mis_a_jour integer;
begin
  if p_event_type not in (
    'deployment.created',
    'deployment.ready',
    'deployment.succeeded',
    'deployment.error',
    'deployment.canceled'
  ) then
    raise exception 'Unsupported Vercel deployment event.'
      using errcode = 'check_violation';
  end if;

  v_statut := case p_event_type
    when 'deployment.created' then 'queued'
    when 'deployment.ready' then 'ready'
    when 'deployment.succeeded' then 'ready'
    else 'error'
  end;

  select vercel_project_id
    into v_project_id
    from public.sites
   where id = p_site_id
   for update;

  if not found or v_project_id is distinct from p_project_id then
    raise exception 'Vercel project does not match the site.'
      using errcode = 'foreign_key_violation';
  end if;

  insert into public.vercel_deployment_events (
    event_id,
    site_id,
    project_id,
    deployment_id,
    event_type,
    status,
    target,
    created_at
  ) values (
    p_event_id,
    p_site_id,
    p_project_id,
    p_deployment_id,
    p_event_type,
    v_statut,
    p_target,
    p_created_at
  )
  on conflict (event_id) do nothing;

  get diagnostics v_insere = row_count;
  if v_insere = 0 then
    return 'duplicate';
  end if;

  v_mis_a_jour := 0;
  if p_target = 'production' then
    update public.sites
       set deployment_status = v_statut,
           deployment_id = p_deployment_id,
           deployment_updated_at = p_created_at
     where id = p_site_id
       and (
         deployment_updated_at is null
         or deployment_updated_at < p_created_at
         or (
           deployment_updated_at = p_created_at
           and deployment_id = p_deployment_id
           and deployment_status = 'queued'
           and v_statut in ('ready', 'error')
         )
       );
    get diagnostics v_mis_a_jour = row_count;
  end if;

  return case when v_mis_a_jour = 1 then 'updated' else 'recorded' end;
end;
$$;
