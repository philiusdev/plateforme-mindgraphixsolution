-- Droit de formation initiale, rattache au site achete et a son paiement.
--
-- L'agence configure dans agency_services la prestation de creation du site
-- et la prestation de formation. Une formation est incluse une seule fois,
-- apres le paiement effectif d'une creation pour le meme site. Les renouvellements
-- restent des demandes payantes au tarif de la prestation.

alter table public.agency_services
  add column if not exists is_site_creation boolean not null default false,
  add column if not exists is_training boolean not null default false;

alter table public.agency_services
  add constraint agency_service_training_type_coherent check (
    not (is_site_creation and is_training)
    and (not is_site_creation or (not is_free and price_cents > 0))
    and (not is_training or (
      not is_free and price_cents > 0 and billing_plan_id is null
    ))
  );

comment on column public.agency_services.is_site_creation is
  'Prestation qui constitue l''achat de création du site. Son paiement effectif ouvre le droit à une formation initiale sur le même site.';
comment on column public.agency_services.is_training is
  'Formation à la gestion du site : tarif catalogue pour les renouvellements ; une première demande peut être incluse après l''achat payé du même site.';

alter table public.agency_requests
  add column if not exists site_creation_purchase boolean not null default false,
  add column if not exists formation_initiale_incluse boolean not null default false;

comment on column public.agency_requests.site_creation_purchase is
  'Instantané du rôle de prestation à la création de la demande. Le paiement effectif de cette demande ouvre le droit de formation du même site.';
comment on column public.agency_requests.formation_initiale_incluse is
  'Vrai pour l''unique formation offerte après achat payé de ce site ; instantané comptable, non modifiable.';

create unique index agency_formation_initiale_unique_site_idx
  on public.agency_requests (site_id)
  where formation_initiale_incluse and site_id is not null;

comment on index public.agency_formation_initiale_unique_site_idx is
  'Un seul droit de formation initiale gratuite par site. Le verrou transactionnel du trigger sérialise les demandes concurrentes avant cette contrainte.';

create or replace function public.agency_demande_appliquer_formation_incluse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site_creation boolean := false;
  v_formation boolean := false;
  v_achat_paye boolean := false;
  v_droit_deja_utilise boolean := false;
begin
  if tg_op = 'UPDATE' then
    if new.site_creation_purchase is distinct from old.site_creation_purchase
       or new.formation_initiale_incluse is distinct from old.formation_initiale_incluse then
      raise exception 'Droit de formation : les traces d''éligibilité sont immuables.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if new.service_id is null then
    return new;
  end if;

  select s.is_site_creation, s.is_training
    into v_site_creation, v_formation
    from public.agency_services s
   where s.id = new.service_id;

  if not found then
    return new;
  end if;

  new.site_creation_purchase := coalesce(v_site_creation, false);
  new.formation_initiale_incluse := false;

  if not coalesce(v_formation, false) or new.site_id is null then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('agency-training-entitlement:' || new.site_id::text, 0)
  );

  select exists (
    select 1
      from public.agency_requests r
      left join public.agency_services s on s.id = r.service_id
     where r.site_id = new.site_id
       and r.is_paid
       and coalesce(r.quoted_price_cents, 0) > 0
       and (r.site_creation_purchase or coalesce(s.is_site_creation, false))
  ) into v_achat_paye;

  if not v_achat_paye then
    return new;
  end if;

  select exists (
    select 1
      from public.agency_requests r
     where r.site_id = new.site_id
       and r.formation_initiale_incluse
  ) into v_droit_deja_utilise;

  if not v_droit_deja_utilise then
    new.formation_initiale_incluse := true;
    new.quoted_price_cents := 0;
    new.due_at := null;
    new.is_paid := false;
    new.paid_at := null;
  end if;

  return new;
end;
$$;

revoke all on function public.agency_demande_appliquer_formation_incluse() from public, anon, authenticated;

drop trigger if exists agency_demande_appliquer_formation_incluse on public.agency_requests;
create trigger agency_demande_appliquer_formation_incluse
  before insert or update of site_creation_purchase, formation_initiale_incluse
  on public.agency_requests
  for each row execute function public.agency_demande_appliquer_formation_incluse();

comment on trigger agency_demande_appliquer_formation_incluse on public.agency_requests is
  'À l''insertion, mémorise le type de prestation et attribue atomiquement une seule formation initiale par site, uniquement après paiement d''une création du même site. Les renouvellements restent au tarif configuré.';

create or replace function public.agency_demande_formation_incluse_sans_frais()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.formation_initiale_incluse
     and coalesce(new.quoted_price_cents, 0) <> 0 then
    raise exception 'Formation initiale : cette demande est incluse et ne peut pas être facturée.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.agency_demande_formation_incluse_sans_frais() from public, anon, authenticated;

drop trigger if exists agency_demande_formation_incluse_sans_frais on public.agency_requests;
create trigger agency_demande_formation_incluse_sans_frais
  before update of quoted_price_cents
  on public.agency_requests
  for each row execute function public.agency_demande_formation_incluse_sans_frais();

comment on trigger agency_demande_formation_incluse_sans_frais on public.agency_requests is
  'Empêche un devis ou une mise à jour directe de facturer le droit unique de formation initiale.';
