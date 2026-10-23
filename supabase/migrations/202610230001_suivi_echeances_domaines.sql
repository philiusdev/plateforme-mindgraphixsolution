-- La date est liee au domaine actuellement renseigne pour le site.
alter table public.sites
  add column if not exists domain_expires_at date;

create index if not exists sites_domain_expires_at_idx
  on public.sites (domain_expires_at)
  where domain_expires_at is not null;

comment on column public.sites.domain_expires_at is
  'Date d expiration du domaine public actuellement renseigne pour ce site.';
