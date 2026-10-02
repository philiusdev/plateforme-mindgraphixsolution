begin;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_site_sans_achat uuid;
  v_creation uuid;
  v_formation uuid;
  v_achat uuid;
  v_initiale uuid;
  v_renouvellement uuid;
  v_sans_achat uuid;
begin
  insert into public.tenants (slug, name)
  values ('verification-formation-' || replace(gen_random_uuid()::text, '-', ''), 'Verification formation')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id)
  values ('Site avec achat', v_tenant)
  returning id into v_site;

  insert into public.sites (name, tenant_id)
  values ('Site sans achat', v_tenant)
  returning id into v_site_sans_achat;

  insert into public.agency_services (
    tenant_id, code, title, is_free, price_cents, currency, is_site_creation
  ) values (
    v_tenant, 'creation-site-test', 'Création de site vérification',
    false, 10000000, 'XOF', true
  ) returning id into v_creation;

  insert into public.agency_services (
    tenant_id, code, title, is_free, price_cents, currency, is_training
  ) values (
    v_tenant, 'formation-site-test', 'Formation de gestion vérification',
    false, 500000, 'XOF', true
  ) returning id into v_formation;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email,
    subject, quoted_price_cents
  ) values (
    v_tenant, v_site, v_creation, 'Verification', 'verification@mgs.local',
    'Achat de création', 10000000
  ) returning id into v_achat;

  if not (select site_creation_purchase from public.agency_requests where id = v_achat) then
    raise exception 'La demande de création ne conserve pas son rôle de prestation.';
  end if;

  update public.agency_requests
     set is_paid = true, paid_at = now()
   where id = v_achat;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, v_formation, 'Verification', 'verification@mgs.local',
    'Formation initiale'
  ) returning id into v_initiale;

  if not (select formation_initiale_incluse from public.agency_requests where id = v_initiale)
     or (select quoted_price_cents from public.agency_requests where id = v_initiale) <> 0 then
    raise exception 'La première formation après paiement du site n''est pas incluse.';
  end if;

  begin
    update public.agency_requests
       set quoted_price_cents = 500000
     where id = v_initiale;
    raise exception 'Une formation initiale incluse a reçu un devis payant.';
  exception when check_violation then
    null;
  end;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, v_formation, 'Verification', 'verification@mgs.local',
    'Renouvellement de formation'
  ) returning id into v_renouvellement;

  if (select formation_initiale_incluse from public.agency_requests where id = v_renouvellement) then
    raise exception 'Un second renouvellement a reçu le droit initial.';
  end if;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site_sans_achat, v_formation, 'Verification', 'verification@mgs.local',
    'Formation sans achat'
  ) returning id into v_sans_achat;

  if (select formation_initiale_incluse from public.agency_requests where id = v_sans_achat) then
    raise exception 'Une formation sans achat payé a reçu le droit initial.';
  end if;

  raise notice 'Formation vérifiée : achat payé requis, droit initial unique et renouvellement protégé.';
end $$;

rollback;
