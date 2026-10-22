-- Verifie le tri de la file et les roles autorises a traiter les tickets.
-- Les lignes et les comptes synthetiques sont annules a la fin.
begin;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_urgent uuid;
  v_high uuid;
  v_normal uuid;
  v_normal_recent uuid;
  v_normal_tie uuid;
  v_low uuid;
  v_resolved uuid;
  v_assigned uuid;
  v_ordre uuid[];
  v_attendu uuid[];
  v_email text;
begin
  insert into public.tenants (slug, name)
  values ('verification-file-support', 'Verification file support')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id)
  values ('Site support de test', v_tenant)
  returning id into v_site;

  insert into public.platform_admins (email, role)
  values
    ('ticket-owner-test@mgs.local', 'owner'),
    ('ticket-administrator-test@mgs.local', 'administrator'),
    ('ticket-support-test@mgs.local', 'support'),
    ('ticket-developer-test@mgs.local', 'developer'),
    ('ticket-accounting-test@mgs.local', 'accounting'),
    ('ticket-reader-test@mgs.local', 'read_only');

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message, priority)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket urgent', 'Test de priorite', 'urgent')
  returning id into v_urgent;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message, priority)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket eleve', 'Test de priorite', 'high')
  returning id into v_high;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket normal', 'Test de priorite')
  returning id into v_normal;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket normal recent', 'Test de priorite')
  returning id into v_normal_recent;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket normal a date egale', 'Test de priorite')
  returning id into v_normal_tie;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message, priority)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket bas', 'Test de priorite', 'low')
  returning id into v_low;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message, priority, status)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket resolu', 'Test de priorite', 'urgent', 'resolu')
  returning id into v_resolved;

  update public.tickets set created_at = '2025-01-01T00:00:00Z' where id = v_urgent;
  update public.tickets set created_at = '2025-02-01T00:00:00Z' where id = v_high;
  update public.tickets set created_at = '2025-01-01T00:00:00Z' where id = v_normal;
  update public.tickets set created_at = '2025-02-01T00:00:00Z' where id = v_normal_recent;
  update public.tickets set created_at = '2025-02-01T00:00:00Z' where id = v_normal_tie;
  update public.tickets set created_at = '2025-03-01T00:00:00Z' where id = v_low;
  update public.tickets set created_at = '2025-04-01T00:00:00Z' where id = v_resolved;

  if (select priority from public.tickets where id = v_normal) is distinct from 'normal' then
    raise exception 'Un nouveau ticket ne recoit pas la priorite normale.';
  end if;

  select array_agg(id order by status_rank, priority_rank, created_at desc, id)
    into v_ordre
    from public.tickets
   where site_id = v_site;
  if v_normal_recent < v_normal_tie then
    v_attendu := array[v_urgent, v_high, v_normal_recent, v_normal_tie, v_normal, v_low, v_resolved];
  else
    v_attendu := array[v_urgent, v_high, v_normal_tie, v_normal_recent, v_normal, v_low, v_resolved];
  end if;
  if v_ordre is distinct from v_attendu then
    raise exception 'La file ne respecte pas statut, priorite et date.';
  end if;

  foreach v_email in array array[
    'ticket-owner-test@mgs.local',
    'ticket-administrator-test@mgs.local',
    'ticket-support-test@mgs.local'
  ] loop
    update public.tickets set assigned_to = v_email where id = v_normal
    returning id into v_assigned;
    if (select assigned_to from public.tickets where id = v_assigned) is distinct from v_email then
      raise exception 'Un role autorise ne peut pas etre assigne.';
    end if;
  end loop;

  foreach v_email in array array[
    'ticket-developer-test@mgs.local',
    'ticket-accounting-test@mgs.local',
    'ticket-reader-test@mgs.local'
  ] loop
    begin
      update public.tickets set assigned_to = v_email where id = v_normal;
      raise exception 'Un role specialise a pu etre assigne.';
    exception
      when check_violation then
        null;
    end;
  end loop;

  update public.tickets
     set assigned_to = 'ticket-support-test@mgs.local'
   where id = v_normal;
  update public.platform_admins
     set role = 'developer'
   where email = 'ticket-support-test@mgs.local';
  if (select assigned_to from public.tickets where id = v_normal) is not null then
    raise exception 'La retrogradation vers developer conserve une attribution.';
  end if;

  begin
    update public.tickets set assigned_to = 'ticket-support-test@mgs.local' where id = v_normal;
    raise exception 'Un compte developer a pu etre affecte a un ticket.';
  exception
    when check_violation then
      null;
  end;

  update public.platform_admins set role = 'support' where email = 'ticket-support-test@mgs.local';
  update public.tickets set assigned_to = 'ticket-support-test@mgs.local' where id = v_normal;
  update public.platform_admins set role = 'accounting' where email = 'ticket-support-test@mgs.local';
  if (select assigned_to from public.tickets where id = v_normal) is not null then
    raise exception 'La retrogradation vers accounting conserve une attribution.';
  end if;

  update public.platform_admins set role = 'support' where email = 'ticket-support-test@mgs.local';
  update public.tickets set assigned_to = 'ticket-support-test@mgs.local' where id = v_normal;
  update public.platform_admins set role = 'read_only' where email = 'ticket-support-test@mgs.local';
  if (select assigned_to from public.tickets where id = v_normal) is not null then
    raise exception 'La retrogradation vers read_only conserve une attribution.';
  end if;

  update public.tickets
     set assigned_to = 'ticket-owner-test@mgs.local'
   where id = v_normal;
  delete from public.platform_admins where email = 'ticket-owner-test@mgs.local';
  if (select assigned_to from public.tickets where id = v_normal) is not null then
    raise exception 'La suppression d''un owner laisse une attribution orpheline.';
  end if;

  begin
    update public.tickets set priority = 'immediate' where id = v_normal;
    raise exception 'Une priorite inconnue a ete acceptee.';
  exception
    when check_violation then
      null;
  end;
end;
$$;

rollback;
