do $$
begin
  if to_regclass('faso_mode.orders') is null
    or to_regclass('faso_mode.order_items') is null
    or to_regclass('faso_mode.cart_items') is null
    or to_regclass('faso_mode.messages') is null
  then
    raise exception 'Les tables principales de Faso Mode sont absentes du schéma faso_mode.';
  end if;

  alter table faso_mode.cart_items
    add column if not exists rfq_id uuid;

  alter table faso_mode.order_items
    add column if not exists negotiated_unit_price numeric,
    add column if not exists rfq_id uuid;

  alter table faso_mode.orders
    add column if not exists payment_proof_storage_path text;
end
$$;

comment on column faso_mode.cart_items.rfq_id is
  'Devis accepté associé au prix négocié de cette ligne du panier.';
comment on column faso_mode.order_items.negotiated_unit_price is
  'Prix unitaire convenu et vérifié à la création de la commande.';
comment on column faso_mode.order_items.rfq_id is
  'Devis accepté à l’origine du prix négocié de cette ligne.';
comment on column faso_mode.orders.payment_proof_storage_path is
  'Chemin stable dans le bucket privé pour renouveler les URL signées de preuves.';

create or replace function faso_mode.validate_special_order_transport()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, faso_mode
as $$
declare
  v_kind text := new.request_data->>'kind';
  v_city_id text := lower(btrim(coalesce(new.request_data->>'destinationCityId', '')));
  v_city_name text := btrim(coalesce(new.request_data->>'destinationCityName', ''));
  v_company_id text := btrim(coalesce(new.request_data->>'transportCompanyId', ''));
  v_company_label text := btrim(coalesce(new.request_data->>'transportCompanyLabel', ''));
  v_configured_companies jsonb;
  v_company_exists boolean := false;
begin
  if coalesce(v_kind, '') not in ('special-order', 'confection') then
    return new;
  end if;

  if v_city_id = '' or v_city_name = '' then
    raise exception 'Une ville de livraison est requise pour une commande spéciale.';
  end if;

  if v_company_id = '' and v_company_label = '' then
    if v_city_id <> 'bobo-dioulasso' then
      raise exception 'Une compagnie de transport est requise hors Bobo-Dioulasso.';
    end if;
    return new;
  end if;

  if v_company_id = '' or v_company_label = '' then
    raise exception 'La compagnie de transport sélectionnée est invalide.';
  end if;

  select transport_companies
  into v_configured_companies
  from faso_mode.site_settings
  where id = 'main';

  if jsonb_typeof(v_configured_companies) = 'array'
    and jsonb_array_length(v_configured_companies) > 0
  then
    select exists (
      select 1
      from jsonb_array_elements(v_configured_companies) as company
      where company->>'id' = v_company_id
        and btrim(coalesce(company->>'label', '')) = v_company_label
    )
    into v_company_exists;
  else
    v_company_exists := case v_company_id
      when 'rahimo' then v_company_label = 'Rahimo Transport'
      when 'saramaya' then v_company_label = 'Saramaha Transport'
      when 'rakieta' then v_company_label = 'Rakieta Transport'
      when 'staf' then v_company_label = 'STAF (Transport Aorèma et Frères)'
      when 'tsr' then v_company_label = 'TSR (Transport Sana Rasmané)'
      when 'rimbo' then v_company_label = 'Rimbo — Mali / Niger'
      when 'stm' then v_company_label = 'STM — Mali / Niger'
      else false
    end;
  end if;

  if not v_company_exists then
    raise exception 'La compagnie de transport sélectionnée n’est pas disponible.';
  end if;

  return new;
end;
$$;

revoke all on function faso_mode.validate_special_order_transport()
  from public, anon, authenticated;

create unique index if not exists faso_order_items_unique_rfq_idx
  on faso_mode.order_items (rfq_id)
  where rfq_id is not null;

create index if not exists faso_orders_updated_at_idx
  on faso_mode.orders (updated_at desc, id);
create index if not exists faso_orders_user_phone_created_idx
  on faso_mode.orders (user_phone, created_at desc, id);
create index if not exists faso_orders_user_phone_updated_idx
  on faso_mode.orders (user_phone, updated_at desc, id);
create index if not exists faso_orders_stock_reserved_status_idx
  on faso_mode.orders (id)
  where status in ('awaiting_payment', 'payment_review', 'pending', 'confirmed');
create index if not exists faso_order_items_stock_reserved_product_idx
  on faso_mode.order_items (product_id, order_id, variant_id);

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
    and oi.product_id = any(p_product_ids)
  group by oi.product_id, oi.variant_id
$$;

revoke all on function faso_mode.get_reserved_order_stock(text[])
  from public, anon, authenticated;
grant execute on function faso_mode.get_reserved_order_stock(text[])
  to service_role;

revoke update on faso_mode.messages from authenticated;
grant update (read_at) on faso_mode.messages to authenticated;

drop policy if exists messages_insert_participant on faso_mode.messages;
create policy messages_insert_participant
  on faso_mode.messages for insert to authenticated
  with check (
    faso_mode.is_fasomode()
    or (
      sender_phone = faso_mode.current_profile_phone()
      and conversation_id = faso_mode.current_profile_phone()
      and (
        char_length(trim(content)) between 1 and 4000
        or coalesce(type, 'text') in (
          'image',
          'video',
          'product_link',
          'product_catalog',
          'order_summary',
          'rfq_request',
          'rfq_quote',
          'rfq_accepted',
          'rfq_declined'
        )
        or attachments is not null
      )
    )
  );

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime'
]::text[]
where id = 'faso-chat-attachments';
