alter table public.agency_offers
  add column if not exists price_cents integer
    check (price_cents is null or price_cents > 0),
  add column if not exists billing_mode text not null default 'quote'
    check (billing_mode in ('quote', 'fixed_once', 'initial_included_then_paid'));

update public.agency_offers
   set billing_mode = 'initial_included_then_paid'
 where title = 'Formation à la gestion de votre site';

comment on column public.agency_offers.price_cents is
  'Prix en centimes XOF pour un tarif fixe ou un renouvellement. NULL signifie prix à confirmer par devis.';
comment on column public.agency_offers.billing_mode is
  'quote = payant sur devis ; fixed_once = prix fixe par demande ; initial_included_then_paid = formation initiale incluse, renouvellement payant.';
