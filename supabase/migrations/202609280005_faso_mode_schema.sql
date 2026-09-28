-- Generated from the live Faso Mode schema in gprjiaoawnhihtxgdepy on 2026-09-28.
-- Source catalog snapshot SHA-256: 13659c9fc8242b496656b2dacde710031978c2b1a2e63bc97c52d5598c3260a1.
-- Schema-only baseline. Business rows, Auth identities, and Storage objects are migrated separately.
-- RLS is preserved; legacy overbroad Storage policies are replaced with tenant-scoped bucket policies.
begin;
set local search_path = faso_mode, public, extensions;
create schema faso_mode;
revoke all on schema faso_mode from public;
grant usage on schema faso_mode to anon, authenticated, service_role;

create table faso_mode."addresses" (
  "id" text not null,
  "user_phone" text not null,
  "city" text not null,
  "city_id" text not null,
  "district" text,
  "district_id" text,
  "address" text not null,
  "address_id" text,
  "is_default" boolean default false not null,
  "created_at" timestamp with time zone default now() not null,
  constraint "addresses_pkey" PRIMARY KEY (id)
);
create table faso_mode."admin_gate_attempts" (
  "profile_id" uuid not null,
  "attempts" integer default 0 not null,
  "locked_until" timestamp with time zone,
  "updated_at" timestamp with time zone default now() not null,
  constraint "admin_gate_attempts_pkey" PRIMARY KEY (profile_id),
  constraint "admin_gate_attempts_profile_id_fkey" FOREIGN KEY (profile_id) REFERENCES auth.users(id) ON DELETE CASCADE
);
create table faso_mode."cart_items" (
  "id" uuid default gen_random_uuid() not null,
  "user_id" uuid not null,
  "line_key" text not null,
  "product_id" text not null,
  "variant_id" text,
  "quantity" integer not null,
  "product_snapshot" jsonb not null,
  "variant_snapshot" jsonb,
  "selected" boolean default true not null,
  "updated_at" timestamp with time zone default now() not null,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone default now() not null,
  "negotiated_unit_price" numeric,
  constraint "cart_items_pkey" PRIMARY KEY (id),
  constraint "cart_items_quantity_check" CHECK (quantity > 0),
  constraint "cart_items_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "cart_items_user_line_key_unique" UNIQUE (user_id, line_key)
);
create table faso_mode."ledger_entries" (
  "id" text not null,
  "type" text not null,
  "category" text not null,
  "amount" numeric not null,
  "description" text not null,
  "source" text,
  "payment_method" text,
  "reference_id" text,
  "product_id" text,
  "receipt_number" text,
  "created_at" timestamp with time zone default now() not null,
  constraint "ledger_entries_amount_check" CHECK (amount >= 0::numeric),
  constraint "ledger_entries_pkey" PRIMARY KEY (id),
  constraint "ledger_entries_type_check" CHECK (type = ANY (ARRAY['SALE'::text, 'EXPENSE'::text]))
);
create table faso_mode."messages" (
  "id" text not null,
  "conversation_id" text not null,
  "sender_phone" text not null,
  "content" text not null,
  "created_at" timestamp with time zone default now() not null,
  "read_at" timestamp with time zone,
  "type" text,
  "attachments" jsonb,
  "metadata" jsonb,
  constraint "messages_pkey" PRIMARY KEY (id)
);
create table faso_mode."notification_state" (
  "viewer" text default 'fasomode'::text not null,
  "last_seen_pending_count" integer default 0 not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "notification_state_pkey" PRIMARY KEY (viewer)
);
create table faso_mode."notifications" (
  "id" text not null,
  "viewer" text default 'fasomode'::text not null,
  "title" text not null,
  "body" text not null,
  "href" text,
  "order_id" text,
  "created_at" timestamp with time zone default now() not null,
  "read_at" timestamp with time zone,
  constraint "notifications_pkey" PRIMARY KEY (id)
);
create table faso_mode."orders" (
  "id" text not null,
  "user_phone" text not null,
  "customer_name" text,
  "subtotal" numeric default 0 not null,
  "delivery_fee" numeric default 0 not null,
  "total" numeric default 0 not null,
  "delivery" jsonb not null,
  "payment_method" text not null,
  "status" text default 'pending'::text not null,
  "package_details" jsonb,
  "cancel_reason" text,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "payment_deadline_at" timestamp with time zone,
  "payment_reference" text,
  "stock_reservation_id" text,
  "payment_proof_status" text default 'none'::text,
  "payment_proof_url" text,
  "payment_proof_reviews" jsonb default '[]'::jsonb not null,
  "tracking" jsonb,
  "promo_discount" numeric default 0 not null,
  constraint "orders_payment_proof_status_check" CHECK (payment_proof_status = ANY (ARRAY['none'::text, 'requested'::text, 'submitted'::text, 'approved'::text, 'rejected'::text])),
  constraint "orders_pkey" PRIMARY KEY (id)
);
create table faso_mode."order_items" (
  "id" text not null,
  "order_id" text not null,
  "product_id" text not null,
  "product_snapshot" jsonb not null,
  "quantity" integer not null,
  "created_at" timestamp with time zone default now() not null,
  "variant_id" text,
  constraint "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES faso_mode.orders(id) ON DELETE CASCADE,
  constraint "order_items_pkey" PRIMARY KEY (id),
  constraint "order_items_quantity_check" CHECK (quantity > 0)
);
create table faso_mode."products" (
  "id" text not null,
  "type" text not null,
  "title" text not null,
  "description" text default ''::text not null,
  "price" numeric default 0 not null,
  "images" jsonb default '[]'::jsonb not null,
  "category" text not null,
  "specs" jsonb default '{}'::jsonb not null,
  "stock_qty" integer default 0 not null,
  "stock_tracking_enabled" boolean default true not null,
  "stock_min_alert" integer default 5 not null,
  "is_active" boolean default true not null,
  "is_featured" boolean default false not null,
  "is_new_arrival" boolean default false not null,
  "wholesale_tiers" jsonb,
  "collection_ids" jsonb,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "sold_count" integer default 0 not null,
  "cost_price" numeric,
  constraint "products_cost_price_non_negative" CHECK (cost_price IS NULL OR cost_price >= 0::numeric),
  constraint "products_pkey" PRIMARY KEY (id)
);
create table faso_mode."profiles" (
  "id" uuid not null,
  "phone" text,
  "role" text default 'CLIENT'::text not null,
  "name" text,
  "first_name" text,
  "last_name" text,
  "city" text,
  "district" text,
  "address" text,
  "is_verified" boolean default false not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "city_id" text,
  "district_id" text,
  "email" text,
  "accepted_privacy_policy" boolean default false not null,
  constraint "profiles_email_key" UNIQUE (email),
  constraint "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint "profiles_phone_key" UNIQUE (phone),
  constraint "profiles_pkey" PRIMARY KEY (id),
  constraint "profiles_role_check" CHECK (role = ANY (ARRAY['FASOMODE'::text, 'CLIENT'::text]))
);
create table faso_mode."rfqs" (
  "id" uuid default gen_random_uuid() not null,
  "product_id" text,
  "product_title" text not null,
  "product_image" text,
  "quantity" integer not null,
  "buyer_phone" text not null,
  "buyer_name" text,
  "message" text,
  "status" text default 'pending'::text not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  "quoted_price" numeric,
  "quoted_at" timestamp with time zone,
  "quoted_by" text,
  "quote_note" text,
  "valid_until" timestamp with time zone,
  "accepted_at" timestamp with time zone,
  "request_data" jsonb,
  constraint "rfqs_pkey" PRIMARY KEY (id),
  constraint "rfqs_product_id_fkey" FOREIGN KEY (product_id) REFERENCES faso_mode.products(id) ON DELETE CASCADE,
  constraint "rfqs_quantity_check" CHECK (quantity > 0),
  constraint "rfqs_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'quoted'::text, 'accepted'::text, 'declined'::text, 'expired'::text, 'cancelled'::text]))
);
create table faso_mode."site_settings" (
  "id" text default 'main'::text not null,
  "store_name" text,
  "store_handle" text,
  "tagline" text,
  "announcement" text,
  "announcement_enabled" boolean,
  "hero_image_url" text,
  "logo_url" text,
  "theme_color" text,
  "theme_color_source" text,
  "cover_image_url" text,
  "shop_description" text,
  "banner_text" text,
  "show_recommended_section" boolean,
  "show_voir_tout" boolean,
  "payment_methods" jsonb,
  "station_handoff_mode" text,
  "payment_wallets" jsonb,
  "catalog_config" jsonb,
  "show_category_quick_grid" boolean,
  "show_collections" boolean,
  "show_promo_banner" boolean,
  "show_wishlist" boolean,
  "show_promo_banners" boolean,
  "promo_banner_compact" boolean,
  "promos" jsonb,
  "promo_end" text,
  "show_promo_section" boolean,
  "promo_duration_ms" bigint,
  "updated_at" timestamp with time zone default now() not null,
  "legal_company" text,
  "rccm" text,
  "ifu" text,
  "address_line" text,
  "special_order_config" jsonb,
  "transport_companies" jsonb,
  "transport_fee_rules" jsonb,
  "store_open" boolean default true not null,
  "store_hours_days" text,
  "store_hours_open" text,
  "store_hours_close" text,
  "contact_whatsapp" text,
  "special_orders_enabled" boolean default true not null,
  constraint "site_settings_pkey" PRIMARY KEY (id)
);
create table faso_mode."stock_items" (
  "id" text not null,
  "product_id" text not null,
  "variant_id" text,
  "label" text not null,
  "sku" text not null,
  "product_type" text not null,
  "collection_id" text,
  "quantity" integer default 0 not null,
  "min_alert" integer default 5 not null,
  "unit" text default 'piece'::text not null,
  "created_at" timestamp with time zone default now() not null,
  "updated_at" timestamp with time zone default now() not null,
  constraint "stock_items_min_alert_check" CHECK (min_alert >= 0),
  constraint "stock_items_pkey" PRIMARY KEY (id),
  constraint "stock_items_product_id_fkey" FOREIGN KEY (product_id) REFERENCES faso_mode.products(id) ON DELETE CASCADE,
  constraint "stock_items_quantity_check" CHECK (quantity >= 0)
);
create table faso_mode."stock_movements" (
  "id" text not null,
  "product_id" text not null,
  "type" text not null,
  "quantity" integer not null,
  "reason" text,
  "source" text not null,
  "unit_cost_price" numeric,
  "reference_id" text,
  "created_at" timestamp with time zone default now() not null,
  "variant_id" text,
  constraint "stock_movements_pkey" PRIMARY KEY (id),
  constraint "stock_movements_product_id_fkey" FOREIGN KEY (product_id) REFERENCES faso_mode.products(id) ON DELETE CASCADE,
  constraint "stock_movements_quantity_check" CHECK (quantity > 0),
  constraint "stock_movements_source_check" CHECK (source = ANY (ARRAY['MANUAL'::text, 'ORDER'::text, 'LOCAL_SALE'::text])),
  constraint "stock_movements_type_check" CHECK (type = ANY (ARRAY['IN'::text, 'OUT'::text]))
);
create table faso_mode."whatsapp_otp_challenges" (
  "id" uuid default gen_random_uuid() not null,
  "phone" text,
  "code_hash" text,
  "attempts" integer default 0 not null,
  "expires_at" timestamp with time zone not null,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone default now() not null,
  "challenge_id" text,
  "status" text default 'pending'::text not null,
  constraint "whatsapp_otp_challenges_attempts_check" CHECK (attempts >= 0),
  constraint "whatsapp_otp_challenges_pkey" PRIMARY KEY (id)
);

CREATE INDEX addresses_user_phone_idx ON faso_mode.addresses USING btree (user_phone);
CREATE INDEX cart_items_active_user_idx ON faso_mode.cart_items USING btree (user_id) WHERE (deleted_at IS NULL);
CREATE INDEX cart_items_user_updated_idx ON faso_mode.cart_items USING btree (user_id, updated_at DESC);
CREATE INDEX ledger_entries_created_at_idx ON faso_mode.ledger_entries USING btree (created_at DESC);
CREATE INDEX ledger_entries_type_idx ON faso_mode.ledger_entries USING btree (type);
CREATE INDEX messages_conversation_id_idx ON faso_mode.messages USING btree (conversation_id);
CREATE INDEX messages_created_at_idx ON faso_mode.messages USING btree (created_at);
CREATE INDEX messages_type_idx ON faso_mode.messages USING btree (type);
CREATE INDEX notifications_viewer_created_idx ON faso_mode.notifications USING btree (viewer, created_at DESC);
CREATE INDEX order_items_order_id_idx ON faso_mode.order_items USING btree (order_id);
CREATE INDEX order_items_product_variant_idx ON faso_mode.order_items USING btree (product_id, variant_id);
CREATE INDEX orders_created_at_idx ON faso_mode.orders USING btree (created_at DESC);
CREATE INDEX orders_payment_deadline_at_idx ON faso_mode.orders USING btree (payment_deadline_at) WHERE (payment_deadline_at IS NOT NULL);
CREATE INDEX orders_payment_proof_status_idx ON faso_mode.orders USING btree (payment_proof_status) WHERE ((payment_proof_status IS NOT NULL) AND (payment_proof_status <> 'none'::text));
CREATE INDEX orders_status_idx ON faso_mode.orders USING btree (status);
CREATE INDEX orders_tracking_gin_idx ON faso_mode.orders USING gin (tracking);
CREATE INDEX orders_user_phone_idx ON faso_mode.orders USING btree (user_phone);
CREATE INDEX products_active_idx ON faso_mode.products USING btree (is_active);
CREATE INDEX products_category_idx ON faso_mode.products USING btree (category);
CREATE INDEX profiles_phone_idx ON faso_mode.profiles USING btree (phone);
CREATE INDEX profiles_role_idx ON faso_mode.profiles USING btree (role);
CREATE INDEX rfqs_buyer_phone_idx ON faso_mode.rfqs USING btree (buyer_phone);
CREATE INDEX rfqs_created_at_idx ON faso_mode.rfqs USING btree (created_at DESC);
CREATE INDEX rfqs_product_id_idx ON faso_mode.rfqs USING btree (product_id);
CREATE INDEX rfqs_status_idx ON faso_mode.rfqs USING btree (status);
CREATE INDEX stock_items_product_id_idx ON faso_mode.stock_items USING btree (product_id);
CREATE UNIQUE INDEX stock_items_product_variant_uidx ON faso_mode.stock_items USING btree (product_id, COALESCE(variant_id, ''::text));
CREATE INDEX stock_movements_created_at_idx ON faso_mode.stock_movements USING btree (created_at DESC);
CREATE INDEX stock_movements_product_id_idx ON faso_mode.stock_movements USING btree (product_id);
CREATE INDEX stock_movements_product_variant_idx ON faso_mode.stock_movements USING btree (product_id, variant_id);
CREATE UNIQUE INDEX whatsapp_otp_challenges_challenge_id_idx ON faso_mode.whatsapp_otp_challenges USING btree (challenge_id) WHERE (challenge_id IS NOT NULL);
CREATE INDEX whatsapp_otp_challenges_expires_idx ON faso_mode.whatsapp_otp_challenges USING btree (expires_at);
CREATE INDEX whatsapp_otp_challenges_phone_created_idx ON faso_mode.whatsapp_otp_challenges USING btree (phone, created_at DESC);
CREATE INDEX whatsapp_otp_challenges_status_expires_idx ON faso_mode.whatsapp_otp_challenges USING btree (status, expires_at DESC);

CREATE OR REPLACE FUNCTION faso_mode.append_fasomode_notice(p_conversation_phone text, p_title text, p_lines jsonb, p_metadata jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'faso_mode'
AS $function$
declare
  v_caller_phone text := faso_mode.current_profile_phone();
  v_authorized boolean;
  v_line jsonb;
  v_pair jsonb;
  v_label text;
  v_value text;
  v_parts text[] := '{}';
  v_content text;
  v_row jsonb;
begin
  v_authorized := faso_mode.is_fasomode() or (v_caller_phone = p_conversation_phone);
  if not v_authorized then
    return null;
  end if;

  if p_conversation_phone is null or p_title is null or p_lines is null then
    return null;
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_pair := v_line - 0;
    v_label := coalesce(v_pair->>0, '');
    v_value := coalesce(v_pair->>1, '');
    if v_label = '' and v_value = '' then
      continue;
    end if;
    if v_value = '' then
      v_parts := array_append(v_parts, v_label);
    else
      v_parts := array_append(v_parts, v_label || ' : ' || v_value);
    end if;
  end loop;

  v_content := coalesce(p_title, '');
  if array_length(v_parts, 1) > 0 then
    v_content := v_content || E'\n' || array_to_string(v_parts, E'\n');
  end if;
  v_content := btrim(v_content);
  if char_length(v_content) = 0 then
    return null;
  end if;
  v_content := left(v_content, 3900);

  with inserted as (
    insert into faso_mode.messages (
      conversation_id,
      sender_phone,
      content,
      type,
      metadata,
      created_at
    )
    values (
      p_conversation_phone,
      '+22654020293',
      v_content,
      'text',
      p_metadata,
      now()
    )
    returning *
  )
  select to_jsonb(inserted)
  into v_row
  from inserted;

  return v_row;
end;
$function$
;
CREATE OR REPLACE FUNCTION faso_mode.current_profile_phone()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'faso_mode'
AS $function$
  SELECT phone FROM faso_mode.profiles WHERE id = auth.uid()
$function$
;
CREATE OR REPLACE FUNCTION faso_mode.current_user_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'faso_mode'
AS $function$
  SELECT role FROM faso_mode.profiles WHERE id = auth.uid()
$function$
;
CREATE OR REPLACE FUNCTION faso_mode.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'faso_mode'
AS $function$
BEGIN
  INSERT INTO faso_mode.profiles (id, phone, email, role, name, is_verified)
  VALUES (
    NEW.id,
    NULLIF(COALESCE(NEW.phone, NEW.raw_user_meta_data->>'phone', ''), ''),
    NEW.email,
    'CLIENT',
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', 'Client'),
    false
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$
;
CREATE OR REPLACE FUNCTION faso_mode.increment_product_sold(p_product_ids text[], p_deltas bigint[])
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'faso_mode'
AS $function$
  update faso_mode.products p
  set sold_count = greatest(0, p.sold_count + t.delta)
  from unnest(p_product_ids, p_deltas) as t(id, delta)
  where p.id = t.id;
$function$
;
CREATE OR REPLACE FUNCTION faso_mode.is_fasomode()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'faso_mode'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM faso_mode.profiles
    WHERE id = auth.uid() AND role = 'FASOMODE'
  )
$function$
;
CREATE OR REPLACE FUNCTION faso_mode.update_rfqs_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$
;

CREATE TRIGGER rfqs_updated_at BEFORE UPDATE ON rfqs FOR EACH ROW EXECUTE FUNCTION update_rfqs_updated_at();

alter table faso_mode."addresses" enable row level security;
alter table faso_mode."admin_gate_attempts" enable row level security;
alter table faso_mode."cart_items" enable row level security;
alter table faso_mode."ledger_entries" enable row level security;
alter table faso_mode."messages" enable row level security;
alter table faso_mode."notification_state" enable row level security;
alter table faso_mode."notifications" enable row level security;
alter table faso_mode."order_items" enable row level security;
alter table faso_mode."orders" enable row level security;
alter table faso_mode."products" enable row level security;
alter table faso_mode."profiles" enable row level security;
alter table faso_mode."rfqs" enable row level security;
alter table faso_mode."site_settings" enable row level security;
alter table faso_mode."stock_items" enable row level security;
alter table faso_mode."stock_movements" enable row level security;
alter table faso_mode."whatsapp_otp_challenges" enable row level security;

create policy "addresses_delete_participant" on faso_mode."addresses" as permissive for delete to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
create policy "addresses_insert_participant" on faso_mode."addresses" as permissive for insert to public with check (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
create policy "addresses_select_participant" on faso_mode."addresses" as permissive for select to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
create policy "addresses_update_participant" on faso_mode."addresses" as permissive for update to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode())) with check (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
create policy "cart_items_delete_own" on faso_mode."cart_items" as permissive for delete to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id));
create policy "cart_items_insert_own" on faso_mode."cart_items" as permissive for insert to "authenticated" with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "cart_items_select_own" on faso_mode."cart_items" as permissive for select to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id));
create policy "cart_items_update_own" on faso_mode."cart_items" as permissive for update to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
create policy "ledger_entries_fasomode_all" on faso_mode."ledger_entries" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
create policy "messages_insert_participant" on faso_mode."messages" as permissive for insert to "authenticated" with check ((faso_mode.is_fasomode() OR ((sender_phone = faso_mode.current_profile_phone()) AND (conversation_id = faso_mode.current_profile_phone()) AND (((char_length(TRIM(BOTH FROM content)) >= 1) AND (char_length(TRIM(BOTH FROM content)) <= 4000)) OR (COALESCE(type, 'text'::text) = ANY (ARRAY['image'::text, 'video'::text, 'product_link'::text, 'order_summary'::text, 'rfq_request'::text, 'rfq_quote'::text])) OR (attachments IS NOT NULL)))));
create policy "messages_select_participant" on faso_mode."messages" as permissive for select to "authenticated" using ((faso_mode.is_fasomode() OR (conversation_id = faso_mode.current_profile_phone())));
create policy "messages_update_read" on faso_mode."messages" as permissive for update to "authenticated" using ((faso_mode.is_fasomode() OR (conversation_id = faso_mode.current_profile_phone()))) with check ((faso_mode.is_fasomode() OR (conversation_id = faso_mode.current_profile_phone())));
create policy "notification_state_fasomode_all" on faso_mode."notification_state" as permissive for all to "authenticated" using (((viewer = 'fasomode'::text) AND (EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text)))))) with check (((viewer = 'fasomode'::text) AND (EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text))))));
create policy "notifications_fasomode_all" on faso_mode."notifications" as permissive for all to "authenticated" using (((viewer = 'fasomode'::text) AND (EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text)))))) with check (((viewer = 'fasomode'::text) AND (EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text))))));
create policy "order_items_fasomode_all" on faso_mode."order_items" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
create policy "order_items_select" on faso_mode."order_items" as permissive for select to public using ((EXISTS ( SELECT 1
   FROM faso_mode.orders o
  WHERE ((o.id = order_items.order_id) AND ((o.user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode())))));
create policy "orders_select_own" on faso_mode."orders" as permissive for select to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
create policy "orders_update_fasomode" on faso_mode."orders" as permissive for update to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
create policy "products_fasomode_all" on faso_mode."products" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
create policy "products_select_active" on faso_mode."products" as permissive for select to public using (((is_active = true) OR faso_mode.is_fasomode()));
create policy "profiles_insert_own_client" on faso_mode."profiles" as permissive for insert to "authenticated" with check (((id = auth.uid()) AND (role = 'CLIENT'::text)));
create policy "profiles_select_own" on faso_mode."profiles" as permissive for select to public using (((( SELECT auth.uid() AS uid) = id) OR faso_mode.is_fasomode()));
create policy "profiles_update_own_safe" on faso_mode."profiles" as permissive for update to "authenticated" using (((id = auth.uid()) AND (role = 'CLIENT'::text))) with check (((id = auth.uid()) AND (role = 'CLIENT'::text) AND (phone = faso_mode.current_profile_phone())));
create policy "rfqs_client_delete_own" on faso_mode."rfqs" as permissive for delete to public using ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
create policy "rfqs_client_insert_own" on faso_mode."rfqs" as permissive for insert to public with check ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
create policy "rfqs_client_select_own" on faso_mode."rfqs" as permissive for select to public using ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
create policy "rfqs_client_update_own" on faso_mode."rfqs" as permissive for update to public using ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone()))) with check ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
create policy "site_settings_delete" on faso_mode."site_settings" as permissive for delete to "authenticated" using ((EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text)))));
create policy "site_settings_insert" on faso_mode."site_settings" as permissive for insert to "authenticated" with check ((EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text)))));
create policy "site_settings_select" on faso_mode."site_settings" as permissive for select to public using (true);
create policy "site_settings_update" on faso_mode."site_settings" as permissive for update to "authenticated" using ((EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text))))) with check ((EXISTS ( SELECT 1
   FROM faso_mode.profiles
  WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'FASOMODE'::text)))));
create policy "stock_items_fasomode_all" on faso_mode."stock_items" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
create policy "stock_movements_fasomode_all" on faso_mode."stock_movements" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());

grant all privileges on all tables in schema faso_mode to anon, authenticated, service_role;
grant all privileges on all sequences in schema faso_mode to anon, authenticated, service_role;
grant execute on all functions in schema faso_mode to anon, authenticated, service_role;
alter default privileges for role postgres in schema faso_mode grant all privileges on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema faso_mode grant all privileges on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema faso_mode grant execute on functions to anon, authenticated, service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('faso-product-images', 'faso-product-images', true, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif']),
  ('faso-payment-proofs', 'faso-payment-proofs', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif']),
  ('faso-chat-attachments', 'faso-chat-attachments', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;
create trigger faso_mode_on_auth_user_created after insert on auth.users
  for each row execute function faso_mode.handle_new_user();

create policy "Faso Mode public reads product images" on storage.objects for select to anon, authenticated using (bucket_id = 'faso-product-images');
create policy "Faso Mode uploads product images" on storage.objects for insert to authenticated with check (bucket_id = 'faso-product-images' and faso_mode.is_fasomode());
create policy "Faso Mode updates product images" on storage.objects for update to authenticated using (bucket_id = 'faso-product-images' and faso_mode.is_fasomode()) with check (bucket_id = 'faso-product-images' and faso_mode.is_fasomode());
create policy "Faso Mode deletes product images" on storage.objects for delete to authenticated using (bucket_id = 'faso-product-images' and faso_mode.is_fasomode());
create policy "Faso Mode owner or admin reads chat attachments" on storage.objects for select to authenticated using (bucket_id = 'faso-chat-attachments' and ((storage.foldername(name))[1] = faso_mode.current_profile_phone() or faso_mode.is_fasomode()));
create policy "Faso Mode owner or admin uploads chat attachments" on storage.objects for insert to authenticated with check (bucket_id = 'faso-chat-attachments' and ((storage.foldername(name))[1] = faso_mode.current_profile_phone() or faso_mode.is_fasomode()));
create policy "Faso Mode owner or admin reads payment proofs" on storage.objects for select to authenticated using (bucket_id = 'faso-payment-proofs' and (faso_mode.is_fasomode() or exists (select 1 from faso_mode.orders o where o.id = split_part(objects.name, '/', 1) and o.user_phone = faso_mode.current_profile_phone())));
create policy "Faso Mode order participants upload payment proofs" on storage.objects for insert to authenticated with check (bucket_id = 'faso-payment-proofs' and (faso_mode.is_fasomode() or exists (select 1 from faso_mode.orders o where o.id = split_part(objects.name, '/', 1) and o.user_phone = faso_mode.current_profile_phone())));

do $$ declare v_table text; begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach v_table in array array['addresses', 'cart_items', 'ledger_entries', 'messages', 'notifications', 'order_items', 'orders', 'products', 'site_settings', 'stock_movements'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='faso_mode' and tablename=v_table) then
      execute format('alter publication supabase_realtime add table faso_mode.%I',v_table);
    end if;
  end loop;
end; $$;
commit;
