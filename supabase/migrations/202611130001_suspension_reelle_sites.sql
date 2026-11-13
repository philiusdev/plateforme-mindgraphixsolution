-- Suspension reelle des sites : pause Vercel, methode de secours et verification.
-- 202611130001_suspension_reelle_sites.sql

begin;

alter table public.sites
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text,
  add column if not exists suspension_method text,
  add column if not exists suspension_verified_at timestamptz,
  add column if not exists suspension_verification_detail jsonb,
  add column if not exists suspension_vercel_paused boolean not null default false;

alter table public.sites
  drop constraint if exists sites_suspension_method_check;
alter table public.sites
  add constraint sites_suspension_method_check
  check (suspension_method is null or suspension_method in ('pause', 'fallback_env'));

comment on column public.sites.suspended_at is
  'Date de suspension effective du site, posee uniquement apres confirmation du blocage public.';
comment on column public.sites.suspension_reason is
  'Raison fournie par l administrateur lors de la suspension.';
comment on column public.sites.suspension_method is
  'Methode ayant produit le blocage public confirme (pause Vercel ou secours par variable et redeploiement).';
comment on column public.sites.suspension_verified_at is
  'Derniere verification HTTP confirmant que l URL publique ne sert plus le site.';
comment on column public.sites.suspension_verification_detail is
  'Detail structure de la verification publique (URL testee, statut HTTP, etc.).';
comment on column public.sites.suspension_vercel_paused is
  'Marqueur indiquant que le projet Vercel a ete mis en pause par la suspension du site.';

commit;
