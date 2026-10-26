-- Creation des tables de monitoring et d'alertes.
-- 202610240004 - Monitoring, alertes et metriques.

create table if not exists public.monitoring_metrics (
  id bigserial primary key,
  chemin text not null unique,
  statut text not null check (statut in ('ok', 'degrade', 'panne')),
  total_appels integer not null default 0,
  total_echecs integer not null default 0,
  taux_reussite numeric(5,2) not null default 100,
  temps_moyen_ms integer not null default 0,
  dernier_appel timestamptz,
  dernier_echec timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_monitoring_metrics_chemin_created
  on public.monitoring_metrics (chemin, created_at desc);

create or replace trigger monitoring_metrics_updated_at
  before update on public.monitoring_metrics
  for each row
  execute function public.mettre_a_jour_updated_at();

create table if not exists public.monitoring_alertes (
  id bigserial primary key,
  type text not null check (type in (
    'plateforme_indisponible', 'taux_erreur_eleve', 'site_non_vu',
    'facture_impayee', 'quota_api_sature', 'webhook_echec', 'job_echec'
  )),
  severite text not null check (severite in ('basse', 'normale', 'haute', 'critique')),
  message text not null,
  site_id uuid references public.sites(id) on delete set null,
  resolu boolean not null default false,
  created_at timestamptz not null default now(),
  resolu_le timestamptz,
  resolu_par text
);

create index if not exists idx_monitoring_alertes_resolu_created
  on public.monitoring_alertes (resolu, created_at desc);

create table if not exists public.notifications_envoyees (
  id bigserial primary key,
  type text not null check (type in ('email', 'sms', 'webhook', 'push')),
  destinataire text not null,
  sujet text,
  contenu text,
  statut text not null check (statut in ('envoye', 'echec', 'en_attente')),
  erreur text,
  site_id uuid references public.sites(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_envoyees_type_created
  on public.notifications_envoyees (type, created_at desc);

comment on table public.monitoring_metrics is 'Metriques de connexion et de sante par chemin d API.';
comment on table public.monitoring_alertes is 'Alertes de monitoring generees automatiquement.';
comment on table public.notifications_envoyees is 'Historique des notifications envoyees (email, SMS, webhook, push).';

alter table public.monitoring_metrics enable row level security;
alter table public.monitoring_alertes enable row level security;
alter table public.notifications_envoyees enable row level security;

revoke all on table public.monitoring_metrics from anon, authenticated;
revoke all on table public.monitoring_alertes from anon, authenticated;
revoke all on table public.notifications_envoyees from anon, authenticated;

grant select, insert, update, delete on table public.monitoring_metrics to service_role;
grant select, insert, update, delete on table public.monitoring_alertes to service_role;
grant select, insert, update, delete on table public.notifications_envoyees to service_role;
