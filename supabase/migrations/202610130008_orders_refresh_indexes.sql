-- Index du refresh des commandes, dans chaque schéma Faso Mode.
--
-- L'application lit `orders` de deux façons :
--   1. premier chargement, trié sur `created_at desc` (l'historique se
--      présente du plus récent au plus ancien) ;
--   2. refresh incrémental, filtré sur `updated_at >= <repère>` et trié sur
--      `updated_at desc`, pour ne relire que ce qui a bougé.
-- Chacune existe en version « tout le monde » (back-office) et « par utilisateur »
-- (filtre `user_phone`). Sans ces index, Postgres remet la table entière en
-- ordre à chaque page — un coût qui explose dès que la table grossit.
--
-- `id` ferme l'index : il départage les horodatages égaux et rend le tri
-- strictement total, ce qui rend le découpage en pages (OFFSET) déterministe.
--
-- Idempotent.

do $$
declare
  target_schema text;
  found_table boolean := false;
  has_created boolean;
  has_updated boolean;
  has_phone boolean;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if to_regclass(format('%I.orders', target_schema)) is null then
      continue;
    end if;
    found_table := true;

    select exists (
      select 1 from information_schema.columns
      where table_schema = target_schema and table_name = 'orders' and column_name = 'created_at'
    ), exists (
      select 1 from information_schema.columns
      where table_schema = target_schema and table_name = 'orders' and column_name = 'updated_at'
    ), exists (
      select 1 from information_schema.columns
      where table_schema = target_schema and table_name = 'orders' and column_name = 'user_phone'
    )
    into has_created, has_updated, has_phone;

    if has_created then
      execute format(
        'create index if not exists orders_created_at_idx on %I.orders (created_at desc, id)',
        target_schema
      );
    end if;

    if has_updated then
      execute format(
        'create index if not exists orders_updated_at_idx on %I.orders (updated_at desc, id)',
        target_schema
      );
    end if;

    if has_phone and has_created then
      execute format(
        'create index if not exists orders_user_phone_created_idx on %I.orders (user_phone, created_at desc, id)',
        target_schema
      );
    end if;

    if has_phone and has_updated then
      execute format(
        'create index if not exists orders_user_phone_updated_idx on %I.orders (user_phone, updated_at desc, id)',
        target_schema
      );
    end if;
  end loop;

  if not found_table then
    raise exception 'La table orders est absente des schémas public et faso_mode.';
  end if;
end
$$;
