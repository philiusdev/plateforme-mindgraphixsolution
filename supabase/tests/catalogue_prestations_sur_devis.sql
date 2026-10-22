begin;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_plan uuid;
  v_formation uuid;
  v_first_request uuid;
  v_second_request uuid;
  v_quote_service uuid;
  v_quote_request uuid;
  v_code_plan text := 'test-catalogue-' || replace(gen_random_uuid()::text, '-', '');
  v_code_service text := 'test-devis-' || replace(gen_random_uuid()::text, '-', '');
begin
  if not exists (
    select 1 from public.agency_services
     where code = 'formation-gestion-site'
       and tenant_id is null
       and is_active
       and is_training
       and not is_free
       and price_cents is null
  ) then
    raise exception 'La formation commune doit etre incluse sous abonnement et configurable sur devis.';
  end if;

  if (
    select count(*)
      from public.agency_services
     where code in ('flyers-affiches-boutique', 'application-mobile-boutique')
       and tenant_id is null
       and is_active
       and not is_free
       and price_cents is null
  ) <> 2 then
    raise exception 'Flyers et application doivent etre proposes sur devis dans le catalogue commun.';
  end if;

  if not exists (
    select 1 from public.agency_offers
     where title = 'Formation à la gestion de votre site'
       and billing_mode = 'initial_included_then_paid'
       and price_cents is null
       and active
  ) or (
    select count(*)
      from public.agency_offers
     where title in (
       'Flyers et affiches pour votre boutique',
       'Application mobile pour votre boutique'
     )
       and billing_mode = 'quote'
       and price_cents is null
       and active
  ) <> 2 then
    raise exception 'Les offres marketing doivent correspondre aux prestations formelles.';
  end if;

  insert into public.tenants (slug, name)
  values ('test-catalogue-' || replace(gen_random_uuid()::text, '-', ''), 'Test catalogue devis')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id)
  values ('Site test catalogue', v_tenant)
  returning id into v_site;

  insert into public.billing_plans (code, name, price_cents, currency, billing_interval)
  values (v_code_plan, 'Formule test catalogue', 250000, 'XOF', 'month')
  returning id into v_plan;

  insert into public.billing_subscriptions (
    tenant_id, plan_id, status, provider, current_period_start, current_period_end
  ) values (
    v_tenant, v_plan, 'active', 'none', now(), now() + interval '1 month'
  );

  select id into v_formation
    from public.agency_services
   where code = 'formation-gestion-site'
     and tenant_id is null;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, v_formation, 'Test catalogue', 'catalogue-test@mgs.local',
    'Formation incluse'
  ) returning id into v_first_request;

  if (
    select formation_initiale_incluse
           and quoted_price_cents = 0
      from public.agency_requests
     where id = v_first_request
  ) is distinct from true then
    raise exception 'La premiere formation sous abonnement doit rester incluse malgre le tarif sur devis.';
  end if;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, v_formation, 'Test catalogue', 'catalogue-test@mgs.local',
    'Renouvellement de formation'
  ) returning id into v_second_request;

  if (
    select formation_initiale_incluse
           or quoted_price_cents is not null
      from public.agency_requests
     where id = v_second_request
  ) then
    raise exception 'Le renouvellement doit etre payant et laisser le devis a chiffrer.';
  end if;

  insert into public.agency_services (
    code, title, description, price_cents, currency, is_free
  ) values (
    v_code_service, 'Service test sur devis', 'Service de test sur devis.',
    null, 'XOF', false
  ) returning id into v_quote_service;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, v_quote_service, 'Test catalogue', 'catalogue-test@mgs.local',
    'Demande de devis'
  ) returning id into v_quote_request;

  if (
    select quoted_price_cents is not null or is_paid
      from public.agency_requests
     where id = v_quote_request
  ) then
    raise exception 'Un service payant sur devis ne doit pas etre traite comme gratuit ou deja paye.';
  end if;

  raise notice 'Catalogue verifie : formation incluse puis sur devis, services payants sur devis non gratuits.';
end $$;

rollback;
