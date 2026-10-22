begin;

alter table public.platform_admins
  drop constraint if exists platform_admins_role_valide;

update public.platform_admins
set role = case role
  when 'superadmin' then 'owner'
  when 'admin' then 'administrator'
  when 'lecture' then 'read_only'
  else role
end;

alter table public.platform_admins
  alter column role set default 'administrator',
  add constraint platform_admins_role_valide
    check (role in ('owner', 'administrator', 'support', 'developer', 'accounting', 'read_only'));

comment on column public.platform_admins.role is
  'Rôle de console MGS : owner, administrator, support, developer, accounting ou read_only. Les administrateurs de boutique restent gérés dans tenant_memberships.';

create or replace function public.roles_administration()
returns text[]
language sql
immutable
security definer
set search_path = ''
as $$
  select array['owner', 'administrator', 'support', 'developer', 'accounting', 'read_only']::text[];
$$;

revoke all on function public.roles_administration() from public, anon, authenticated;
grant execute on function public.roles_administration() to service_role;

create or replace function public.modifier_registre_admin(
  p_acteur_email text,
  p_cible_email text,
  p_operation text,
  p_nouveau_role text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acteur public.platform_admins%rowtype;
  v_cible public.platform_admins%rowtype;
  v_proprietaires bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.platform_admins.mutation', 0)
  );

  select * into v_acteur
  from public.platform_admins
  where email = lower(trim(p_acteur_email))
  for update;

  if not found or v_acteur.role <> 'owner' then
    return pg_catalog.jsonb_build_object('outcome', 'actor_not_owner');
  end if;

  select * into v_cible
  from public.platform_admins
  where email = lower(trim(p_cible_email))
  for update;

  if not found then
    return pg_catalog.jsonb_build_object('outcome', 'target_missing');
  end if;

  if v_cible.email = v_acteur.email and p_operation = 'set_role' then
    return pg_catalog.jsonb_build_object(
      'outcome', 'self_change_forbidden',
      'previous_role', v_cible.role
    );
  end if;

  if v_cible.created_at < v_acteur.created_at then
    return pg_catalog.jsonb_build_object(
      'outcome', 'senior_target',
      'previous_role', v_cible.role,
      'target_created_at', v_cible.created_at
    );
  end if;

  if p_operation is null or p_operation not in ('delete', 'set_role') then
    return pg_catalog.jsonb_build_object('outcome', 'invalid_operation');
  end if;

  if p_operation = 'set_role' then
    if p_nouveau_role is null or p_nouveau_role not in
      ('owner', 'administrator', 'support', 'developer', 'accounting', 'read_only') then
      return pg_catalog.jsonb_build_object('outcome', 'invalid_role');
    end if;
    if v_cible.role = p_nouveau_role then
      return pg_catalog.jsonb_build_object(
        'outcome', 'unchanged',
        'previous_role', v_cible.role,
        'new_role', v_cible.role
      );
    end if;
  end if;

  if v_cible.role = 'owner'
    and (p_operation = 'delete' or p_nouveau_role <> 'owner') then
    select count(*) into v_proprietaires
    from public.platform_admins
    where role = 'owner';
    if v_proprietaires <= 1 then
      return pg_catalog.jsonb_build_object(
        'outcome', 'last_owner',
        'previous_role', v_cible.role
      );
    end if;
  end if;

  if p_operation = 'delete' then
    delete from public.platform_admins where email = v_cible.email;
    return pg_catalog.jsonb_build_object(
      'outcome', 'deleted',
      'previous_role', v_cible.role
    );
  end if;

  update public.platform_admins
  set role = p_nouveau_role
  where email = v_cible.email;

  return pg_catalog.jsonb_build_object(
    'outcome', 'role_updated',
    'previous_role', v_cible.role,
    'new_role', p_nouveau_role
  );
end;
$$;

revoke all on function public.modifier_registre_admin(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.modifier_registre_admin(text, text, text, text)
  to service_role;

comment on function public.modifier_registre_admin(text, text, text, text) is
  'Mutation atomique du registre MGS : seuls les propriétaires peuvent gérer les comptes; protège les comptes plus anciens, les changements personnels et le dernier propriétaire.';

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

  if v_role is distinct from 'owner'
    and v_role is distinct from 'administrator'
    and v_role is distinct from 'support' then
    raise exception 'Ticket assignment requires an active support administrator.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists platform_admin_lecteur_retirer_attribution_tickets on public.platform_admins;
drop trigger if exists platform_admin_non_support_retirer_attribution_tickets on public.platform_admins;

create or replace function public.retirer_attribution_ticket_lecteur()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role not in ('owner', 'administrator', 'support')
    and old.role is distinct from new.role then
    update public.tickets
       set assigned_to = null
     where assigned_to = new.email;
  end if;
  return new;
end;
$$;

create trigger platform_admin_non_support_retirer_attribution_tickets
  after update of role on public.platform_admins
  for each row
  execute function public.retirer_attribution_ticket_lecteur();

comment on function public.verifier_attribution_ticket() is
  'Une attribution de ticket est réservée aux rôles owner, administrator et support du registre MGS.';
comment on function public.retirer_attribution_ticket_lecteur() is
  'Retire les attributions aux comptes qui perdent la permission de gérer les tickets.';

commit;
