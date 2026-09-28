-- Royal Shop schema preparation for the shared Supabase project.
-- Generated from the six ordered Royal Shop migrations listed below. Source hashes
-- make this derivation reproducible and allow the inputs to be verified.
-- Transformations: replace app-owned public.* references with royal_shop.*;
-- retain auth.*, storage.*, pg_catalog, and extension/system objects; rename the
-- two Storage buckets; prefix Storage policy names with "Royal Shop"; target
-- Realtime publication membership at royal_shop. No data is copied and no
-- application cutover or row-level tenant behavior is introduced.
-- Deliberately omitted source data DML: initial city/neighborhood/category/
-- settings seeds from 202609270001_initial_schema.sql, city/neighborhood seeds
-- from 202609280003_add_burkina_cities.sql, and the order-item image backfill
-- from 202609270003_customer_contact_and_order_images.sql. Reconcile/import
-- those business rows and run any appropriate image backfill after Royal's
-- later data import; no product seed statements exist in these six migrations.
-- Tenant association is metadata/function lookup only; royal_shop.tenant_id()
-- resolves the pre-seeded active public.tenants row by its stable slug.

create schema if not exists royal_shop;

do $$
begin
  if not exists (
    select 1 from public.tenants
    where slug = 'royal-shop' and status = 'active'
  ) then
    raise exception 'Required active Royal Shop tenant is missing from public.tenants';
  end if;
end;
$$;

-- Source: 202609270001_initial_schema.sql (sha256: 1b7037648278f344edec981f7de9f1b8f176d229e741dba97cfa938db05dd8e3)
create extension if not exists pgcrypto;

create type royal_shop.order_status as enum (
  'pending_payment', 'pending_verification', 'verified', 'preparing',
  'ready_for_pickup', 'shipped', 'delivered', 'rejected', 'cancelled'
);
create type royal_shop.delivery_type as enum ('store_pickup', 'local_delivery', 'intercity');
create type royal_shop.proof_status as enum ('pending', 'verified', 'rejected');

create table royal_shop.cities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_seller_city boolean not null default false
);
create unique index one_seller_city on royal_shop.cities (is_seller_city) where is_seller_city;

create table royal_shop.neighborhoods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city_id uuid not null references royal_shop.cities(id) on delete cascade,
  unique (city_id, name),
  unique (id, city_id)
);

create table royal_shop.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'client' check (role in ('client', 'admin')),
  full_name text,
  default_city_id uuid,
  default_neighborhood_id uuid,
  created_at timestamptz not null default now(),
  check ((default_city_id is null) = (default_neighborhood_id is null)),
  foreign key (default_neighborhood_id, default_city_id)
    references royal_shop.neighborhoods(id, city_id) on delete set null
);

create table royal_shop.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  created_at timestamptz not null default now()
);

create table royal_shop.transport_companies (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  served_city_ids uuid[] not null default '{}',
  estimated_price numeric(12,2) check (estimated_price is null or estimated_price >= 0),
  estimated_days integer check (estimated_days is null or estimated_days > 0),
  active boolean not null default true
);

create table royal_shop.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  price numeric(12,2) not null check (price > 0),
  category_id uuid references royal_shop.categories(id) on delete set null,
  size text,
  condition text not null default 'occasion'
    check (condition in ('neuf', 'excellent', 'tres_bon', 'bon', 'occasion')),
  stock integer not null default 0 check (stock >= 0),
  images text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table royal_shop.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references royal_shop.profiles(id),
  status royal_shop.order_status not null default 'pending_payment',
  city_id uuid not null references royal_shop.cities(id),
  neighborhood_id uuid not null,
  delivery_type royal_shop.delivery_type not null,
  transport_company_id uuid references royal_shop.transport_companies(id) on delete set null,
  delivery_address_note text,
  subtotal numeric(12,2) not null check (subtotal >= 0),
  delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0),
  total numeric(12,2) not null check (total >= 0),
  stock_reserved boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (neighborhood_id, city_id) references royal_shop.neighborhoods(id, city_id),
  check (total = subtotal + delivery_fee),
  check (
    (delivery_type = 'intercity' and transport_company_id is not null)
    or (delivery_type <> 'intercity' and transport_company_id is null)
  )
);

create table royal_shop.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references royal_shop.orders(id) on delete cascade,
  product_id uuid references royal_shop.products(id) on delete set null,
  product_name_snapshot text not null,
  unit_price_snapshot numeric(12,2) not null check (unit_price_snapshot > 0),
  quantity integer not null check (quantity > 0)
);

create table royal_shop.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone_number text not null,
  instructions text not null,
  active boolean not null default true,
  display_order integer not null default 0
);

create table royal_shop.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references royal_shop.orders(id) on delete cascade,
  screenshot_url text not null,
  payment_method text not null,
  status royal_shop.proof_status not null default 'pending',
  rejection_reason text,
  verified_by uuid references royal_shop.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'rejected' or rejection_reason is not null),
  check (status = 'pending' or verified_at is not null)
);

create table royal_shop.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create index products_catalog_idx on royal_shop.products (active, category_id, created_at desc);
create index orders_customer_idx on royal_shop.orders (user_id, created_at desc);
create index orders_status_idx on royal_shop.orders (status, created_at desc);
create index order_items_order_idx on royal_shop.order_items (order_id);
create index neighborhoods_city_idx on royal_shop.neighborhoods (city_id);

create or replace function royal_shop.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from royal_shop.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function royal_shop.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into royal_shop.profiles (id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;
create trigger royal_shop_on_auth_user_created after insert on auth.users
  for each row execute procedure royal_shop.handle_new_user();

create or replace function royal_shop.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger orders_touch_updated_at before update on royal_shop.orders
  for each row execute procedure royal_shop.touch_updated_at();
create trigger settings_touch_updated_at before update on royal_shop.settings
  for each row execute procedure royal_shop.touch_updated_at();

create or replace function royal_shop.release_order_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.stock_reserved and new.status in ('rejected', 'cancelled')
     and old.status not in ('rejected', 'cancelled') then
    update royal_shop.products p
      set stock = p.stock + oi.quantity
      from royal_shop.order_items oi
      where oi.order_id = new.id and oi.product_id = p.id;
    update royal_shop.orders set stock_reserved = false where id = new.id;
  end if;
  return new;
end;
$$;
create trigger orders_release_stock after update of status on royal_shop.orders
  for each row execute procedure royal_shop.release_order_stock();

alter table royal_shop.profiles enable row level security;
alter table royal_shop.cities enable row level security;
alter table royal_shop.neighborhoods enable row level security;
alter table royal_shop.categories enable row level security;
alter table royal_shop.transport_companies enable row level security;
alter table royal_shop.products enable row level security;
alter table royal_shop.orders enable row level security;
alter table royal_shop.order_items enable row level security;
alter table royal_shop.payment_methods enable row level security;
alter table royal_shop.payment_proofs enable row level security;
alter table royal_shop.settings enable row level security;

create policy "profile owner or admin reads profile" on royal_shop.profiles
  for select to authenticated using (id = (select auth.uid()) or (select royal_shop.is_admin()));
create policy "profile owner updates own details" on royal_shop.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
create policy "admin manages profiles" on royal_shop.profiles
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));

create policy "public reads active products" on royal_shop.products
  for select to anon, authenticated using (active or (select royal_shop.is_admin()));
create policy "admin manages products" on royal_shop.products
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "public reads categories" on royal_shop.categories
  for select to anon, authenticated using (true);
create policy "admin manages categories" on royal_shop.categories
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "public reads cities" on royal_shop.cities
  for select to anon, authenticated using (true);
create policy "admin manages cities" on royal_shop.cities
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "public reads neighborhoods" on royal_shop.neighborhoods
  for select to anon, authenticated using (true);
create policy "admin manages neighborhoods" on royal_shop.neighborhoods
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "public reads active carriers" on royal_shop.transport_companies
  for select to anon, authenticated using (active or (select royal_shop.is_admin()));
create policy "admin manages carriers" on royal_shop.transport_companies
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "public reads active payment methods" on royal_shop.payment_methods
  for select to anon, authenticated using (active or (select royal_shop.is_admin()));
create policy "admin manages payment methods" on royal_shop.payment_methods
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "public reads shop settings" on royal_shop.settings
  for select to anon, authenticated using (true);
create policy "admin manages shop settings" on royal_shop.settings
  for all to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));

create policy "customer or admin reads orders" on royal_shop.orders
  for select to authenticated using (user_id = (select auth.uid()) or (select royal_shop.is_admin()));
create policy "admin updates orders" on royal_shop.orders
  for update to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));
create policy "owner or admin reads order items" on royal_shop.order_items
  for select to authenticated using (
    exists (select 1 from royal_shop.orders o where o.id = order_id
      and (o.user_id = (select auth.uid()) or (select royal_shop.is_admin())))
  );
create policy "owner or admin reads payment proofs" on royal_shop.payment_proofs
  for select to authenticated using (
    exists (select 1 from royal_shop.orders o where o.id = order_id
      and (o.user_id = (select auth.uid()) or (select royal_shop.is_admin())))
  );
create policy "admin reviews payment proofs" on royal_shop.payment_proofs
  for update to authenticated using ((select royal_shop.is_admin()))
  with check ((select royal_shop.is_admin()));

create or replace function royal_shop.place_order(
  p_city_id uuid,
  p_neighborhood_id uuid,
  p_delivery_type royal_shop.delivery_type,
  p_transport_company_id uuid,
  p_delivery_address_note text,
  p_items jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_seller_city uuid;
  v_fee numeric(12,2) := 0;
  v_subtotal numeric(12,2) := 0;
  v_order_id uuid := gen_random_uuid();
  v_item jsonb;
  v_product royal_shop.products%rowtype;
  v_quantity integer;
begin
  if v_user_id is null then raise exception 'Authentification requise'; end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0 then raise exception 'Le panier est vide'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) as i(value)
    group by i.value->>'product_id' having count(*) > 1
  ) then raise exception 'Article dupliqué dans le panier'; end if;
  if not exists (select 1 from royal_shop.neighborhoods
      where id = p_neighborhood_id and city_id = p_city_id) then
    raise exception 'Quartier invalide pour cette ville';
  end if;
  select id into v_seller_city from royal_shop.cities where is_seller_city limit 1;
  if p_delivery_type in ('store_pickup', 'local_delivery') and p_city_id <> v_seller_city then
    raise exception 'Livraison locale indisponible dans cette ville';
  end if;
  if p_delivery_type = 'intercity' then
    if p_city_id = v_seller_city or p_transport_company_id is null or not exists (
      select 1 from royal_shop.transport_companies c
      where c.id = p_transport_company_id and c.active
        and p_city_id = any(c.served_city_ids)
    ) then raise exception 'Transporteur indisponible pour cette ville'; end if;
    select coalesce(estimated_price, 0) into v_fee
    from royal_shop.transport_companies where id = p_transport_company_id;
  elsif p_delivery_type = 'local_delivery' then
    select coalesce((value->>'amount')::numeric, 1000) into v_fee
    from royal_shop.settings where key = 'local_delivery_fee';
    v_fee := coalesce(v_fee, 1000);
  elsif p_delivery_type = 'store_pickup' then
    v_fee := 0;
  end if;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if (v_item->>'quantity') !~ '^[1-9][0-9]*$' then raise exception 'Quantité invalide'; end if;
    v_quantity := (v_item->>'quantity')::integer;
    select * into v_product from royal_shop.products
      where id = (v_item->>'product_id')::uuid and active for update;
    if not found or v_product.stock < v_quantity then raise exception 'Stock insuffisant'; end if;
    v_subtotal := v_subtotal + v_product.price * v_quantity;
  end loop;
  insert into royal_shop.orders (
    id, user_id, city_id, neighborhood_id, delivery_type,
    transport_company_id, delivery_address_note, subtotal, delivery_fee, total
  ) values (
    v_order_id, v_user_id, p_city_id, p_neighborhood_id, p_delivery_type,
    case when p_delivery_type = 'intercity' then p_transport_company_id end,
    nullif(trim(p_delivery_address_note), ''), v_subtotal, v_fee, v_subtotal + v_fee
  );
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item->>'quantity')::integer;
    select * into v_product from royal_shop.products
      where id = (v_item->>'product_id')::uuid and active for update;
    update royal_shop.products set stock = stock - v_quantity where id = v_product.id;
    insert into royal_shop.order_items (
      order_id, product_id, product_name_snapshot, unit_price_snapshot, quantity
    ) values (v_order_id, v_product.id, v_product.name, v_product.price, v_quantity);
  end loop;
  return v_order_id;
end;
$$;

create or replace function royal_shop.submit_payment_proof(
  p_order_id uuid,
  p_screenshot_path text,
  p_payment_method_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := (select auth.uid());
  v_order royal_shop.orders%rowtype;
  v_method_name text;
  v_item record;
begin
  if v_user_id is null then raise exception 'Authentification requise'; end if;
  if p_screenshot_path not like (v_user_id::text || '/' || p_order_id::text || '/%') then
    raise exception 'Chemin de preuve invalide';
  end if;
  select name into v_method_name from royal_shop.payment_methods
    where id = p_payment_method_id and active;
  if v_method_name is null then raise exception 'Moyen de paiement inactif'; end if;
  select * into v_order from royal_shop.orders
    where id = p_order_id and user_id = v_user_id for update;
  if not found or v_order.status not in ('pending_payment', 'rejected') then
    raise exception 'Commande introuvable ou non modifiable';
  end if;
  if v_order.status = 'rejected' and not v_order.stock_reserved then
    for v_item in select product_id, quantity from royal_shop.order_items
      where order_id = p_order_id and product_id is not null
    loop
      update royal_shop.products set stock = stock - v_item.quantity
        where id = v_item.product_id and active and stock >= v_item.quantity;
      if not found then raise exception 'Stock insuffisant pour renvoyer la preuve'; end if;
    end loop;
  end if;
  insert into royal_shop.payment_proofs (
    order_id, screenshot_url, payment_method, status, rejection_reason, verified_by, verified_at
  ) values (p_order_id, p_screenshot_path, v_method_name, 'pending', null, null, null)
  on conflict (order_id) do update set
    screenshot_url = excluded.screenshot_url,
    payment_method = excluded.payment_method,
    status = 'pending', rejection_reason = null,
    verified_by = null, verified_at = null, created_at = now();
  update royal_shop.orders set status = 'pending_verification', stock_reserved = true
    where id = p_order_id;
end;
$$;

create or replace function royal_shop.review_payment_proof(
  p_proof_id uuid,
  p_approved boolean,
  p_rejection_reason text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
begin
  if not (select royal_shop.is_admin()) then raise exception 'Accès administrateur requis'; end if;
  if not p_approved and nullif(trim(p_rejection_reason), '') is null then
    raise exception 'Un motif est requis pour refuser une preuve';
  end if;
  update royal_shop.payment_proofs set
    status = case when p_approved then 'verified'::royal_shop.proof_status else 'rejected'::royal_shop.proof_status end,
    rejection_reason = case when p_approved then null else trim(p_rejection_reason) end,
    verified_at = now(), verified_by = (select auth.uid())
  where id = p_proof_id and status = 'pending'
  returning order_id into v_order_id;
  if v_order_id is null then raise exception 'Preuve absente ou déjà traitée'; end if;
  update royal_shop.orders set status = case
    when p_approved then 'verified'::royal_shop.order_status
    else 'rejected'::royal_shop.order_status end
  where id = v_order_id and status = 'pending_verification';
end;
$$;

create or replace function royal_shop.update_store_delivery_settings(
  p_city_id uuid,
  p_local_delivery_fee numeric,
  p_shop_address text,
  p_shop_hours text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select royal_shop.is_admin()) then raise exception 'Accès administrateur requis'; end if;
  if p_local_delivery_fee < 0 then raise exception 'Tarif invalide'; end if;
  if not exists (select 1 from royal_shop.cities where id = p_city_id) then
    raise exception 'Ville introuvable';
  end if;
  update royal_shop.cities set is_seller_city = false where is_seller_city;
  update royal_shop.cities set is_seller_city = true where id = p_city_id;
  insert into royal_shop.settings(key, value) values
    ('local_delivery_fee', jsonb_build_object('amount', p_local_delivery_fee)),
    ('shop_address', jsonb_build_object('text', p_shop_address)),
    ('shop_hours', jsonb_build_object('text', p_shop_hours))
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$$;

create or replace function royal_shop.admin_dashboard_stats()
returns table (
  total_orders bigint, pending_payments bigint, approved_revenue numeric,
  active_products bigint, low_stock_products bigint, best_sellers jsonb
)
language plpgsql security definer set search_path = '' as $$
begin
  if not (select royal_shop.is_admin()) then raise exception 'Accès administrateur requis'; end if;
  return query select
    (select count(*) from royal_shop.orders),
    (select count(*) from royal_shop.orders where status = 'pending_verification'),
    coalesce((select sum(total) from royal_shop.orders
      where status in ('verified', 'preparing', 'ready_for_pickup', 'shipped', 'delivered')), 0),
    (select count(*) from royal_shop.products where active),
    (select count(*) from royal_shop.products where active and stock <= 2),
    coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'quantity', s.quantity))
      from (select oi.product_name_snapshot as name, sum(oi.quantity)::bigint as quantity
        from royal_shop.order_items oi join royal_shop.orders o on o.id = oi.order_id
        where o.status not in ('rejected', 'cancelled')
        group by oi.product_name_snapshot order by quantity desc limit 5) s), '[]'::jsonb);
end;
$$;

revoke all on function royal_shop.place_order(uuid, uuid, royal_shop.delivery_type, uuid, text, jsonb) from public;
revoke all on function royal_shop.submit_payment_proof(uuid, text, uuid) from public;
revoke all on function royal_shop.review_payment_proof(uuid, boolean, text) from public;
revoke all on function royal_shop.update_store_delivery_settings(uuid, numeric, text, text) from public;
revoke all on function royal_shop.admin_dashboard_stats() from public;
grant execute on function royal_shop.place_order(uuid, uuid, royal_shop.delivery_type, uuid, text, jsonb) to authenticated;
grant execute on function royal_shop.submit_payment_proof(uuid, text, uuid) to authenticated;
grant execute on function royal_shop.review_payment_proof(uuid, boolean, text) to authenticated;
grant execute on function royal_shop.update_store_delivery_settings(uuid, numeric, text, text) to authenticated;
grant execute on function royal_shop.admin_dashboard_stats() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('royal-product-images', 'royal-product-images', true, 5242880, array['image/jpeg','image/png','image/webp']),
  ('royal-payment-proofs', 'royal-payment-proofs', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "Royal Shop public reads product photos" on storage.objects
  for select to anon, authenticated using (bucket_id = 'royal-product-images');
create policy "Royal Shop admin uploads product photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'royal-product-images' and (select royal_shop.is_admin())
  );
create policy "Royal Shop admin changes product photos" on storage.objects
  for update to authenticated using (
    bucket_id = 'royal-product-images' and (select royal_shop.is_admin())
  ) with check (bucket_id = 'royal-product-images' and (select royal_shop.is_admin()));
create policy "Royal Shop admin deletes product photos" on storage.objects
  for delete to authenticated using (
    bucket_id = 'royal-product-images' and (select royal_shop.is_admin())
  );
create policy "Royal Shop customer uploads own proof" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'royal-payment-proofs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from royal_shop.orders o
      where o.id::text = (storage.foldername(name))[2]
        and o.user_id = (select auth.uid())
        and o.status in ('pending_payment', 'rejected')
    )
  );
create policy "Royal Shop customer or admin reads proof" on storage.objects
  for select to authenticated using (
    bucket_id = 'royal-payment-proofs'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select royal_shop.is_admin()))
  );

grant usage on schema royal_shop to anon, authenticated;
grant select on royal_shop.products, royal_shop.categories, royal_shop.cities, royal_shop.neighborhoods,
  royal_shop.transport_companies, royal_shop.payment_methods, royal_shop.settings to anon, authenticated;
grant select on royal_shop.profiles, royal_shop.orders, royal_shop.order_items, royal_shop.payment_proofs to authenticated;
grant update (full_name, default_city_id, default_neighborhood_id) on royal_shop.profiles to authenticated;
grant insert, update, delete on royal_shop.products, royal_shop.categories, royal_shop.cities, royal_shop.neighborhoods,
  royal_shop.transport_companies, royal_shop.payment_methods, royal_shop.settings to authenticated;
grant update on royal_shop.orders, royal_shop.payment_proofs to authenticated;

create table royal_shop.auth_rate_limit_events (
  id bigint generated always as identity primary key,
  email_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index auth_rate_limit_email_window_idx
  on royal_shop.auth_rate_limit_events (email_hash, created_at desc);
create index auth_rate_limit_ip_window_idx
  on royal_shop.auth_rate_limit_events (ip_hash, created_at desc);
alter table royal_shop.auth_rate_limit_events enable row level security;

create or replace function royal_shop.consume_auth_rate_limit(
  p_email_hash text,
  p_ip_hash text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_attempts integer;
  v_ip_attempts integer;
begin
  if p_email_hash !~ '^[0-9a-f]{64}$' or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Clé de limitation invalide';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_email_hash, 0));
  delete from royal_shop.auth_rate_limit_events where created_at < now() - interval '1 day';
  select count(*) into v_email_attempts
    from royal_shop.auth_rate_limit_events
    where email_hash = p_email_hash and created_at > now() - interval '15 minutes';
  select count(*) into v_ip_attempts
    from royal_shop.auth_rate_limit_events
    where ip_hash = p_ip_hash and created_at > now() - interval '15 minutes';
  if v_email_attempts >= 5 or v_ip_attempts >= 20 then
    return false;
  end if;
  insert into royal_shop.auth_rate_limit_events (email_hash, ip_hash)
    values (p_email_hash, p_ip_hash);
  return true;
end;
$$;
revoke all on function royal_shop.consume_auth_rate_limit(text, text) from public;
grant execute on function royal_shop.consume_auth_rate_limit(text, text) to service_role;

-- Source: 202609270002_enable_dashboard_realtime.sql (sha256: 169fadf801161440118c883102de794ca4d04a22ec6587691eb701bc9c7b6399)
do $$
declare
  v_table text;
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    return;
  end if;

  foreach v_table in array array[
    'orders',
    'payment_proofs',
    'products',
    'categories',
    'cities',
    'neighborhoods',
    'transport_companies',
    'payment_methods',
    'settings'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'royal_shop'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table royal_shop.%I', v_table);
    end if;
  end loop;
end;
$$;

-- Source: 202609270003_customer_contact_and_order_images.sql (sha256: 669629708d60650c947e6cb67203d35d78233b8bf2f95d1eee05469ec43c7504)
alter table royal_shop.profiles
  add column if not exists phone_number text;
grant update (phone_number) on royal_shop.profiles to authenticated;

alter table royal_shop.profiles
  add constraint profiles_phone_number_format
  check (
    phone_number is null
    or phone_number ~ '^\+?[0-9][0-9 ()-]{7,18}$'
  );

alter table royal_shop.orders
  add column if not exists contact_phone text;

alter table royal_shop.orders
  add constraint orders_contact_phone_format
  check (
    contact_phone is null
    or contact_phone ~ '^\+?[0-9][0-9 ()-]{7,18}$'
  );

alter table royal_shop.order_items
  add column if not exists product_image_snapshot text;

create or replace function royal_shop.snapshot_order_item_image()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.product_image_snapshot is null and new.product_id is not null then
    select p.images[1]
      into new.product_image_snapshot
      from royal_shop.products p
      where p.id = new.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_snapshot_image on royal_shop.order_items;
create trigger order_items_snapshot_image
  before insert on royal_shop.order_items
  for each row execute procedure royal_shop.snapshot_order_item_image();

create or replace function royal_shop.save_order_contact_phone(
  p_order_id uuid,
  p_phone_number text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentification requise';
  end if;
  if p_phone_number is null or p_phone_number !~ '^\+?[0-9][0-9 ()-]{7,18}$' then
    raise exception 'Numéro de téléphone invalide';
  end if;
  update royal_shop.orders
    set contact_phone = trim(p_phone_number)
    where id = p_order_id
      and user_id = (select auth.uid())
      and status in ('pending_payment', 'rejected');
  if not found then
    raise exception 'Commande introuvable ou non modifiable';
  end if;
end;
$$;
revoke all on function royal_shop.save_order_contact_phone(uuid, text) from public;
grant execute on function royal_shop.save_order_contact_phone(uuid, text) to authenticated;

do $$
declare
  v_table text;
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    return;
  end if;

  foreach v_table in array array['profiles', 'order_items']
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'royal_shop'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table royal_shop.%I', v_table);
    end if;
  end loop;
end;
$$;

-- Source: 202609280001_cleanup_carrier_routes_when_city_deleted.sql (sha256: 9914dc8b8a5a21fc4bc8f8312aec79fdce43813707eb3b4e77ae99512b908900)
create or replace function royal_shop.cleanup_carrier_routes_before_city_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.is_seller_city then
    raise exception 'Choisissez une autre ville pour la boutique avant de supprimer celle-ci';
  end if;

  update royal_shop.transport_companies
    set served_city_ids = array_remove(served_city_ids, old.id)
    where old.id = any(served_city_ids);

  return old;
end;
$$;

revoke all on function royal_shop.cleanup_carrier_routes_before_city_delete() from public;

create trigger cities_cleanup_carrier_routes
before delete on royal_shop.cities
for each row execute procedure royal_shop.cleanup_carrier_routes_before_city_delete();

-- Source: 202609280003_add_burkina_cities.sql (sha256: 705017912e659e7fcb3f2ac3c548a9c660a662e8e160c59d61f69f3526ddf159)
-- Business-data inserts from this source migration are intentionally deferred
-- until Royal's later data import/reconciliation.

-- Source: 202609290001_save_delivery_settings_together.sql (sha256: 43fb4c33033388c521b91ff62457cc38d3ac898110e832bd7f01f6b266fc6a18)
drop function royal_shop.update_store_delivery_settings(uuid, numeric, text, text);

create function royal_shop.update_store_delivery_settings(
  p_city_id uuid,
  p_local_delivery_fee numeric,
  p_shop_address text,
  p_shop_hours text,
  p_shop_phone text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select royal_shop.is_admin()) then
    raise exception 'Accès administrateur requis';
  end if;
  if p_local_delivery_fee is null or p_local_delivery_fee < 0 then
    raise exception 'Le prix de livraison ne peut pas être négatif';
  end if;
  if not exists (select 1 from royal_shop.cities where id = p_city_id) then
    raise exception 'Ville introuvable';
  end if;
  if nullif(trim(p_shop_phone), '') is not null
     and p_shop_phone !~ '^\+226 [0-9]{2}( [0-9]{2}){3}$' then
    raise exception 'Le numéro de la boutique doit contenir 8 chiffres après +226';
  end if;

  update royal_shop.cities set is_seller_city = false where is_seller_city;
  update royal_shop.cities set is_seller_city = true where id = p_city_id;

  insert into royal_shop.settings(key, value) values
    ('local_delivery_fee', jsonb_build_object('amount', p_local_delivery_fee)),
    ('shop_address', jsonb_build_object('text', coalesce(p_shop_address, ''))),
    ('shop_hours', jsonb_build_object('text', coalesce(p_shop_hours, ''))),
    ('shop_phone', jsonb_build_object('text', coalesce(p_shop_phone, '')))
  on conflict (key) do update
    set value = excluded.value, updated_at = now();
end;
$$;

revoke all on function royal_shop.update_store_delivery_settings(uuid, numeric, text, text, text) from public;
grant execute on function royal_shop.update_store_delivery_settings(uuid, numeric, text, text, text) to authenticated;

-- Safe association lookup only; tenant IDs remain authoritative in public.tenants.
create or replace function royal_shop.tenant_id()
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select tenant.id
  from public.tenants as tenant
  where tenant.slug = 'royal-shop'
    and tenant.status = 'active';
$$;

revoke all on function royal_shop.tenant_id() from public;
grant usage on schema royal_shop to anon, authenticated;
grant execute on function royal_shop.tenant_id() to anon, authenticated;
