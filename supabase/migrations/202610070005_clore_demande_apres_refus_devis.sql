-- Un devis refuse ferme la demande associee. La remettre en « nouvelle »
-- la faisait reapparaitre dans la file des demandes entrantes.
create or replace function public.agency_devis_decider(
  p_quote_id uuid,
  p_accepte boolean,
  p_signataire text default null,
  p_motif text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_devis public.agency_quotes%rowtype;
  v_demande public.agency_requests%rowtype;
  v_contrat public.agency_contracts%rowtype;
begin
  select * into v_devis from public.agency_quotes where id = p_quote_id for update;
  if not found then
    raise exception 'Devis introuvable.' using errcode = 'no_data_found';
  end if;

  if v_devis.status <> 'envoye' then
    raise exception 'Devis % : decision impossible, il est %.',
      v_devis.number, v_devis.status using errcode = 'check_violation';
  end if;

  if p_accepte then
    if p_signataire is null
       or not (char_length(btrim(p_signataire)) between 1 and 120) then
      raise exception 'Le nom du signataire est obligatoire pour accepter un devis.'
        using errcode = 'check_violation';
    end if;

    update public.agency_quotes
       set status = 'accepte', accepted_at = now(), updated_at = now()
     where id = v_devis.id;

    insert into public.agency_contracts (
      tenant_id, quote_id, request_id, number, signed_by_name
    ) values (
      v_devis.tenant_id, v_devis.id, v_devis.request_id,
      public.agency_contract_number(), btrim(p_signataire)
    ) returning * into v_contrat;

    select * into v_demande from public.agency_requests where id = v_devis.request_id;

    update public.agency_requests
       set status = 'en_cours',
           quoted_price_cents = v_devis.total_cents,
           currency = v_devis.currency,
           due_at = null,
           updated_at = now()
     where id = v_devis.request_id;

    insert into public.agency_request_events (request_id, actor_type, actor_label, event_type, detail)
    values (
      v_devis.request_id, 'client', btrim(p_signataire), 'accepted',
      'Devis ' || v_devis.number || ' accepte, contrat ' || v_contrat.number
        || ' signe, montant ' || (v_devis.total_cents::text) || ' centimes.'
    );
  else
    update public.agency_quotes
       set status = 'refuse',
           declined_at = now(),
           declined_reason = nullif(btrim(coalesce(p_motif, '')), ''),
           updated_at = now()
     where id = v_devis.id;

    update public.agency_requests
       set status = 'refusee', quoted_price_cents = null, updated_at = now()
     where id = v_devis.request_id and status = 'en_attente_client';

    insert into public.agency_request_events (request_id, actor_type, actor_label, event_type, detail)
    values (
      v_devis.request_id, 'client', 'le client', 'declined',
      'Devis ' || v_devis.number || ' refuse'
        || coalesce(' : ' || nullif(btrim(p_motif), ''), '') || '.'
    );
  end if;

  return jsonb_build_object(
    'devis_id', v_devis.id,
    'status', case when p_accepte then 'accepte' else 'refuse' end,
    'contrat_id', case when p_accepte then to_jsonb(v_contrat.id) else null end
  );
end;
$$;
