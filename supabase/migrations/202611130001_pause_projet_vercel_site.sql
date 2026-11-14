begin;

alter table public.sites
  add column if not exists archive_vercel_project_paused_before boolean,
  add column if not exists archive_vercel_pause_state_saved boolean not null default false,
  add column if not exists archive_suspension_reason text,
  add column if not exists archive_public_access_verified boolean not null default false;

alter table public.sites
  drop constraint if exists sites_archive_vercel_pause_saved_check;

alter table public.sites
  add constraint sites_archive_vercel_pause_saved_check
  check (not archive_vercel_pause_state_saved or archived_at is not null);

comment on column public.sites.archive_vercel_project_paused_before is
  'État Vercel paused avant l’archivage, restauré lors de la réactivation.';

comment on column public.sites.archive_vercel_pause_state_saved is
  'Indique que l’état paused initial du projet Vercel a été lu et peut être restauré.';

comment on column public.sites.archive_suspension_reason is
  'Motif de la dernière suspension confirmée du site.';

comment on column public.sites.archive_public_access_verified is
  'Indique qu’une sonde HTTP a confirmé le blocage de l’URL publique lors de la dernière suspension.';

commit;
