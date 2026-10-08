-- Statuts de suivi transverses et transfert atomique des demandes vitrine.
--
-- Les statuts de suivi ne remplacent jamais les statuts metier des dossiers.
create table if not exists public.admin_dossier_suivi (
  type_dossier text not null check (type_dossier in (
    'lead', 'ticket', 'site', 'tenant', 'member', 'announcement',
    'agency_request', 'quote', 'contract', 'agency_invoice',
    'billing_invoice', 'subscription', 'offer'
  )),
  cle_dossier text not null check (char_length(cle_dossier) between 1 and 180),
  statut text not null default 'a_faire' check (statut in ('a_faire', 'en_cours', 'termine')),
  modifie_par text not null check (char_length(btrim(modifie_par)) between 1 and 254),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (type_dossier, cle_dossier)
);

create index if not exists admin_dossier_suivi_statut_updated_idx
  on public.admin_dossier_suivi (statut, updated_at desc);

alter table public.admin_dossier_suivi enable row level security;
revoke all on public.admin_dossier_suivi from anon, authenticated;
grant select, insert, update on public.admin_dossier_suivi to service_role;

comment on table public.admin_dossier_suivi is
  'Suivi administratif persistant, distinct du statut metier de chaque dossier. Accessible uniquement par les routes admin via service_role.';

alter table public.agency_requests
  add column if not exists lead_id uuid references public.leads (id) on delete set null;

create unique index if not exists agency_requests_lead_id_unique
  on public.agency_requests (lead_id)
  where lead_id is not null;

comment on column public.agency_requests.lead_id is
  'Demande du formulaire vitrine a l''origine du transfert, pour empecher les doublons et garder la trace du dossier.';

create or replace function public.transferer_lead_vers_agence(
  p_lead_id uuid,
  p_tenant_id uuid,
  p_acteur text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_tenant_id uuid;
  v_request_id uuid;
  v_subject text;
begin
  select * into v_lead
    from public.leads
   where id = p_lead_id
   for update;
  if not found then
    raise exception 'Demande vitrine introuvable.' using errcode = 'no_data_found';
  end if;

  select id into v_tenant_id
    from public.tenants
   where id = p_tenant_id and status = 'active';
  if v_tenant_id is null then
    raise exception 'Choisissez un espace client actif pour l’agence.'
      using errcode = 'check_violation';
  end if;

  select id into v_request_id
    from public.agency_requests
   where lead_id = p_lead_id;
  if found then
    return jsonb_build_object('request_id', v_request_id, 'deja_transferee', true);
  end if;

  v_subject := left('Demande vitrine : ' || btrim(v_lead.name), 160);
  insert into public.agency_requests (
    tenant_id, requester_name, requester_email, requester_phone,
    subject, description, status, lead_id
  ) values (
    p_tenant_id, btrim(v_lead.name), lower(btrim(v_lead.email)), v_lead.phone,
    v_subject, v_lead.message, 'nouvelle', p_lead_id
  ) returning id into v_request_id;

  insert into public.agency_request_events (
    request_id, actor_type, actor_label, event_type, detail
  ) values (
    v_request_id, 'agent', left(btrim(p_acteur), 120), 'note',
    'Demande transférée depuis le formulaire du site vitrine. Référence source : '
      || p_lead_id::text || '.'
  );

  update public.leads
     set status = 'transfere_agence'
   where id = p_lead_id;

  insert into public.admin_dossier_suivi (
    type_dossier, cle_dossier, statut, modifie_par
  ) values (
    'lead', p_lead_id::text, 'termine', left(btrim(p_acteur), 254)
  )
  on conflict (type_dossier, cle_dossier) do update
    set statut = 'termine',
        modifie_par = excluded.modifie_par,
        updated_at = now();

  return jsonb_build_object('request_id', v_request_id, 'deja_transferee', false);
end;
$$;

revoke all on function public.transferer_lead_vers_agence(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.transferer_lead_vers_agence(uuid, uuid, text) to service_role;
