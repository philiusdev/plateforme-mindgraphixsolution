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
  v_role text;
  v_superadmins bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('public.platform_admins.mutation', 0)
  );

  select * into v_acteur
  from public.platform_admins
  where email = lower(trim(p_acteur_email))
  for update;

  if not found or v_acteur.role <> 'superadmin' then
    return pg_catalog.jsonb_build_object('outcome', 'actor_not_superadmin');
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
    if p_nouveau_role is null or p_nouveau_role not in ('lecture', 'admin', 'superadmin') then
      return pg_catalog.jsonb_build_object('outcome', 'invalid_role');
    end if;
    if v_cible.role = p_nouveau_role then
      return pg_catalog.jsonb_build_object(
        'outcome', 'unchanged',
        'previous_role', v_cible.role,
        'new_role', v_cible.role
      );
    end if;
    if
      case p_nouveau_role
        when 'lecture' then 1
        when 'admin' then 2
        when 'superadmin' then 3
        else 0
      end
      >=
      case v_cible.role
        when 'lecture' then 1
        when 'admin' then 2
        when 'superadmin' then 3
        else 0
      end
    then
      return pg_catalog.jsonb_build_object('outcome', 'invalid_role');
    end if;
  end if;

  if v_cible.role = 'superadmin'
    and (p_operation = 'delete' or p_nouveau_role <> 'superadmin') then
    select count(*) into v_superadmins
    from public.platform_admins
    where role = 'superadmin';
    if v_superadmins <= 1 then
      return pg_catalog.jsonb_build_object(
        'outcome', 'last_superadmin',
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

  v_role := p_nouveau_role;
  update public.platform_admins
  set role = v_role
  where email = v_cible.email;

  return pg_catalog.jsonb_build_object(
    'outcome', 'role_updated',
    'previous_role', v_cible.role,
    'new_role', v_role
  );
end;
$$;

revoke all on function public.modifier_registre_admin(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.modifier_registre_admin(text, text, text, text)
  to service_role;

comment on function public.modifier_registre_admin(text, text, text, text) is
  'Mutation atomique du registre admin : un superadmin ne peut modifier ou retirer un compte inscrit avant lui; protège aussi le dernier superadmin contre les courses concurrentes.';
