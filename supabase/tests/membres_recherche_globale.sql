-- Verifie la recherche serveur du registre sans ecrire dans la base.
begin;

do $$
begin
  if has_function_privilege(
    'anon',
    'public.rechercher_membres_tenant_admin(uuid,text,integer,integer)',
    'EXECUTE'
  ) or has_function_privilege(
    'authenticated',
    'public.rechercher_membres_tenant_admin(uuid,text,integer,integer)',
    'EXECUTE'
  ) then
    raise exception 'La RPC de recherche des membres est accessible aux roles clients.';
  end if;
  if not has_function_privilege(
    'service_role',
    'public.rechercher_membres_tenant_admin(uuid,text,integer,integer)',
    'EXECUTE'
  ) then
    raise exception 'La RPC de recherche des membres est inaccessible au serveur.';
  end if;
end;
$$;

select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_tenant uuid;
  v_user uuid;
  v_email text;
  v_role text;
  v_terme text;
  v_page jsonb;
  v_vide jsonb;
begin
  select membership.tenant_id, membership.user_id, account.email, membership.role
    into v_tenant, v_user, v_email, v_role
    from public.tenant_memberships membership
    join auth.users account on account.id = membership.user_id
   where account.email is not null
   order by membership.tenant_id, membership.role, membership.created_at, membership.user_id
   limit 1;

  if v_tenant is null or v_user is null or v_email is null then
    raise exception 'Aucune appartenance avec adresse e-mail ne permet de vérifier la recherche.';
  end if;

  v_terme := left(v_email, greatest(1, length(v_email) - 1));
  v_page := public.rechercher_membres_tenant_admin(v_tenant, v_terme, 1, 1);
  if (v_page #>> '{pagination,total}')::integer < 1
    or (v_page #>> '{pagination,page}')::integer <> 1
    or (v_page #>> '{pagination,taille}')::integer <> 1
    or jsonb_array_length(v_page -> 'membres') <> 1
    or v_page #>> '{membres,0,user_id}' <> v_user::text
  then
    raise exception 'La recherche par adresse ne renvoie pas le membre attendu ou viole la pagination.';
  end if;

  v_terme := case v_role
    when 'owner' then 'Propriétaire de l’espace'
    when 'admin' then 'Administrateur de l’espace'
    when 'customer' then 'Client'
    else 'Droit non lu'
  end;
  v_page := public.rechercher_membres_tenant_admin(v_tenant, v_terme, 1, 100);
  if not exists (
    select 1
      from jsonb_array_elements(v_page -> 'membres') membre
     where membre ->> 'user_id' = v_user::text
       and membre ->> 'email' = v_email
  ) then
    raise exception 'La recherche par libelle de droit ne renvoie pas le membre attendu.';
  end if;

  v_vide := public.rechercher_membres_tenant_admin(
    v_tenant,
    '__aucune_correspondance_7c9f3b__',
    1,
    20
  );
  if (v_vide #>> '{pagination,total}')::integer <> 0
    or (v_vide #>> '{pagination,pages}')::integer <> 1
    or jsonb_array_length(v_vide -> 'membres') <> 0
  then
    raise exception 'La recherche sans résultat renvoie une pagination ou une liste invalide.';
  end if;

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin
    perform public.rechercher_membres_tenant_admin(v_tenant, '', 1, 20);
    raise exception 'Une session authentifiee non privilegiee a execute la recherche.';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$$;

rollback;
