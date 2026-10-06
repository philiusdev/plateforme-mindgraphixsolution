do $$
declare
  target_schema text;
  found_table boolean := false;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if to_regclass(format('%I.cart_items', target_schema)) is not null then
      found_table := true;
      execute format(
        'alter table %I.cart_items add column if not exists rfq_id uuid',
        target_schema
      );
      execute format(
        'comment on column %I.cart_items.rfq_id is %L',
        target_schema,
        'Devis accepté associé au prix négocié de cette ligne du panier.'
      );
    end if;

    if to_regclass(format('%I.order_items', target_schema)) is not null then
      found_table := true;
      execute format(
        'alter table %I.order_items
         add column if not exists negotiated_unit_price numeric,
         add column if not exists rfq_id uuid',
        target_schema
      );
      execute format(
        'comment on column %I.order_items.negotiated_unit_price is %L',
        target_schema,
        'Prix unitaire convenu et vérifié à la création de la commande.'
      );
      execute format(
        'comment on column %I.order_items.rfq_id is %L',
        target_schema,
        'Devis accepté à l’origine du prix négocié de cette ligne.'
      );
      execute format(
        'create unique index if not exists order_items_unique_rfq_idx
         on %I.order_items (rfq_id)
         where rfq_id is not null',
        target_schema
      );
    end if;
  end loop;

  if not found_table then
    raise exception 'Aucune table cart_items ou order_items trouvée dans public ou faso_mode.';
  end if;
end
$$;
