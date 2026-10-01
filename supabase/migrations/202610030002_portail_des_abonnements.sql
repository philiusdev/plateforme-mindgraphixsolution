-- Souscription cote espace client et activation liee au reglement.
--
-- `billing_subscriptions` ne porte qu'une ligne par espace. Jusqu'ici, seul un
-- administrateur pouvait l'ecrire : les sites pouvaient afficher les factures,
-- mais aucun client ne pouvait choisir un forfait. Cette fonction est le seul
-- point d'entree du portail client. Elle prend le tenant resolu par la cle du
-- site, jamais un identifiant fourni par le navigateur, verrouille ce tenant,
-- et cree l'abonnement et sa facture dans une transaction.
--
-- Un forfait payant commence en `incomplete`. Il ne devient actif que lorsque
-- sa facture liee passe en `paid`. Une souscription `past_due` reprend aussi
-- apres le reglement de sa derniere facture impayee. Le declencheur ci-dessous
-- fait cette mise a jour dans la meme transaction que le reglement, qu'il
-- vienne du webhook signe ou d'une regularisation explicitement faite par un
-- administrateur.

create index if not exists billing_invoices_subscription_periode_ouverte_idx
  on public.billing_invoices (subscription_id, plan_id, period_start, period_end)
  where status in ('open', 'uncollectible');

comment on index public.billing_invoices_subscription_periode_ouverte_idx is
  'Retrouve la facture encore payable du forfait et de la periode d''une souscription, pour rendre POST /api/v1/billing/abonnement idempotent.';

create or replace function public.demarrer_abonnement(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_jours_echeance integer default 15
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_plan public.billing_plans%rowtype;
  v_abonnement public.billing_subscriptions%rowtype;
  v_facture public.billing_invoices%rowtype;
  v_debut timestamptz;
  v_fin timestamptz;
  v_statut text;
  v_facture_id uuid;
  v_nombre_facture text;
  v_essai integer;
begin
  if p_tenant_id is null or p_plan_id is null then
    raise exception 'Souscription : espace ou forfait manquant.' using errcode = '22023';
  end if;
  if p_jours_echeance is null or p_jours_echeance < 0 or p_jours_echeance > 90 then
    raise exception 'Souscription : delai de reglement invalide.' using errcode = '22023';
  end if;

  -- Les deux appels concurrents d'un meme site lisent le meme resultat final.
  -- Le verrou est par tenant : les autres espaces continuent en parallele.
  perform pg_advisory_xact_lock(
    hashtextextended('public.billing_subscriptions.demarrer:' || p_tenant_id::text, 0)
  );

  select * into v_plan
    from public.billing_plans
     where id = p_plan_id
     for share;
  if not found then
    return jsonb_build_object('resultat', 'forfait_indisponible');
  end if;

  select * into v_abonnement
    from public.billing_subscriptions
   where tenant_id = p_tenant_id
     for update;

  if found and v_abonnement.status <> 'canceled' then
    if v_abonnement.plan_id <> p_plan_id then
      return jsonb_build_object(
        'resultat', 'abonnement_existant',
        'statut', v_abonnement.status,
        'plan_id', v_abonnement.plan_id
      );
    end if;

    -- Meme forfait : un rejeu ne cree jamais une deuxieme facture. Pour un
    -- abonnement payant incomplet, on renvoie sa facture ouverte; pour les
    -- autres statuts, le client voit l'etat qui existe deja.
    if v_abonnement.status = 'incomplete' then
      select * into v_facture
        from public.billing_invoices
       where subscription_id = v_abonnement.id
         and plan_id = v_abonnement.plan_id
         and period_start = (v_abonnement.current_period_start at time zone 'UTC')::date
         and period_end = (v_abonnement.current_period_end at time zone 'UTC')::date
         and status in ('open', 'uncollectible')
       order by issued_at desc, id desc
       limit 1
       for update;

      if not found then
        v_facture_id := null;
        v_nombre_facture := null;
        select (public.creer_facture(
          p_tenant_id,
          p_plan_id,
          (v_abonnement.current_period_start at time zone 'UTC')::date,
          (v_abonnement.current_period_end at time zone 'UTC')::date,
          p_jours_echeance,
          null
        ) ->> 'id')::uuid into v_facture_id;
        select * into v_facture from public.billing_invoices where id = v_facture_id;
      end if;
      v_facture_id := v_facture.id;
    else
      v_facture_id := null;
    end if;

    return jsonb_build_object(
      'resultat', 'existant',
      'abonnement_id', v_abonnement.id,
      'statut', v_abonnement.status,
      'prestataire', v_abonnement.provider,
      'debut', v_abonnement.current_period_start,
      'fin', v_abonnement.current_period_end,
      'resiliation_programmee', v_abonnement.cancel_at_period_end,
      'facture_id', v_facture_id,
      'forfait', jsonb_build_object(
        'id', v_plan.id,
        'code', v_plan.code,
        'nom', v_plan.name,
        'description', v_plan.description,
        'prix_centimes', v_plan.price_cents,
        'devise', v_plan.currency,
        'periode', v_plan.billing_interval,
        'caracteristiques', v_plan.features,
        'jours_essai', v_plan.trial_days
      )
    );
  end if;

  if not v_plan.is_active then
    return jsonb_build_object('resultat', 'forfait_indisponible');
  end if;

  -- Une resouscription apres annulation ne doit pas laisser une ancienne
  -- facture impayee invisible derriere un nouvel abonnement.
  if found and v_abonnement.status = 'canceled' and exists (
    select 1
      from public.billing_invoices i
     where i.tenant_id = p_tenant_id
       and i.status in ('open', 'uncollectible')
  ) then
    return jsonb_build_object('resultat', 'facture_impayee');
  end if;

  v_debut := now();
  v_essai := case when v_plan.price_cents > 0 then v_plan.trial_days else 0 end;
  if v_essai > 0 then
    v_statut := 'trialing';
    v_fin := v_debut + make_interval(days => v_essai);
  elsif v_plan.price_cents = 0 then
    v_statut := 'active';
    v_fin := case when v_plan.billing_interval = 'year'
      then v_debut + interval '1 year'
      else v_debut + interval '1 month'
    end;
  else
    v_statut := 'incomplete';
    v_fin := case when v_plan.billing_interval = 'year'
      then v_debut + interval '1 year'
      else v_debut + interval '1 month'
    end;
  end if;

  if v_abonnement.id is null then
    insert into public.billing_subscriptions (
      tenant_id, plan_id, status, provider, current_period_start, current_period_end,
      cancel_at_period_end, canceled_at
    ) values (
      p_tenant_id, p_plan_id, v_statut, 'none', v_debut, v_fin, false, null
    ) returning * into v_abonnement;
  else
    update public.billing_subscriptions
       set plan_id = p_plan_id,
           status = v_statut,
           provider = 'none',
           current_period_start = v_debut,
           current_period_end = v_fin,
           cancel_at_period_end = false,
           canceled_at = null,
           updated_at = now()
     where id = v_abonnement.id
     returning * into v_abonnement;
  end if;

  if v_statut = 'incomplete' then
    select (public.creer_facture(
      p_tenant_id,
      p_plan_id,
      (v_debut at time zone 'UTC')::date,
      (v_fin at time zone 'UTC')::date,
      p_jours_echeance,
      null
    ) ->> 'id')::uuid into v_facture_id;
    select number into v_nombre_facture
      from public.billing_invoices
     where id = v_facture_id;
  else
    v_facture_id := null;
    v_nombre_facture := null;
  end if;

  return jsonb_build_object(
    'resultat', 'cree',
    'abonnement_id', v_abonnement.id,
    'statut', v_abonnement.status,
    'prestataire', v_abonnement.provider,
    'debut', v_abonnement.current_period_start,
    'fin', v_abonnement.current_period_end,
    'resiliation_programmee', v_abonnement.cancel_at_period_end,
    'facture_id', v_facture_id,
    'numero_facture', v_nombre_facture,
    'forfait', jsonb_build_object(
      'id', v_plan.id,
      'code', v_plan.code,
      'nom', v_plan.name,
      'description', v_plan.description,
      'prix_centimes', v_plan.price_cents,
      'devise', v_plan.currency,
      'periode', v_plan.billing_interval,
      'caracteristiques', v_plan.features,
      'jours_essai', v_plan.trial_days
    )
  );
end;
$$;

comment on function public.demarrer_abonnement(uuid, uuid, integer) is
  'Demarre ou reprend le forfait actif demande par un site. Tenant et forfait sont verrouilles dans une transaction; les retries sur le meme forfait rendent le meme abonnement et la meme facture. Un autre forfait ne remplace jamais un abonnement en cours. Un forfait payant reste incomplete jusqu''au paiement de la facture.';

revoke all on function public.demarrer_abonnement(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.demarrer_abonnement(uuid, uuid, integer)
  to service_role;

create or replace function public.activer_abonnement_apres_reglement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is distinct from 'paid' and new.status = 'paid'
     and new.subscription_id is not null
     and new.plan_id is not null
     and new.period_start is not null
     and new.period_end is not null then
    update public.billing_subscriptions s
       set status = 'active',
           updated_at = now()
     where s.id = new.subscription_id
       and s.tenant_id = new.tenant_id
       and s.plan_id = new.plan_id
       and (
         (
           s.status = 'incomplete'
           and (s.current_period_start at time zone 'UTC')::date = new.period_start
           and (s.current_period_end at time zone 'UTC')::date = new.period_end
         )
         or s.status = 'past_due'
       )
       and not exists (
         select 1
           from public.billing_invoices i
          where i.tenant_id = s.tenant_id
            and i.status in ('open', 'uncollectible')
       );
  end if;
  return new;
end;
$$;

comment on function public.activer_abonnement_apres_reglement() is
  'Active la souscription incomplete uniquement si tenant, forfait et periode correspondent a la facture reglee; reprend une souscription en retard seulement apres le reglement d''une de ses factures liees et si le tenant ne porte plus aucune facture impayee.';

revoke all on function public.activer_abonnement_apres_reglement()
  from public, anon, authenticated;
grant execute on function public.activer_abonnement_apres_reglement()
  to service_role;

drop trigger if exists billing_activer_abonnement_apres_reglement on public.billing_invoices;
create trigger billing_activer_abonnement_apres_reglement
  after update of status on public.billing_invoices
  for each row
  when (old.status is distinct from 'paid' and new.status = 'paid')
  execute function public.activer_abonnement_apres_reglement();
