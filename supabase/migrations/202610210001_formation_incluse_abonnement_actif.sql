-- Une formation est incluse une fois par site pendant un abonnement actif.
--
-- L'ancienne règle liait la première formation au paiement de création du site.
-- Elle ne correspond pas à l'offre vendue : la formation fait partie de
-- l'abonnement, et toute demande suivante reste facturée au tarif configuré.

comment on column public.agency_services.is_site_creation is
  'Prestation qui constitue l''achat de création du site. Son rôle est mémorisé dans la demande ; il ne donne pas à lui seul droit à une formation incluse.';

comment on column public.agency_services.is_training is
  'Formation à la gestion du site : une demande est incluse par site si l''espace a un abonnement actif ; les demandes suivantes restent au tarif configuré.';

comment on column public.agency_requests.site_creation_purchase is
  'Instantané du rôle de prestation à la création de la demande. Cette trace ne détermine pas l''éligibilité à une formation incluse.';

comment on column public.agency_requests.formation_initiale_incluse is
  'Vrai pour l''unique première formation incluse par site sous abonnement actif ; instantané comptable, non modifiable.';

comment on column public.agency_offers.billing_mode is
  'quote = payant sur devis ; fixed_once = prix fixe par demande ; initial_included_then_paid = une formation incluse par site sous abonnement actif, demandes suivantes au tarif configuré.';

comment on index public.agency_formation_initiale_unique_site_idx is
  'Une seule formation incluse par site. Le verrou transactionnel du trigger sérialise les demandes concurrentes avant cette contrainte.';

create or replace function public.agency_demande_appliquer_formation_incluse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site_creation boolean := false;
  v_formation boolean := false;
  v_tenant_id uuid;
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

  select s.tenant_id
    into v_tenant_id
    from public.sites s
   where s.id = new.site_id
     and s.tenant_id = new.tenant_id;

  if not found or not public.tenant_has_active_subscription(v_tenant_id) then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('agency-training-entitlement:' || new.site_id::text, 0)
  );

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

comment on trigger agency_demande_appliquer_formation_incluse on public.agency_requests is
  'À l''insertion, inclut atomiquement une seule formation par site lorsque l''espace a un abonnement actif. Les demandes suivantes restent facturées au tarif configuré.';

create or replace function public.agency_demande_formation_incluse_sans_frais()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.formation_initiale_incluse
     and coalesce(new.quoted_price_cents, 0) <> 0 then
    raise exception 'Formation incluse : cette demande ne peut pas être facturée.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

comment on trigger agency_demande_formation_incluse_sans_frais on public.agency_requests is
  'Empêche un devis ou une mise à jour directe de facturer la première formation incluse d''un site.';
