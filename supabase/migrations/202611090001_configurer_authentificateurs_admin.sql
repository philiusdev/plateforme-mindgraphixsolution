-- Stockage chiffre des secrets TOTP des administrateurs de la plateforme.
-- Les facteurs restent independants des sessions Supabase des autres sites.

create table if not exists public.admin_authenticators (
  admin_email text primary key references public.platform_admins(email) on delete cascade,
  secret_ciphertext text not null check (secret_ciphertext ~ '^[0-9a-f]+$'),
  secret_iv text not null check (secret_iv ~ '^[0-9a-f]{24}$'),
  secret_tag text not null check (secret_tag ~ '^[0-9a-f]{32}$'),
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.admin_authenticators is
  'Secrets TOTP des administrateurs, chiffres cote serveur avec une cle derivee de SUPABASE_SERVICE_ROLE_KEY.';

alter table public.admin_authenticators enable row level security;

revoke all on table public.admin_authenticators from public, anon, authenticated;

grant select, insert, update, delete on table public.admin_authenticators to service_role;
