begin;

alter table public.sites
  add column if not exists tenant_suspension_vercel_sso_protection jsonb,
  add column if not exists tenant_suspension_vercel_protection_saved boolean not null default false;

alter table public.sites
  add constraint sites_tenant_suspension_vercel_saved_check
  check (not tenant_suspension_vercel_protection_saved or tenant_id is not null);

comment on column public.sites.tenant_suspension_vercel_sso_protection is
  'Politique Vercel avant suspension du tenant ; NULL peut être une valeur sauvegardée si le marqueur est vrai.';

comment on column public.sites.tenant_suspension_vercel_protection_saved is
  'Indique que la politique Vercel de ce site a été sauvegardée et que son accès public est géré par la suspension du tenant.';

commit;
