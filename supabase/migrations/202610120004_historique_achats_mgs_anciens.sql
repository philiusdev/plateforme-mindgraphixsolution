-- Afficher les commandes anciennes rattachees au meme compte d'authentification.
--
-- Les commandes anterieures au compte MGS ont un mgs_account_id nul. Le lien
-- reste verifiable sans ecriture retroactive : user_id pour Royal Shop, et le
-- profil Faso Mode de la session pour son numero de commande. Une commande deja
-- rattachee a un autre compte n'est jamais incluse par la voie historique.

begin;
set local search_path = public, extensions;

create or replace function royal_shop.my_mgs_orders()
returns table (
  mgs_account_id uuid,
  order_reference text,
  store_slug text,
  total numeric,
  status text,
  placed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(o.mgs_account_id, o.user_id),
         o.id::text,
         'royal-shop'::text,
         o.total,
         o.status::text,
         o.created_at
  from royal_shop.orders o
  where (
      o.mgs_account_id = (select auth.uid())
      or (
        o.mgs_account_id is null
        and o.user_id = (select auth.uid())
      )
    )
    and o.status <> 'cancelled'
  order by o.created_at desc
$$;

revoke all on function royal_shop.my_mgs_orders() from public, anon;
grant execute on function royal_shop.my_mgs_orders() to authenticated;

create or replace function faso_mode.my_mgs_orders()
returns table (
  mgs_account_id uuid,
  order_reference text,
  store_slug text,
  total numeric,
  status text,
  placed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(o.mgs_account_id, profile.id),
         o.id::text,
         'faso-mode'::text,
         o.total,
         o.status,
         o.created_at
  from faso_mode.orders o
  left join faso_mode.profiles profile
    on profile.id = (select auth.uid())
    and profile.phone is not null
    and regexp_replace(profile.phone, '[^0-9]', '', 'g')
      = regexp_replace(coalesce(o.user_phone, ''), '[^0-9]', '', 'g')
  where (
      o.mgs_account_id = (select auth.uid())
      or (
        o.mgs_account_id is null
        and profile.id = (select auth.uid())
      )
    )
    and o.status not in ('cancelled', 'rejected')
  order by o.created_at desc
$$;

revoke all on function faso_mode.my_mgs_orders() from public, anon;
grant execute on function faso_mode.my_mgs_orders() to authenticated;

commit;
