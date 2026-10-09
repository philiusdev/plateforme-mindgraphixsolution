-- Historique minimal des evenements Vercel verifies; aucun payload brut n'est conserve.
alter table public.sites
  add column if not exists deployment_id text,
  add column if not exists deployment_updated_at timestamptz;

create table if not exists public.vercel_deployment_events (
  event_id text primary key,
  site_id uuid not null references public.sites(id) on delete cascade,
  project_id text not null,
  deployment_id text not null,
  event_type text not null
    check (event_type in (
      'deployment.created',
      'deployment.ready',
      'deployment.succeeded',
      'deployment.error',
      'deployment.canceled'
    )),
  status text not null check (status in ('queued', 'ready', 'error')),
  target text,
  created_at timestamptz not null,
  received_at timestamptz not null default now(),
  constraint vercel_deployment_events_event_id_valide
    check (length(event_id) between 1 and 200),
  constraint vercel_deployment_events_project_id_valide
    check (length(project_id) between 1 and 200),
  constraint vercel_deployment_events_deployment_id_valide
    check (length(deployment_id) between 1 and 200),
  constraint vercel_deployment_events_target_valide
    check (target is null or length(target) <= 40)
);

create index if not exists vercel_deployment_events_site_created_idx
  on public.vercel_deployment_events (site_id, created_at desc);

alter table public.vercel_deployment_events enable row level security;
revoke all on public.vercel_deployment_events from public, anon, authenticated;
grant select on public.vercel_deployment_events to service_role;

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
  return case when v_mis_a_jour = 1 then 'updated' else 'recorded' end;
end;
$$;

revoke all on function public.enregistrer_evenement_deploiement_vercel(
  text, uuid, text, text, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.enregistrer_evenement_deploiement_vercel(
  text, uuid, text, text, text, text, timestamptz
) to service_role;

comment on table public.vercel_deployment_events is
  'Historique reduit des webhooks Vercel verifies; aucun payload brut ni secret.';
comment on column public.sites.deployment_id is
  'Identifiant du deploiement Vercel correspondant au dernier etat recu.';
comment on column public.sites.deployment_updated_at is
  'Date de l evenement Vercel correspondant a deployment_status.';
