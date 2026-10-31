-- Un site archive est inaccessible au public via toutes ses URL Vercel.
-- La configuration precedente est conservee pour une restauration exacte.
alter table public.sites
  add column if not exists archive_vercel_sso_protection jsonb,
  add column if not exists archive_vercel_protection_saved boolean not null default false;

comment on column public.sites.archive_vercel_sso_protection is
  'Configuration SSO Vercel avant désactivation publique. NULL peut être une valeur sauvegardée ; consulter archive_vercel_protection_saved.';

comment on column public.sites.archive_vercel_protection_saved is
  'Indique qu’une configuration Vercel a été capturée pour restaurer l’accès public après archivage.';

alter table public.sites
  drop constraint if exists sites_archive_vercel_protection_requires_archive;

alter table public.sites
  add constraint sites_archive_vercel_protection_requires_archive
  check (not archive_vercel_protection_saved or archived_at is not null);

create or replace function public.mesures_plateforme(p_seuil timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'active_tenants', (select count(*) from public.tenants where status = 'active'),
    'total_sites', (select count(*) from public.sites where archived_at is null),
    'live_sites', (select count(*) from public.sites where archived_at is null and reachable is true),
    'unreachable_sites', (select count(*) from public.sites where archived_at is null and reachable is false),
    'idle_sites', (
      select count(*) from public.sites
      where archived_at is null
        and reachable is true
        and (last_seen_at is null or last_seen_at < p_seuil)
    ),
    'open_leads', (
      select count(*) from public.leads
      where status in ('nouveau', 'contacte')
        and archived_at is null
    ),
    'open_tickets', (
      select count(*) from public.tickets
      where status = 'ouvert'
        and archived_at is null
    )
  );
$$;

comment on function public.mesures_plateforme(timestamptz) is
  'Les sept mesures du bandeau d''administration, en une requete. Les sites archives sont exclus des mesures de service et les dossiers archives des files.';

revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
grant execute on function public.mesures_plateforme(timestamptz) to service_role;
