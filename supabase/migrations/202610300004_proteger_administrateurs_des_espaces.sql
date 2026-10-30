-- Serialise les changements de membres afin qu'un espace garde toujours un administrateur.
create or replace function public.modifier_membre_tenant(
  p_tenant_id uuid,
  p_user_id uuid,
  p_operation text,
  p_role text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avant public.tenant_memberships%rowtype;
  v_apres public.tenant_memberships%rowtype;
  v_nombre_admins bigint;
begin
  if p_operation is null or p_operation not in ('upsert', 'delete') then
    return pg_catalog.jsonb_build_object('outcome', 'invalid_operation');
  end if;

  if p_operation = 'upsert' and (p_role is null or p_role not in ('owner', 'admin', 'customer')) then
    return pg_catalog.jsonb_build_object('outcome', 'invalid_role');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.tenant_memberships:' || p_tenant_id::text, 0)
  );

  select * into v_avant
  from public.tenant_memberships
  where tenant_id = p_tenant_id and user_id = p_user_id
  for update;

  if p_operation = 'delete' and not found then
    return pg_catalog.jsonb_build_object('outcome', 'target_missing');
  end if;

  if found and v_avant.role in ('owner', 'admin')
    and (p_operation = 'delete' or p_role = 'customer') then
    select count(*) into v_nombre_admins
    from public.tenant_memberships
    where tenant_id = p_tenant_id and role in ('owner', 'admin');

    if v_nombre_admins <= 1 then
      return pg_catalog.jsonb_build_object(
        'outcome', 'last_admin',
        'previous_role', v_avant.role
      );
    end if;
  end if;

  if p_operation = 'delete' then
    delete from public.tenant_memberships
    where tenant_id = p_tenant_id and user_id = p_user_id;

    return pg_catalog.jsonb_build_object(
      'outcome', 'deleted',
      'previous', pg_catalog.jsonb_build_object(
        'tenant_id', v_avant.tenant_id,
        'user_id', v_avant.user_id,
        'role', v_avant.role
      )
    );
  end if;

  insert into public.tenant_memberships (tenant_id, user_id, role)
  values (p_tenant_id, p_user_id, p_role)
  on conflict (tenant_id, user_id)
  do update set role = excluded.role
  returning * into v_apres;

  return pg_catalog.jsonb_build_object(
    'outcome', 'upserted',
    'previous', case when v_avant.user_id is null then null else pg_catalog.jsonb_build_object(
      'tenant_id', v_avant.tenant_id,
      'user_id', v_avant.user_id,
      'role', v_avant.role
    ) end,
    'current', pg_catalog.jsonb_build_object(
      'tenant_id', v_apres.tenant_id,
      'user_id', v_apres.user_id,
      'role', v_apres.role
    )
  );
end;
$$;

revoke all on function public.modifier_membre_tenant(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.modifier_membre_tenant(uuid, uuid, text, text)
  to service_role;

comment on function public.modifier_membre_tenant(uuid, uuid, text, text) is
  'Mutation atomique des membres d''un espace. Verrouille chaque espace avant de proteger son dernier owner ou admin.';
