-- Stocke les acces GitHub et Vercel de chaque administrateur sous forme chiffree.
create table if not exists public.admin_provider_connections (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null references public.platform_admins(email) on delete cascade,
  provider text not null check (provider in ('github', 'vercel')),
  account_name text not null,
  encrypted_token text not null,
  team_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (admin_email, provider)
);

alter table public.admin_provider_connections enable row level security;
revoke all on public.admin_provider_connections from public, anon, authenticated;
grant all on public.admin_provider_connections to service_role;

alter table public.sites
  add column if not exists github_connection_id uuid
    references public.admin_provider_connections(id) on delete restrict,
  add column if not exists vercel_connection_id uuid
    references public.admin_provider_connections(id) on delete restrict;

create index if not exists sites_github_connection_id_idx
  on public.sites (github_connection_id)
  where github_connection_id is not null;
create index if not exists sites_vercel_connection_id_idx
  on public.sites (vercel_connection_id)
  where vercel_connection_id is not null;

create table if not exists public.admin_provider_settings (
  id text primary key default 'global' check (id = 'global'),
  mode text not null default 'individual' check (mode in ('individual', 'centralized')),
  central_admin_email text references public.platform_admins(email) on delete restrict,
  updated_at timestamptz not null default now(),
  check (
    (mode = 'individual' and central_admin_email is null) or
    (mode = 'centralized' and central_admin_email is not null)
  )
);

alter table public.admin_provider_settings enable row level security;
revoke all on public.admin_provider_settings from public, anon, authenticated;
grant all on public.admin_provider_settings to service_role;

insert into public.admin_provider_settings (id, mode, central_admin_email)
values ('global', 'individual', null)
on conflict (id) do nothing;

comment on table public.admin_provider_connections is
  'Jetons GitHub et Vercel chiffres au repos, rattaches a un administrateur de plateforme.';
comment on table public.admin_provider_settings is
  'Mode de provisionnement fournisseur individuel ou centralise pour les nouveaux projets.';
comment on column public.sites.github_connection_id is
  'Connexion GitHub qui possede le depot associe au site; partagee avec les administrateurs autorises.';
comment on column public.sites.vercel_connection_id is
  'Connexion Vercel qui possede le projet associe au site; partagee avec les administrateurs autorises.';
