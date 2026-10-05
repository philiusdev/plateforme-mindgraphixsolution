-- Conserver les demandes cloturees sans contrat 24 mois apres le dernier
-- suivi enregistre, sans toucher aux demandes des sites clients.

alter table public.leads
  add column if not exists updated_at timestamptz not null default now();

-- Les demandes deja presentes n'ont pas d'historique de suivi fiable. Leur
-- donner le debut de cette politique comme date de reference evite une
-- suppression immediate de dossiers historiques.
update public.leads
set updated_at = now()
where updated_at is null;

alter table public.leads
  alter column updated_at set default now(),
  alter column updated_at set not null;

create or replace function public.leads_set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists leads_updated_at on public.leads;
create trigger leads_updated_at
before update on public.leads
for each row execute function public.leads_set_updated_at();

revoke all on function public.leads_set_updated_at() from public, anon, authenticated;

create or replace function public.mesures_plateforme(p_seuil timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'active_tenants', (select count(*) from public.tenants where status = 'active'),
    'total_sites', (select count(*) from public.sites),
    'live_sites', (select count(*) from public.sites where reachable is true),
    'unreachable_sites', (select count(*) from public.sites where reachable is false),
    'idle_sites', (
      select count(*) from public.sites
      where reachable is true
        and (last_seen_at is null or last_seen_at < p_seuil)
    ),
    'open_leads', (select count(*) from public.leads where status in ('nouveau', 'contacte')),
    'open_tickets', (select count(*) from public.tickets where status = 'ouvert')
  );
$$;

comment on function public.mesures_plateforme(timestamptz) is
  'Les sept mesures du bandeau d''administration, en une requete. Les demandes nouvelles et celles en cours de contact restent ouvertes jusqu''a leur cloture ou conversion.';

revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
grant execute on function public.mesures_plateforme(timestamptz) to service_role;

create index if not exists leads_site_retention_idx
  on public.leads (site_id, updated_at, id)
  where site_id is not null and status = 'termine';

create or replace function public.purger_demandes_expirees(p_site_id uuid)
returns table (
  supprimees bigint,
  reste_a_purger boolean,
  plus_ancienne timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_supprimees bigint;
  v_reste boolean;
  v_plus_ancienne timestamptz;
begin
  if p_site_id is null then
    raise exception 'Le site MGS doit etre identifie avant la purge.';
  end if;

  with candidats as (
    select lead.id
    from public.leads as lead
    where lead.site_id = p_site_id
      and lead.status = 'termine'
      and lead.updated_at < pg_catalog.now() - interval '24 months'
    order by lead.updated_at, lead.id
    limit 1000
    for update skip locked
  )
  delete from public.leads as lead
  using candidats
  where lead.id = candidats.id;

  get diagnostics v_supprimees = row_count;

  select
    exists (
      select 1
      from public.leads as lead
      where lead.site_id = p_site_id
        and lead.status = 'termine'
        and lead.updated_at < pg_catalog.now() - interval '24 months'
    ),
    min(lead.updated_at)
  into v_reste, v_plus_ancienne
  from public.leads as lead
  where lead.site_id = p_site_id
    and lead.status = 'termine'
    and lead.updated_at < pg_catalog.now() - interval '24 months';

  return query select v_supprimees, v_reste, v_plus_ancienne;
end;
$$;

comment on function public.purger_demandes_expirees(uuid) is
  'Supprime au plus 1000 demandes cloturees du seul site MGS identifie par site_id, apres 24 mois sans suivi enregistre. Les demandes actives, converties et les lignes sans site_id ne sont jamais supprimees.';

revoke all on function public.purger_demandes_expirees(uuid) from public, anon, authenticated;
grant execute on function public.purger_demandes_expirees(uuid) to service_role;
