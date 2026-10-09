-- Priorite et attribution des tickets pour la file de support MGS.
--
-- Les anciens tickets restent non assignes et de priorite normale.
alter table public.tickets
  add column if not exists priority text not null default 'normal',
  add column if not exists assigned_to text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tickets_priority_valide'
      and conrelid = 'public.tickets'::regclass
  ) then
    alter table public.tickets
      add constraint tickets_priority_valide
      check (priority in ('urgent', 'high', 'normal', 'low'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'tickets_assigned_admin'
      and conrelid = 'public.tickets'::regclass
  ) then
    alter table public.tickets
      add constraint tickets_assigned_admin
      foreign key (assigned_to)
      references public.platform_admins (email)
      on delete set null;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'tickets_assigned_email_normalise'
      and conrelid = 'public.tickets'::regclass
  ) then
    alter table public.tickets
      add constraint tickets_assigned_email_normalise
      check (assigned_to is null or assigned_to = lower(btrim(assigned_to)));
  end if;
end $$;

alter table public.tickets
  add column if not exists priority_rank smallint
  generated always as (
    case priority
      when 'urgent' then 0
      when 'high' then 1
      when 'normal' then 2
      else 3
    end
  ) stored;

alter table public.tickets
  add column if not exists status_rank smallint
  generated always as (
    case when status = 'resolu' then 1 else 0 end
  ) stored;

create index if not exists tickets_priority_queue_idx
  on public.tickets (status_rank, priority_rank, created_at desc, id);

create or replace function public.retirer_attribution_ticket_lecteur()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role = 'lecture' and old.role is distinct from new.role then
    update public.tickets
       set assigned_to = null
     where assigned_to = new.email;
  end if;
  return new;
end;
$$;

revoke all on function public.retirer_attribution_ticket_lecteur() from public, anon, authenticated;

create or replace function public.verifier_attribution_ticket()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role text;
begin
  if new.assigned_to is null
    or (tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to) then
    return new;
  end if;

  select role into v_role
    from public.platform_admins
   where email = new.assigned_to
   for share;

  if v_role is distinct from 'admin' and v_role is distinct from 'superadmin' then
    raise exception 'Ticket assignment requires an active platform administrator.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.verifier_attribution_ticket() from public, anon, authenticated;

drop trigger if exists tickets_verifier_attribution on public.tickets;
create trigger tickets_verifier_attribution
  before insert or update of assigned_to on public.tickets
  for each row
  execute function public.verifier_attribution_ticket();

drop trigger if exists platform_admin_lecteur_retirer_attribution_tickets on public.platform_admins;
create trigger platform_admin_lecteur_retirer_attribution_tickets
  after update of role on public.platform_admins
  for each row
  execute function public.retirer_attribution_ticket_lecteur();

comment on column public.tickets.priority is
  'Priorite de traitement : urgent, high, normal ou low. Les anciens tickets sont normal.';
comment on column public.tickets.assigned_to is
  'Adresse d''un administrateur MGS qui peut agir; changement vers lecture ou suppression remet le ticket en file.';
comment on column public.tickets.priority_rank is
  'Rang de priorite calcule par la base : urgent, high, normal, puis low.';
comment on column public.tickets.status_rank is
  'Les tickets non resolus restent avant les tickets resolus dans la file de traitement.';
