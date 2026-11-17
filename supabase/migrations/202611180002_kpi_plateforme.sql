-- KPI global de l'agence et des magasins qu'elle heberge.
--
-- Un seul aller-retour vers la base via service_role : la console additionne
-- jamais les chiffres elle-meme, ce serait une divergence au premier changement
-- de schema. La fenetre retenue est NOMMEE : les utilisateurs de la plateforme
-- peuvent vouloir une periode glissante (30 j) ; ici c'est la totalite connue,
-- parce que les donnees avant 2026-09 n'existent pas.
--
-- LECTURE SEULE, aucune donnee nominale : uniquement des agregats.

begin;
set local search_path = public, extensions;

create or replace function public.kpi_plateforme()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'boutiques', jsonb_build_object(
      'royal-shop', jsonb_build_object(
        'commandes', (select count(*) from royal_shop.orders),
        'revenus', coalesce((select sum(total) from royal_shop.orders), 0)
      ),
      'faso-mode', jsonb_build_object(
        'commandes', (select count(*) from faso_mode.orders),
        'revenus', coalesce((select sum(total) from faso_mode.orders), 0)
      )
    ),
    'global', jsonb_build_object(
      'commandes',
        (select count(*) from royal_shop.orders)
        + (select count(*) from faso_mode.orders),
      'revenus',
        coalesce((select sum(total) from royal_shop.orders), 0)
        + coalesce((select sum(total) from faso_mode.orders), 0),
      'clients',
        (select count(distinct actor_id) from public.customer_activity where actor_kind = 'client'),
      'ventes_payees',
        (select count(*) from royal_shop.orders where status = 'verified')
        + (select count(*) from faso_mode.orders where status in ('in_transit','ready','returned'))
    )
  );
$$;

comment on function public.kpi_plateforme() is
  'KPI global du centre : commandes/revenus par boutique, nombre de clients distincts (customer_activity), ventes au stade paye ou en expedition. Lecture seule, aucun nominal.';

revoke all on function public.kpi_plateforme() from public, anon, authenticated;
grant execute on function public.kpi_plateforme() to service_role;

commit;
