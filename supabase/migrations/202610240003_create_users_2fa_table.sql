-- Creation de la table `users_2fa` pour l'authentification a deux facteurs.
-- 202610240003 - 2FA / TOTP par site client.

create table if not exists public.users_2fa (
  utilisateur_id uuid primary key references public.sites(id) on delete cascade,
  secret text not null, -- secret TOTP encode en base32
  actif boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace trigger users_2fa_updated_at
  before update on public.users_2fa
  for each row
  execute function public.mettre_a_jour_updated_at();

comment on table public.users_2fa is 'Configuration 2FA (TOTP) par site client.';
comment on column public.users_2fa.utilisateur_id is 'Site client. Le nom de colonne est historique : les routes 2FA y passent le `siteId` rendu par `authenticateSite`.';
comment on column public.users_2fa.secret is 'Secret TOTP encode en base32, jamais affiche en clair.';

alter table public.users_2fa enable row level security;
revoke all on table public.users_2fa from anon, authenticated;
grant select, insert, update, delete on table public.users_2fa to service_role;
