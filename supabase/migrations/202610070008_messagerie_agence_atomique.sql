create or replace function public.agency_request_message_send(
  p_request_id uuid,
  p_tenant_id uuid,
  p_site_id uuid,
  p_auteur text,
  p_contenu text
)
returns setof public.agency_request_messages
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_message public.agency_request_messages%rowtype;
begin
  if p_auteur not in ('client', 'agent') then
    raise exception 'Auteur de message invalide.' using errcode = 'check_violation';
  end if;

  if p_contenu is null or char_length(btrim(p_contenu)) not between 1 and 2000 then
    raise exception 'Le message doit contenir entre 1 et 2000 caractères.'
      using errcode = 'check_violation';
  end if;

  if not exists (
    select 1
      from public.agency_requests r
     where r.id = p_request_id
       and r.tenant_id = p_tenant_id
       and r.site_id is not distinct from p_site_id
  ) then
    raise exception 'Demande introuvable.' using errcode = 'no_data_found';
  end if;

  insert into public.agency_request_messages (
    request_id, tenant_id, site_id, auteur, contenu, lu
  ) values (
    p_request_id, p_tenant_id, p_site_id, p_auteur, btrim(p_contenu), false
  )
  returning * into v_message;

  insert into public.agency_request_events (
    request_id, actor_type, actor_label, event_type, detail
  ) values (
    p_request_id,
    p_auteur,
    case when p_auteur = 'client' then 'Client' else 'Agence MGS' end,
    'message',
    case when p_auteur = 'client'
      then 'Le client a envoyé un message.'
      else 'L’agence a envoyé un message.'
    end
  );

  return next v_message;
end;
$$;

comment on function public.agency_request_message_send(uuid, uuid, uuid, text, text) is
  'Enregistre un message et son evenement de suivi dans une transaction. La demande, l''espace et le site doivent correspondre exactement.';

revoke all on function public.agency_request_message_send(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.agency_request_message_send(uuid, uuid, uuid, text, text)
  to service_role;
