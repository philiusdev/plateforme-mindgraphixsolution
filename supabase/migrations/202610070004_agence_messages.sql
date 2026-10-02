-- Table des messages agence <-> client
create table if not exists public.agency_request_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  site_id uuid not null,
  request_id uuid not null references public.agency_requests(id) on delete cascade,
  auteur text not null check (auteur in ('client','agent','system')),
  contenu text not null check (char_length(contenu) between 1 and 2000),
  lu boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_agency_req_msgs_request_created on public.agency_request_messages (request_id, created_at asc);
create index if not exists idx_agency_req_msgs_tenant_site on public.agency_request_messages (tenant_id, site_id);
revoke all on table public.agency_request_messages from anon, authenticated;
grant select, insert, update, delete on table public.agency_request_messages to service_role;
create or replace function public.f_mgs_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists t_agency_req_msgs_updated on public.agency_request_messages;
create trigger t_agency_req_msgs_updated before update on public.agency_request_messages for each row execute function public.f_mgs_set_updated_at();
