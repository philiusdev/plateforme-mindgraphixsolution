-- Verifie la file priorisee et le cycle de vie de l'attribution.
-- Les lignes et le compte synthetiques sont annules a la fin.
begin;

do $$
declare
  v_tenant uuid;
  v_site uuid;
  v_normal uuid;
  v_urgent uuid;
  v_resolved uuid;
  v_assigned uuid;
begin
  insert into public.tenants (slug, name)
  values ('verification-file-support', 'Vérification file support')
  returning id into v_tenant;

  insert into public.sites (name, tenant_id)
  values ('Site support de test', v_tenant)
  returning id into v_site;

  insert into public.platform_admins (email, role)
  values ('support-priority-test@mgs.local', 'admin');

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket normal', 'Test de priorité')
  returning id into v_normal;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message, priority)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket urgent', 'Test de priorité', 'urgent')
  returning id into v_urgent;

  insert into public.tickets (site_id, requester_name, requester_email, category, subject, message, priority, status)
  values (v_site, 'Test', 'test@mgs.local', 'technique', 'Ticket résolu', 'Test de priorité', 'urgent', 'resolu')
  returning id into v_resolved;

  update public.tickets
     set assigned_to = 'support-priority-test@mgs.local'
   where id = v_normal
  returning id into v_assigned;

  if (select priority from public.tickets where id = v_normal) is distinct from 'normal' then
    raise exception 'Un nouveau ticket ne reçoit pas la priorité normale.';
  end if;
  if (select assigned_to from public.tickets where id = v_assigned) is distinct from 'support-priority-test@mgs.local' then
    raise exception 'L''attribution du ticket n''a pas été enregistrée.';
  end if;
  if not exists (
    select 1
    from public.tickets
    where id = v_urgent and priority_rank < (select priority_rank from public.tickets where id = v_normal)
  ) then
    raise exception 'La priorité urgente ne remonte pas avant la priorité normale.';
  end if;
  if (select status_rank from public.tickets where id = v_resolved)
    <= (select status_rank from public.tickets where id = v_urgent) then
    raise exception 'Un ticket resolu remonte avant un ticket a traiter.';
  end if;

  update public.platform_admins
     set role = 'lecture'
   where email = 'support-priority-test@mgs.local';
  if (select assigned_to from public.tickets where id = v_assigned) is not null then
    raise exception 'La retrogradation d''un administrateur conserve une attribution inutilisable.';
  end if;

  begin
    update public.tickets
       set assigned_to = 'support-priority-test@mgs.local'
     where id = v_assigned;
    raise exception 'Un compte en lecture seule a pu etre affecte a un ticket.';
  exception
    when check_violation then
      null;
  end;

  update public.platform_admins
     set role = 'admin'
   where email = 'support-priority-test@mgs.local';
  update public.tickets
     set assigned_to = 'support-priority-test@mgs.local'
   where id = v_assigned;
  delete from public.platform_admins where email = 'support-priority-test@mgs.local';
  if (select assigned_to from public.tickets where id = v_assigned) is not null then
    raise exception 'La suppression d''un administrateur laisse une attribution orpheline.';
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
