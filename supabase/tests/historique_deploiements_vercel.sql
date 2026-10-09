-- Verifie l'idempotence et l'ordre des evenements Vercel sans conserver de donnees.
begin;

set local role service_role;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_base timestamptz := '2026-10-18 12:00:00+00';
  v_resultat text;
begin
  insert into public.tenants (slug, name)
  values ('verification-webhook-vercel', 'Verification webhook Vercel')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id, vercel_project_id)
  values ('Site webhook de test', v_tenant, 'prj_webhook_test')
  returning id into v_site;

  v_resultat := public.enregistrer_evenement_deploiement_vercel(
    'evt_test_created', v_site, 'prj_webhook_test', 'dpl_test_1',
    'deployment.created', 'production', v_base
  );
  if v_resultat is distinct from 'updated'
    or (select deployment_status from public.sites where id = v_site) is distinct from 'queued' then
    raise exception 'La creation ne marque pas le deploiement en attente.';
  end if;

  v_resultat := public.enregistrer_evenement_deploiement_vercel(
    'evt_test_ready', v_site, 'prj_webhook_test', 'dpl_test_1',
    'deployment.ready', 'production', v_base
  );
  if v_resultat is distinct from 'updated'
    or (select deployment_status from public.sites where id = v_site) is distinct from 'ready' then
    raise exception 'Un evenement terminal au meme instant ne remplace pas l''etat en attente.';
  end if;

  v_resultat := public.enregistrer_evenement_deploiement_vercel(
    'evt_test_created_late', v_site, 'prj_webhook_test', 'dpl_test_1',
    'deployment.created', 'production', v_base - interval '1 second'
  );
  if v_resultat is distinct from 'recorded'
    or (select deployment_status from public.sites where id = v_site) is distinct from 'ready' then
    raise exception 'Un evenement ancien a fait regresser le statut du deploiement.';
  end if;

  v_resultat := public.enregistrer_evenement_deploiement_vercel(
    'evt_test_ready', v_site, 'prj_webhook_test', 'dpl_test_1',
    'deployment.ready', 'production', v_base
  );
  if v_resultat is distinct from 'duplicate' then
    raise exception 'La relecture du meme evenement n''a pas ete dedupliquee.';
  end if;

  begin
    perform public.enregistrer_evenement_deploiement_vercel(
      'evt_test_wrong_project', v_site, 'prj_autre', 'dpl_test_1',
      'deployment.ready', 'production', v_base + interval '1 second'
    );
    raise exception 'Un projet Vercel non associe au site a ete accepte.';
  exception
    when foreign_key_violation then
      null;
  end;
end;
$$;

rollback;
