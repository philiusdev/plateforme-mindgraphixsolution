create or replace function royal_shop.enforce_product_catalog_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(880034, 1);

  if (select count(*) from royal_shop.products) >= 60 then
    raise exception 'Royal Shop catalog is limited to 60 products'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger royal_shop_product_catalog_limit
before insert on royal_shop.products
for each row execute function royal_shop.enforce_product_catalog_limit();
