-- Types stables des sites et compatibilite explicite des forfaits.
--
-- Les anciens sites sont classes sans les rendre ineligibles : les forfaits
-- deja publies restent compatibles avec les quatre types. Les nouveaux
-- forfaits gardent le meme defaut tant que l'agence ne choisit pas une portee.

alter table public.sites
  add column if not exists site_type text not null default 'custom';

alter table public.sites
  add constraint sites_site_type_valide
  check (site_type in ('boutique', 'vitrine', 'application', 'custom'));

update public.sites
   set site_type = case
     when lower(name) like '%faso%' or lower(name) like '%royal%' or lower(name) like '%boutique%' then 'boutique'
     when lower(name) like '%vitrine%' or lower(name) like '%mindgraphix%' then 'vitrine'
     else 'custom'
   end
 where site_type = 'custom';

alter table public.billing_plans
  add column if not exists compatible_site_types text[] not null
    default array['boutique', 'vitrine', 'application', 'custom']::text[];

alter table public.billing_plans
  add constraint billing_plans_types_compatibles_valides
  check (
    cardinality(compatible_site_types) > 0
    and compatible_site_types <@ array['boutique', 'vitrine', 'application', 'custom']::text[]
  );

comment on column public.sites.site_type is
  'Type stable du site : boutique, vitrine, application ou custom.';
comment on column public.billing_plans.compatible_site_types is
  'Types de sites autorises pour souscrire cette formule. Le defaut couvre tous les types pour les offres historiques.';

-- Une seule entree par site authentifie : aucune categorie fournie par le
-- navigateur ne peut se substituer aux metadonnees liees a la cle.
drop function if exists public.demarrer_abonnement(uuid, uuid, integer);
create function public.demarrer_abonnement(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_jours_echeance integer default 15,
  p_site_id uuid default null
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
  v_site_type text;
begin
  if p_tenant_id is null or p_plan_id is null then
    raise exception 'Souscription : espace ou forfait manquant.' using errcode = '22023';
  end if;
  if p_jours_echeance is null or p_jours_echeance < 0 or p_jours_echeance > 90 then
    raise exception 'Souscription : delai de reglement invalide.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('public.billing_subscriptions.demarrer:' || p_tenant_id::text, 0)
  );

  select * into v_plan from public.billing_plans where id = p_plan_id for share;
  if not found or not v_plan.is_active then
    return jsonb_build_object('resultat', 'forfait_indisponible');
  end if;

  if p_site_id is not null then
    select site_type into v_site_type
      from public.sites
     where id = p_site_id and tenant_id = p_tenant_id;
    if not found then
      return jsonb_build_object('resultat', 'site_indisponible');
    end if;
  end if;
  if exists (
    select 1 from public.sites s
     where s.tenant_id = p_tenant_id
       and not (s.site_type = any(v_plan.compatible_site_types))
  ) then
    return jsonb_build_object('resultat', 'type_site_incompatible');
  end if;

  select * into v_abonnement
    from public.billing_subscriptions
   where tenant_id = p_tenant_id
     for update;

  if found and v_abonnement.status <> 'canceled' then
    if v_abonnement.plan_id <> p_plan_id then
      return jsonb_build_object('resultat', 'abonnement_existant', 'statut', v_abonnement.status, 'plan_id', v_abonnement.plan_id);
    end if;

    if v_abonnement.status = 'incomplete' then
      select * into v_facture
        from public.billing_invoices
       where subscription_id = v_abonnement.id
         and plan_id = v_abonnement.plan_id
         and period_start = (v_abonnement.current_period_start at time zone 'UTC')::date
         and period_end = (v_abonnement.current_period_end at time zone 'UTC')::date
         and status in ('open', 'uncollectible')
       order by issued_at desc, id desc limit 1 for update;

      if not found then
        select (public.creer_facture(
          p_tenant_id, p_plan_id,
          (v_abonnement.current_period_start at time zone 'UTC')::date,
          (v_abonnement.current_period_end at time zone 'UTC')::date,
          p_jours_echeance, null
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
        'id', v_plan.id, 'code', v_plan.code, 'nom', v_plan.name,
        'description', v_plan.description, 'prix_centimes', v_plan.price_cents,
        'devise', v_plan.currency, 'periode', v_plan.billing_interval,
        'caracteristiques', v_plan.features, 'jours_essai', v_plan.trial_days
      )
    );
  end if;

  if found and v_abonnement.status = 'canceled' and exists (
    select 1 from public.billing_invoices i
     where i.tenant_id = p_tenant_id and i.status in ('open', 'uncollectible')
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
    v_fin := case when v_plan.billing_interval = 'year' then v_debut + interval '1 year' else v_debut + interval '1 month' end;
  else
    v_statut := 'incomplete';
    v_fin := case when v_plan.billing_interval = 'year' then v_debut + interval '1 year' else v_debut + interval '1 month' end;
  end if;

  if v_abonnement.id is null then
    insert into public.billing_subscriptions (
      tenant_id, plan_id, status, provider, current_period_start, current_period_end,
      cancel_at_period_end, canceled_at
    ) values (p_tenant_id, p_plan_id, v_statut, 'none', v_debut, v_fin, false, null)
    returning * into v_abonnement;
  else
    update public.billing_subscriptions
       set plan_id = p_plan_id, status = v_statut, provider = 'none',
           current_period_start = v_debut, current_period_end = v_fin,
           cancel_at_period_end = false, canceled_at = null, updated_at = now()
     where id = v_abonnement.id
     returning * into v_abonnement;
  end if;

  if v_statut = 'incomplete' then
    select (public.creer_facture(
      p_tenant_id, p_plan_id, (v_debut at time zone 'UTC')::date,
      (v_fin at time zone 'UTC')::date, p_jours_echeance, null
    ) ->> 'id')::uuid into v_facture_id;
    select number into v_nombre_facture from public.billing_invoices where id = v_facture_id;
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
      'id', v_plan.id, 'code', v_plan.code, 'nom', v_plan.name,
      'description', v_plan.description, 'prix_centimes', v_plan.price_cents,
      'devise', v_plan.currency, 'periode', v_plan.billing_interval,
      'caracteristiques', v_plan.features, 'jours_essai', v_plan.trial_days
    )
  );
end;
$$;

revoke all on function public.demarrer_abonnement(uuid, uuid, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.demarrer_abonnement(uuid, uuid, integer, uuid)
  to service_role;

comment on function public.demarrer_abonnement(uuid, uuid, integer, uuid) is
  'Demarre/reprend un forfait uniquement si tous les sites du tenant sont dans compatible_site_types. p_site_id, s''il est fourni, doit appartenir au tenant resolu par l''authentification du site.';

create or replace function public.provisionner_site_client(
  p_tenant_name text,
  p_tenant_slug text,
  p_site_name text,
  p_site_url text,
  p_site_type text,
  p_key_id text,
  p_secret_hash text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_site_id uuid;
begin
  if nullif(btrim(p_tenant_name), '') is null
     or p_tenant_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or nullif(btrim(p_site_name), '') is null
     or p_site_type not in ('boutique', 'vitrine', 'application', 'custom')
     or p_key_id !~ '^mgs_[A-Za-z0-9_-]{16,64}$'
     or p_secret_hash !~ '^[a-f0-9]{64}$'
     or (p_site_url is not null and p_site_url !~ '^https?://[^/[:space:]]+') then
    raise exception 'Provisionnement : informations invalides.' using errcode = '22023';
  end if;

  insert into public.tenants (name, slug)
  values (btrim(p_tenant_name), p_tenant_slug)
  returning id into v_tenant_id;

  insert into public.sites (name, url, site_type, tenant_id, key_id)
  values (btrim(p_site_name), p_site_url, p_site_type, v_tenant_id, p_key_id)
  returning id into v_site_id;

  insert into public.site_credentials (site_id, key_id, secret_hash)
  values (v_site_id, p_key_id, p_secret_hash);

  return jsonb_build_object('tenant_id', v_tenant_id, 'site_id', v_site_id);
end;
$$;

revoke all on function public.provisionner_site_client(text, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.provisionner_site_client(text, text, text, text, text, text, text)
  to service_role;

create or replace function public.rotater_identifiants_site(
  p_site_id uuid,
  p_key_id text,
  p_secret_hash text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_site_id is null
     or p_key_id !~ '^mgs_[A-Za-z0-9_-]{16,64}$'
     or p_secret_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Identifiants invalides.' using errcode = '22023';
  end if;

  perform 1 from public.sites where id = p_site_id for update;
  if not found then
    return jsonb_build_object('resultat', 'site_introuvable');
  end if;

  insert into public.site_credentials (site_id, key_id, secret_hash)
  values (p_site_id, p_key_id, p_secret_hash);
  update public.sites set key_id = p_key_id where id = p_site_id;
  update public.site_credentials
     set revoked_at = now()
   where site_id = p_site_id
     and key_id <> p_key_id
     and revoked_at is null;

  return jsonb_build_object('resultat', 'identifiants_renouveles');
end;
$$;

revoke all on function public.rotater_identifiants_site(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.rotater_identifiants_site(uuid, text, text)
  to service_role;
