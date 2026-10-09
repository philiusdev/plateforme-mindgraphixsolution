-- Verifie qu'un ticket de snapshot est prive, expire et consommable une fois.
begin;
set local role service_role;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_nonce uuid := gen_random_uuid();
  v_request uuid := gen_random_uuid();
  v_consumed uuid;
begin
  if has_table_privilege('anon', 'public.site_runner_snapshot_tickets', 'SELECT')
    or has_table_privilege('authenticated', 'public.site_runner_snapshot_tickets', 'DELETE') then
    raise exception 'Le registre de tickets est accessible aux roles clients.';
  end if;

  insert into public.tenants (slug, name)
  values ('verification-runner-' || gen_random_uuid()::text, 'Verification runner')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id)
  values ('Site ticket runner', v_tenant)
  returning id into v_site;

  insert into public.site_runner_snapshot_tickets (nonce, request_id, site_id, branch, expires_at)
  values (
    v_nonce,
    v_request,
    v_site,
    'mgs/development/' || v_site::text || '/verification',
    now() + interval '5 minutes'
  );

  delete from public.site_runner_snapshot_tickets
  where nonce = v_nonce and expires_at > now()
  returning nonce into v_consumed;
  if v_consumed is distinct from v_nonce then
    raise exception 'Le ticket actif ne peut pas etre consomme.';
  end if;

  delete from public.site_runner_snapshot_tickets
  where nonce = v_nonce and expires_at > now()
  returning nonce into v_consumed;
  if found then
    raise exception 'Le meme ticket a pu etre rejoue.';
  end if;
end;
$$;

rollback;
