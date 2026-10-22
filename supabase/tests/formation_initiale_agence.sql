begin;

do $$
declare
  v_tenant uuid;
  v_tenant_sans_abonnement uuid;
  v_site uuid;
  v_second_site uuid;
  v_site_sans_abonnement uuid;
  v_plan uuid;
  v_code_plan text;
  v_code_service text;
  v_formation uuid;
  v_initiale uuid;
  v_renouvellement uuid;
  v_sans_abonnement uuid;
  v_autre_site uuid;
begin
  insert into public.tenants (slug, name)
  values ('verification-formation-' || replace(gen_random_uuid()::text, '-', ''), 'Verification formation')
  returning id into v_tenant;

  insert into public.tenants (slug, name)
  values ('verification-formation-sans-abonnement-' || replace(gen_random_uuid()::text, '-', ''), 'Verification sans abonnement')
  returning id into v_tenant_sans_abonnement;

  insert into public.sites (name, tenant_id)
  values ('Site avec abonnement', v_tenant)
  returning id into v_site;

  insert into public.sites (name, tenant_id)
  values ('Second site avec abonnement', v_tenant)
  returning id into v_second_site;

  insert into public.sites (name, tenant_id)
  values ('Site sans abonnement', v_tenant_sans_abonnement)
  returning id into v_site_sans_abonnement;

  v_code_plan := 'verification-formation-' || replace(gen_random_uuid()::text, '-', '');
  insert into public.billing_plans (code, name, price_cents, currency, billing_interval)
  values (v_code_plan, 'Formule de vérification', 250000, 'XOF', 'month')
  returning id into v_plan;

  insert into public.billing_subscriptions (
    tenant_id, plan_id, status, provider, current_period_start, current_period_end
  ) values (
    v_tenant, v_plan, 'active', 'none', now(), now() + interval '1 month'
  );

  v_code_service := 'formation-test-' || replace(gen_random_uuid()::text, '-', '');
  insert into public.agency_services (
    code, title, is_free, price_cents, currency, is_training
  ) values (
    v_code_service, 'Formation de gestion vérification',
    false, 500000, 'XOF', true
  ) returning id into v_formation;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_site, v_formation, 'Verification', 'verification@mgs.local',
    'Formation incluse sous abonnement'
  ) returning id into v_initiale;

  if not (select formation_initiale_incluse from public.agency_requests where id = v_initiale)
     or (select quoted_price_cents from public.agency_requests where id = v_initiale) <> 0 then
    raise exception 'La première formation d''un site avec abonnement actif n''est pas incluse.';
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

  if (select formation_initiale_incluse from public.agency_requests where id = v_renouvellement)
     or (select quoted_price_cents from public.agency_requests where id = v_renouvellement) is not null then
    raise exception 'Une demande de renouvellement a reçu le droit initial ou un prix gratuit.';
  end if;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant, v_second_site, v_formation, 'Verification', 'verification@mgs.local',
    'Formation incluse sur un second site'
  ) returning id into v_autre_site;

  if not (select formation_initiale_incluse from public.agency_requests where id = v_autre_site)
     or (select quoted_price_cents from public.agency_requests where id = v_autre_site) <> 0 then
    raise exception 'Un second site avec abonnement actif n''a pas reçu son droit de formation.';
  end if;

  insert into public.agency_requests (
    tenant_id, site_id, service_id, requester_name, requester_email, subject
  ) values (
    v_tenant_sans_abonnement, v_site_sans_abonnement, v_formation, 'Verification', 'verification@mgs.local',
    'Formation sans abonnement'
  ) returning id into v_sans_abonnement;

  if (select formation_initiale_incluse from public.agency_requests where id = v_sans_abonnement) then
    raise exception 'Une formation sans abonnement actif a reçu le droit initial.';
  end if;

  raise notice 'Formation vérifiée : une demande incluse par site sous abonnement actif ; renouvellements payants.';
end $$;

rollback;
