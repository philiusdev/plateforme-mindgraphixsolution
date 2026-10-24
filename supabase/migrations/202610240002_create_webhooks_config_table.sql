-- Création de la table `webhooks_config` pour les webhooks sortants configurables.
-- 202610240002 — Webhooks sortants par site client.

create table if not exists public.webhooks_config (
  id text primary key,
  site_id text not null references public.sites(id) on delete cascade,
  url text not null,
  secret text not null, -- secret partagé pour la signature HMAC
  evenements text[] not null default '{}'::text[],
  actif boolean not null default true,
  dernier_envoi timestamptz,
  nombre_envois integer not null default 0,
  nombre_echecs integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_webhooks_config_site_id
  on public.webhooks_config (site_id);

create index if not exists idx_webhooks_config_actif
  on public.webhooks_config (actif)
  where actif = true;

create or replace trigger webhooks_config_updated_at
  before update on public.webhooks_config
  for each row
  execute function public.mettre_a_jour_updated_at();

comment on table public.webhooks_config is 'Configuration des webhooks sortants configurables par site client.';
comment on column public.webhooks_config.secret is 'Secret partagé pour signer les webhooks (HMAC-SHA256).';
comment on column public.webhooks_config.evenements is 'Liste des événements auxquels le webhook est abonné.';