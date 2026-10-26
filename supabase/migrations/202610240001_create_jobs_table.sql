-- Creation de la table `jobs` pour la file d'attente asynchrone.
-- 202610240001 - Jobs asynchrones (emails, SMS, webhooks, rapports, sauvegardes).

create table if not exists public.jobs (
  id text primary key,
  type text not null check (type in (
    'email.send', 'sms.send', 'webhook.deliver', 'notification.push',
    'backup.create', 'report.generate', 'workflow.execute'
  )),
  status text not null default 'en_attente' check (status in (
    'en_attente', 'en_cours', 'termine', 'echec', 'planifie'
  )),
  priority text not null default 'normale' check (priority in (
    'basse', 'normale', 'haute', 'critique'
  )),
  payload jsonb not null default '{}'::jsonb,
  resultat jsonb,
  erreur text,
  tentatives integer not null default 0,
  max_tentatives integer not null default 5,
  disponible_a timestamptz,
  execute_le timestamptz,
  termine_le timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  meta jsonb default '{}'::jsonb
);

-- Index pour accelerer la prise du prochain job.
create index if not exists idx_jobs_status_priority_created
  on public.jobs (status, priority, created_at)
  where status = 'en_attente';

-- Index pour les jobs en echec (dead-letter queue).
create index if not exists idx_jobs_echec_termine_le
  on public.jobs (termine_le desc)
  where status = 'echec';

-- Fonction de mise a jour automatique de `updated_at`.
--
-- `search_path` vide : la fonction n'appelle que `pg_catalog.now()`, mais un
-- chemin mutable resterait un point d'injection pour tout futur appel non
-- qualifie ajoute ici.
create or replace function public.mettre_a_jour_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

create or replace trigger jobs_updated_at
  before update on public.jobs
  for each row
  execute function public.mettre_a_jour_updated_at();

comment on table public.jobs is 'File d attente de jobs asynchrones de la plateforme MGS.';
comment on column public.jobs.disponible_a is 'Date a partir de laquelle le job peut etre execute (pour planification differee).';

alter table public.jobs enable row level security;
revoke all on table public.jobs from anon, authenticated;
grant select, insert, update, delete on table public.jobs to service_role;
