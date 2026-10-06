do $$
declare
  target_schema text;
  found_tables boolean := false;
begin
  foreach target_schema in array array['public', 'faso_mode']
  loop
    if
      to_regclass(format('%I.orders', target_schema)) is not null
      and to_regclass(format('%I.order_items', target_schema)) is not null
    then
      found_tables := true;
      execute format(
        'create index if not exists orders_stock_reserved_status_idx
         on %I.orders (id)
         where status in (''awaiting_payment'', ''payment_review'', ''pending'', ''confirmed'')',
        target_schema
      );
      execute format(
        'create index if not exists order_items_stock_reserved_product_idx
         on %I.order_items (product_id, order_id, variant_id)',
        target_schema
      );
      execute format(
        'create or replace function %I.get_reserved_order_stock(p_product_ids text[])
         returns table (
           product_id text,
           variant_id text,
           reserved_quantity bigint
         )
         language sql
         stable
         security definer
         set search_path = %I
         as $body$
           select
             oi.product_id,
             oi.variant_id,
             sum(oi.quantity)::bigint
           from %I.order_items oi
           join %I.orders o on o.id = oi.order_id
           where o.status in (''awaiting_payment'', ''payment_review'', ''pending'', ''confirmed'')
             and oi.product_id = any(p_product_ids)
           group by oi.product_id, oi.variant_id
         $body$',
        target_schema,
        target_schema,
        target_schema,
        target_schema
      );
      execute format(
        'revoke all on function %I.get_reserved_order_stock(text[]) from public, anon, authenticated',
        target_schema
      );
      execute format(
        'grant execute on function %I.get_reserved_order_stock(text[]) to service_role',
        target_schema
      );
    end if;
  end loop;

  if not found_tables then
    raise exception 'Les tables orders et order_items sont absentes des schémas public et faso_mode.';
  end if;
end
$$;
