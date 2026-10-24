-- Création des tables de monitoring et d'alertes.
-- 202610240004 — Monitoring, alertes et métriques.

create table if not exists public.monitoring_metrics (
  id bigserial primary key,
  chemin text not null,
  statut text not null check (statut in ('ok', 'degrade', 'panne')),
  total_appels integer not null default 0,
  total_echecs integer not null default 0,
  taux_reussite numeric(5,2) not null default 100,
  temps_moyen_ms integer not null default 0,
  dernier_appel timestamptz,
  dernier_echec timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_monitoring_metrics_chemin_created
  on public.monitoring_metrics (chemin, created_at desc);

create table if not exists public.monitoring_alertes (
  id bigserial primary key,
  type text not null check (type in (
    'plateforme_indisponible', 'taux_erreur_eleve', 'site_non_vu',
    'facture_impayee', 'quota_api_sature', 'webhook_echec', 'job_echec'
  )),
  severite text not null check (severite in ('basse', 'normale', 'haute', 'critique')),
  message text not null,
  site_id text references public.sites(id) on delete set null,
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
  site_id text references public.sites(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_envoyees_type_created
  on public.notifications_envoyees (type, created_at desc);

create or replace trigger monitoring_metrics_updated_at
  before update on public.monitoring_metrics
  for each row
  execute function public.mettre_a_jour_updated_at();

comment on table public.monitoring_metrics is 'Métriques de connexion et de santé par chemin d API.';
comment on table public.monitoring_alertes is 'Alertes de monitoring générées automatiquement.';
comment on table public.notifications_envoyees is 'Historique des notifications envoyées (email, SMS, webhook, push).';