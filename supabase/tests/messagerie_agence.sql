begin;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_request uuid;
  v_message public.agency_request_messages%rowtype;
  v_nombre_messages bigint;
  v_nombre_evenements bigint;
begin
  insert into public.tenants (slug, name)
  values ('verification-messagerie-' || replace(gen_random_uuid()::text, '-', ''), 'Verification messagerie')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id)
  values ('Site de vérification messagerie', v_tenant)
  returning id into v_site;

  insert into public.agency_requests (
    tenant_id, site_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, 'Verification', 'verification@mgs.local', 'Verification messagerie agence'
  ) returning id into v_request;

  select * into v_message
  from public.agency_request_message_send(
    v_request, v_tenant, v_site, 'client', 'Message de test'
  );

  if v_message.id is null or v_message.auteur <> 'client' or v_message.contenu <> 'Message de test' then
    raise exception 'Le message n''a pas été renvoyé après son enregistrement.';
  end if;

  if not exists (
    select 1
    from public.agency_request_events
    where request_id = v_request
      and event_type = 'message'
      and actor_type = 'client'
  ) then
    raise exception 'L''événement de suivi du message manque.';
  end if;

  select count(*) into v_nombre_messages
  from public.agency_request_messages where request_id = v_request;
  select count(*) into v_nombre_evenements
  from public.agency_request_events where request_id = v_request and event_type = 'message';

  begin
    perform public.agency_request_message_send(
      v_request, gen_random_uuid(), v_site, 'client', 'Portée invalide'
    );
    raise exception 'La fonction accepte une portée différente de la demande.';
  exception when no_data_found then
    null;
  end;

  if (select count(*) from public.agency_request_messages where request_id = v_request) <> v_nombre_messages
     or (select count(*) from public.agency_request_events where request_id = v_request and event_type = 'message') <> v_nombre_evenements then
    raise exception 'Une requête hors portée a laissé des écritures.';
  end if;

  raise notice 'Messagerie agence vérifiée : écriture atomique, suivi et validation de portée.';
end $$;

rollback;
