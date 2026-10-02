-- Premiers paliers mensuels accessibles, en plus des offres historiques.
-- Les montants sont stockes en centimes (2500 FCFA = 250000 centimes).
-- Les descriptions restent modifiables dans le centre de controle.
insert into public.billing_plans (
  code, name, description, price_cents, currency, billing_interval,
  features, trial_days, sort_order
)
values
  (
    'lancement-2500',
    'Lancement',
    'Les essentiels pour présenter vos produits et recevoir vos premières commandes.',
    250000,
    'XOF',
    'month',
    '["Boutique adaptée aux téléphones", "Catalogue de produits", "Réception des commandes"]'::jsonb,
    0,
    0
  ),
  (
    'croissance-5000',
    'Croissance',
    'Pour développer votre activité avec un accompagnement à la prise en main.',
    500000,
    'XOF',
    'month',
    '["Tout le forfait Lancement", "Suivi des commandes depuis votre espace"]'::jsonb,
    0,
    1
  )
on conflict (code) do nothing;

update public.billing_plans
   set sort_order = case code
     when 'essentiel' then 2
     when 'professionnel' then 3
     when 'entreprise' then 4
     else sort_order
   end
 where code in ('essentiel', 'professionnel', 'entreprise');
