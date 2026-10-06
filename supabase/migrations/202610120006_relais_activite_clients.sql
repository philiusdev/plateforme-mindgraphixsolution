begin;

alter table public.customer_activity
  add column if not exists source_event_id uuid;

create unique index if not exists customer_activity_site_source_event_idx
  on public.customer_activity (site_id, source_event_id);

grant insert on public.customer_activity to service_role;

comment on column public.customer_activity.source_event_id is
  'Identifiant idempotent fourni par un projet client via une requete de site authentifiee.';

commit;
