-- Création de la table `users_2fa` pour l'authentification à deux facteurs.
-- 202610240003 — 2FA / TOTP pour l'administration.

create table if not exists public.users_2fa (
  utilisateur_id text primary key references public.auth_users(id) on delete cascade,
  secret text not null, -- secret TOTP encodé en base32
  actif boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace trigger users_2fa_updated_at
  before update on public.users_2fa
  for each row
  execute function public.mettre_a_jour_updated_at();

comment on table public.users_2fa is 'Configuration 2FA (TOTP) des utilisateurs administrateurs.';
comment on column public.users_2fa.secret is 'Secret TOTP encodé en base32, jamais affiché en clair.';