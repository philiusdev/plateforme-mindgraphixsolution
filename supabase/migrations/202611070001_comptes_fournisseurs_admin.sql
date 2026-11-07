-- Comptes GitHub et Vercel personnels des administrateurs.
--
-- Chaque administrateur peut relier son propre compte GitHub et son propre
-- compte Vercel au Centre de controle. Le jeton n'est jamais stocke en clair :
-- `token_chiffre` contient un chiffrement AES-256-GCM fait cote serveur avec
-- MGS_COMPTES_FOURNISSEURS_CLE, que la base ne connait pas. Seuls le login, un
-- apercu de quatre caracteres et l'equipe Vercel restent lisibles.
--
-- `shared` est le consentement du proprietaire : quand il est vrai, les
-- administrateurs autorises consultent et modifient ses depots depuis le
-- Centre, par le serveur, sans jamais recevoir le jeton.
--
-- Les sites crees sur un compte personnel gardent la reference du compte
-- (`sites.compte_github_id`, `sites.compte_vercel_id`) : les routes du Centre
-- savent ainsi quel jeton utiliser pour ce site. Sans reference, le site reste
-- sur les jetons de la plateforme (MGS_GITHUB_TOKEN, MGS_VERCEL_TOKEN).

create table if not exists public.admin_provider_accounts (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null references public.platform_admins(email) on delete cascade,
  provider text not null check (provider in ('github', 'vercel')),
  account_login text not null check (char_length(account_login) between 1 and 100),
  account_name text check (account_name is null or char_length(account_name) <= 200),
  team_id text check (team_id is null or team_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  team_slug text check (team_slug is null or char_length(team_slug) <= 100),
  token_chiffre text not null check (char_length(token_chiffre) between 20 and 4000),
  token_apercu text not null check (char_length(token_apercu) <= 8),
  shared boolean not null default false,
  connected_at timestamptz not null default now(),
  verified_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (admin_email, provider)
);

create index if not exists admin_provider_accounts_partages_idx
  on public.admin_provider_accounts (provider)
  where shared;

alter table public.admin_provider_accounts enable row level security;
revoke all on public.admin_provider_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.admin_provider_accounts to service_role;

comment on table public.admin_provider_accounts is
  'Comptes GitHub/Vercel personnels des administrateurs. Jeton chiffre cote serveur, jamais lisible par les cles navigateur.';
comment on column public.admin_provider_accounts.token_chiffre is
  'Jeton chiffre AES-256-GCM (v1:iv:tag:donnees) avec MGS_COMPTES_FOURNISSEURS_CLE, inconnue de la base.';
comment on column public.admin_provider_accounts.shared is
  'Consentement du proprietaire : les administrateurs autorises consultent et modifient ses depots via le serveur.';

alter table public.sites
  add column if not exists compte_github_id uuid references public.admin_provider_accounts(id) on delete set null,
  add column if not exists compte_vercel_id uuid references public.admin_provider_accounts(id) on delete set null;

create index if not exists sites_compte_github_idx
  on public.sites (compte_github_id)
  where compte_github_id is not null;
create index if not exists sites_compte_vercel_idx
  on public.sites (compte_vercel_id)
  where compte_vercel_id is not null;

comment on column public.sites.compte_github_id is
  'Compte GitHub personnel qui heberge le depot du site ; null : jeton de la plateforme.';
comment on column public.sites.compte_vercel_id is
  'Compte Vercel personnel qui heberge le projet du site ; null : jeton de la plateforme.';

-- Mode de publication de la plateforme, sur une seule ligne.
--
--   individuel : chaque administrateur utilise ses propres comptes (defaut).
--   unique     : les comptes personnels des administrateurs sont desactives ;
--                toutes les publications et tous les deploiements passent par
--                un seul compte GitHub et un seul compte Vercel. Les colonnes
--                `compte_*_id` designent ces comptes ; null : jetons serveur de
--                la plateforme (MGS_GITHUB_TOKEN, MGS_VERCEL_TOKEN).
--
-- Seul un role `platform_admins.manage` modifie cette ligne, par le serveur.
create table if not exists public.admin_provider_mode (
  id boolean primary key default true check (id),
  mode text not null default 'individuel' check (mode in ('individuel', 'unique')),
  compte_github_id uuid references public.admin_provider_accounts(id) on delete set null,
  compte_vercel_id uuid references public.admin_provider_accounts(id) on delete set null,
  updated_by text,
  updated_at timestamptz not null default now()
);

insert into public.admin_provider_mode (id) values (true) on conflict (id) do nothing;

alter table public.admin_provider_mode enable row level security;
revoke all on public.admin_provider_mode from public, anon, authenticated;
grant select, insert, update on public.admin_provider_mode to service_role;

comment on table public.admin_provider_mode is
  'Mode de publication : comptes individuels des administrateurs, ou compte GitHub/Vercel unique pour toute la plateforme.';
