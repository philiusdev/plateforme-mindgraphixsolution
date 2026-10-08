-- Vérifie le transfert atomique d'une demande vitrine et ses états persistants.
-- Tout est annulé à la fin : aucune donnée de test ne reste dans la base.
begin;

do $$
declare
  v_tenant uuid;
  v_lead uuid;
  v_request uuid;
  v_second_request uuid;
  v_resultat jsonb;
begin
  insert into public.tenants (slug, name)
  values ('verification-transfert-lead', 'Vérification transfert')
  returning id into v_tenant;

  insert into public.leads (name, email, phone, message, status)
  values ('Client vérification', 'verification-transfert@mgs.local', '+22670000000', 'Besoin de créer un site vitrine.', 'nouveau')
  returning id into v_lead;

  v_resultat := public.transferer_lead_vers_agence(v_lead, v_tenant, 'verification@mgs.local');
  v_request := (v_resultat ->> 'request_id')::uuid;

  if v_request is null then
    raise exception 'Le transfert ne renvoie pas la demande agence créée.';
  end if;
  if (select lead_id from public.agency_requests where id = v_request) <> v_lead then
    raise exception 'La demande agence ne conserve pas le lien vers le lead source.';
  end if;
  if (select requester_email from public.agency_requests where id = v_request) <> 'verification-transfert@mgs.local' then
    raise exception 'Le courriel du client n''a pas été transféré.';
  end if;
  if (select status from public.leads where id = v_lead) <> 'transfere_agence' then
    raise exception 'Le lead source n''est pas marqué comme transféré à l’agence.';
  end if;
  if (select statut from public.admin_dossier_suivi where type_dossier = 'lead' and cle_dossier = v_lead::text) <> 'termine' then
    raise exception 'Le transfert terminé n''est pas enregistré dans le suivi.';
  end if;
  if not exists (
    select 1 from public.agency_request_events
     where request_id = v_request and detail like '%formulaire du site vitrine%'
  ) then
    raise exception 'L''historique agence ne mentionne pas le transfert.';
  end if;

  v_resultat := public.transferer_lead_vers_agence(v_lead, v_tenant, 'verification@mgs.local');
  v_second_request := (v_resultat ->> 'request_id')::uuid;
  if v_second_request <> v_request or (v_resultat ->> 'deja_transferee')::boolean is not true then
    raise exception 'Un transfert répété a créé un doublon ou renvoyé un état incorrect.';
  end if;
end;
$$;

rollback;
