begin;

create table if not exists public.admin_notification_state (
  admin_email text not null references public.platform_admins(email) on delete cascade,
  notification_key text not null
    check (length(notification_key) between 1 and 300),
  read_at timestamptz not null default now(),
  primary key (admin_email, notification_key)
);

create table if not exists public.admin_notification_preferences (
  admin_email text primary key references public.platform_admins(email) on delete cascade,
  support_enabled boolean not null default true,
  billing_enabled boolean not null default true,
  development_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.admin_notification_state is
  'Etat de lecture des alertes derivees, propre a chaque membre de la console MGS.';
comment on table public.admin_notification_preferences is
  'Préférences personnelles des catégories d’alertes visibles dans la console MGS.';

alter table public.admin_notification_state enable row level security;
alter table public.admin_notification_preferences enable row level security;
revoke all on public.admin_notification_state from public, anon, authenticated;
revoke all on public.admin_notification_preferences from public, anon, authenticated;
grant select, insert, update on public.admin_notification_state to service_role;
grant select, insert, update on public.admin_notification_preferences to service_role;

commit;
