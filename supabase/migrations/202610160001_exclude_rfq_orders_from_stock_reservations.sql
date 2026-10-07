create or replace function faso_mode.get_reserved_order_stock(p_product_ids text[])
returns table (
  product_id text,
  variant_id text,
  reserved_quantity bigint
)
language sql
stable
security definer
set search_path = pg_catalog, faso_mode
as $$
  select
    oi.product_id,
    oi.variant_id,
    sum(oi.quantity)::bigint
  from faso_mode.order_items oi
  join faso_mode.orders o on o.id = oi.order_id
  where o.status in ('awaiting_payment', 'payment_review', 'pending', 'confirmed')
    and oi.rfq_id is null
    and oi.product_id = any(p_product_ids)
  group by oi.product_id, oi.variant_id
$$;

revoke all on function faso_mode.get_reserved_order_stock(text[])
  from public, anon, authenticated;
grant execute on function faso_mode.get_reserved_order_stock(text[])
  to service_role;
