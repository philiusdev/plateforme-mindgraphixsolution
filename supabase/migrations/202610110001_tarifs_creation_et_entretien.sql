-- Tarifs agence : creation ponctuelle distincte de l'entretien mensuel.
--
-- `price_cents` garde son sens historique : montant d'une periode d'abonnement.
-- Le nouveau champ est un prix unique de creation du site, utilise comme repere
-- dans le catalogue public et les devis. Une valeur NULL signifie que le forfait
-- ne publie pas de frais de creation.
alter table public.billing_plans
  add column if not exists setup_price_cents integer
    check (setup_price_cents is null or setup_price_cents between 0 and 100000000);

comment on column public.billing_plans.setup_price_cents is
  'Prix ponctuel de creation du site, en centimes XOF. NULL si le forfait ne publie pas de frais de creation. price_cents reste le prix recurrent de la periode.';

update public.billing_plans
   set name = 'Vitrine Essentielle',
       description = 'Une page vitrine claire pour présenter votre activité, avec un périmètre défini au devis.',
       setup_price_cents = 5000000,
       features = '["Vitrine une page", "Design adapté au mobile", "Mise en ligne sécurisée"]'::jsonb,
       compatible_site_types = array['vitrine']::text[],
       sort_order = 0
 where code = 'lancement-2500';

update public.billing_plans
   set name = 'Vitrine Professionnelle',
       description = 'Une présence en ligne plus complète, avec un accompagnement régulier.',
       setup_price_cents = 10000000,
       features = '["Site vitrine multipage", "Design personnalisé", "Accompagnement et entretien"]'::jsonb,
       compatible_site_types = array['vitrine']::text[],
       sort_order = 1
 where code = 'croissance-5000';

insert into public.billing_plans (
  code, name, description, setup_price_cents, price_cents, currency,
  billing_interval, features, trial_days, sort_order, compatible_site_types
)
values
  (
    'boutique-essentielle-5000',
    'Boutique Essentielle',
    'Une boutique de démarrage pour présenter votre catalogue et recevoir des commandes.',
    15000000,
    500000,
    'XOF',
    'month',
    '["Boutique en ligne adaptée au mobile", "Catalogue et gestion des produits", "Réception et suivi des commandes"]'::jsonb,
    0,
    2,
    array['boutique']::text[]
  ),
  (
    'boutique-croissance-15000',
    'Boutique Croissance',
    'Une boutique plus complète pour structurer et développer vos ventes.',
    30000000,
    1500000,
    'XOF',
    'month',
    '["Tout le forfait Boutique Essentielle", "Outils de suivi des ventes", "Accompagnement renforcé"]'::jsonb,
    0,
    3,
    array['boutique']::text[]
  ),
  (
    'boutique-excellence-25000',
    'Boutique Excellence',
    'Une solution e-commerce avancée, personnalisée pour une activité en croissance.',
    60000000,
    2500000,
    'XOF',
    'month',
    '["Tout le forfait Boutique Croissance", "Personnalisation avancée", "Priorité au support et aux évolutions"]'::jsonb,
    0,
    4,
    array['boutique']::text[]
  )
on conflict (code) do update
   set name = excluded.name,
       description = excluded.description,
       setup_price_cents = excluded.setup_price_cents,
       price_cents = excluded.price_cents,
       currency = excluded.currency,
       billing_interval = excluded.billing_interval,
       features = excluded.features,
       sort_order = excluded.sort_order,
       compatible_site_types = excluded.compatible_site_types;
