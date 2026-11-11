# Inventaire RLS/policies/grants (extrait automatique)

Généré depuis `supabase/migrations/*.sql` (lignes pertinentes). À valider sur une base de test avant toute migration corrective.

```text
202609280001_platform_schema.sql:8: alter table public.sites enable row level security; alter table public.site_credentials enable row level security; alter table public.announcements enable row level security; alter table public.tickets enable row level security; alter table
202609280002_shared_tenant_foundation.sql:22: alter table public.tenants enable row level security;
202609280002_shared_tenant_foundation.sql:23: alter table public.tenant_memberships enable row level security;
202609280002_shared_tenant_foundation.sql:25: revoke all on public.tenants, public.tenant_memberships from anon, authenticated;
202609280002_shared_tenant_foundation.sql:26: grant select on public.tenants to anon, authenticated;
202609280002_shared_tenant_foundation.sql:27: grant select on public.tenant_memberships to authenticated;
202609280002_shared_tenant_foundation.sql:29: create policy "public reads active tenants"
202609280002_shared_tenant_foundation.sql:33: create policy "members read their tenant memberships"
202609280002_shared_tenant_foundation.sql:44: security definer
202609280002_shared_tenant_foundation.sql:59: revoke all on function public.has_tenant_role(uuid, text[]) from public, anon;
202609280002_shared_tenant_foundation.sql:60: grant execute on function public.has_tenant_role(uuid, text[]) to authenticated;
202609280003_royal_shop_schema.sql:169: returns boolean language sql stable security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:177: returns trigger language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:201: returns trigger language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:217: alter table royal_shop.profiles enable row level security;
202609280003_royal_shop_schema.sql:218: alter table royal_shop.cities enable row level security;
202609280003_royal_shop_schema.sql:219: alter table royal_shop.neighborhoods enable row level security;
202609280003_royal_shop_schema.sql:220: alter table royal_shop.categories enable row level security;
202609280003_royal_shop_schema.sql:221: alter table royal_shop.transport_companies enable row level security;
202609280003_royal_shop_schema.sql:222: alter table royal_shop.products enable row level security;
202609280003_royal_shop_schema.sql:223: alter table royal_shop.orders enable row level security;
202609280003_royal_shop_schema.sql:224: alter table royal_shop.order_items enable row level security;
202609280003_royal_shop_schema.sql:225: alter table royal_shop.payment_methods enable row level security;
202609280003_royal_shop_schema.sql:226: alter table royal_shop.payment_proofs enable row level security;
202609280003_royal_shop_schema.sql:227: alter table royal_shop.settings enable row level security;
202609280003_royal_shop_schema.sql:229: create policy "profile owner or admin reads profile" on royal_shop.profiles
202609280003_royal_shop_schema.sql:231: create policy "profile owner updates own details" on royal_shop.profiles
202609280003_royal_shop_schema.sql:234: create policy "admin manages profiles" on royal_shop.profiles
202609280003_royal_shop_schema.sql:238: create policy "public reads active products" on royal_shop.products
202609280003_royal_shop_schema.sql:240: create policy "admin manages products" on royal_shop.products
202609280003_royal_shop_schema.sql:243: create policy "public reads categories" on royal_shop.categories
202609280003_royal_shop_schema.sql:244: for select to anon, authenticated using (true);
202609280003_royal_shop_schema.sql:245: create policy "admin manages categories" on royal_shop.categories
202609280003_royal_shop_schema.sql:248: create policy "public reads cities" on royal_shop.cities
202609280003_royal_shop_schema.sql:249: for select to anon, authenticated using (true);
202609280003_royal_shop_schema.sql:250: create policy "admin manages cities" on royal_shop.cities
202609280003_royal_shop_schema.sql:253: create policy "public reads neighborhoods" on royal_shop.neighborhoods
202609280003_royal_shop_schema.sql:254: for select to anon, authenticated using (true);
202609280003_royal_shop_schema.sql:255: create policy "admin manages neighborhoods" on royal_shop.neighborhoods
202609280003_royal_shop_schema.sql:258: create policy "public reads active carriers" on royal_shop.transport_companies
202609280003_royal_shop_schema.sql:260: create policy "admin manages carriers" on royal_shop.transport_companies
202609280003_royal_shop_schema.sql:263: create policy "public reads active payment methods" on royal_shop.payment_methods
202609280003_royal_shop_schema.sql:265: create policy "admin manages payment methods" on royal_shop.payment_methods
202609280003_royal_shop_schema.sql:268: create policy "public reads shop settings" on royal_shop.settings
202609280003_royal_shop_schema.sql:269: for select to anon, authenticated using (true);
202609280003_royal_shop_schema.sql:270: create policy "admin manages shop settings" on royal_shop.settings
202609280003_royal_shop_schema.sql:274: create policy "customer or admin reads orders" on royal_shop.orders
202609280003_royal_shop_schema.sql:276: create policy "admin updates orders" on royal_shop.orders
202609280003_royal_shop_schema.sql:279: create policy "owner or admin reads order items" on royal_shop.order_items
202609280003_royal_shop_schema.sql:284: create policy "owner or admin reads payment proofs" on royal_shop.payment_proofs
202609280003_royal_shop_schema.sql:289: create policy "admin reviews payment proofs" on royal_shop.payment_proofs
202609280003_royal_shop_schema.sql:301: returns uuid language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:378: returns void language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:424: returns void language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:452: returns void language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:474: language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:497: grant execute on function royal_shop.place_order(uuid, uuid, royal_shop.delivery_type, uuid, text, jsonb) to authenticated;
202609280003_royal_shop_schema.sql:498: grant execute on function royal_shop.submit_payment_proof(uuid, text, uuid) to authenticated;
202609280003_royal_shop_schema.sql:499: grant execute on function royal_shop.review_payment_proof(uuid, boolean, text) to authenticated;
202609280003_royal_shop_schema.sql:500: grant execute on function royal_shop.update_store_delivery_settings(uuid, numeric, text, text) to authenticated;
202609280003_royal_shop_schema.sql:501: grant execute on function royal_shop.admin_dashboard_stats() to authenticated;
202609280003_royal_shop_schema.sql:509: create policy "Royal Shop public reads product photos" on storage.objects
202609280003_royal_shop_schema.sql:511: create policy "Royal Shop admin uploads product photos" on storage.objects
202609280003_royal_shop_schema.sql:515: create policy "Royal Shop admin changes product photos" on storage.objects
202609280003_royal_shop_schema.sql:519: create policy "Royal Shop admin deletes product photos" on storage.objects
202609280003_royal_shop_schema.sql:523: create policy "Royal Shop customer uploads own proof" on storage.objects
202609280003_royal_shop_schema.sql:534: create policy "Royal Shop customer or admin reads proof" on storage.objects
202609280003_royal_shop_schema.sql:540: grant usage on schema royal_shop to anon, authenticated;
202609280003_royal_shop_schema.sql:543: grant select on royal_shop.profiles, royal_shop.orders, royal_shop.order_items, royal_shop.payment_proofs to authenticated;
202609280003_royal_shop_schema.sql:544: grant update (full_name, default_city_id, default_neighborhood_id) on royal_shop.profiles to authenticated;
202609280003_royal_shop_schema.sql:547: grant update on royal_shop.orders, royal_shop.payment_proofs to authenticated;
202609280003_royal_shop_schema.sql:559: alter table royal_shop.auth_rate_limit_events enable row level security;
202609280003_royal_shop_schema.sql:567: security definer
202609280003_royal_shop_schema.sql:594: grant execute on function royal_shop.consume_auth_rate_limit(text, text) to service_role;
202609280003_royal_shop_schema.sql:635: grant update (phone_number) on royal_shop.profiles to authenticated;
202609280003_royal_shop_schema.sql:679: returns void language plpgsql security definer set search_path = '' as $$
202609280003_royal_shop_schema.sql:698: grant execute on function royal_shop.save_order_contact_phone(uuid, text) to authenticated;
202609280003_royal_shop_schema.sql:729: security definer
202609280003_royal_shop_schema.sql:767: security definer
202609280003_royal_shop_schema.sql:799: grant execute on function royal_shop.update_store_delivery_settings(uuid, numeric, text, text, text) to authenticated;
202609280003_royal_shop_schema.sql:816: grant usage on schema royal_shop to anon, authenticated;
202609280003_royal_shop_schema.sql:817: grant execute on function royal_shop.tenant_id() to anon, authenticated;
202609280004_royal_shop_service_role_privileges.sql:1: grant usage on schema royal_shop to service_role;
202609280004_royal_shop_service_role_privileges.sql:2: grant all privileges on all tables in schema royal_shop to service_role;
202609280004_royal_shop_service_role_privileges.sql:3: grant all privileges on all sequences in schema royal_shop to service_role;
202609280004_royal_shop_service_role_privileges.sql:4: grant execute on all functions in schema royal_shop to service_role;
202609280004_royal_shop_service_role_privileges.sql:7: grant all privileges on tables to service_role;
202609280004_royal_shop_service_role_privileges.sql:9: grant all privileges on sequences to service_role;
202609280004_royal_shop_service_role_privileges.sql:11: grant execute on functions to service_role;
202609280005_faso_mode_schema.sql:9: grant usage on schema faso_mode to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:337: SECURITY DEFINER
202609280005_faso_mode_schema.sql:414: STABLE SECURITY DEFINER
202609280005_faso_mode_schema.sql:423: STABLE SECURITY DEFINER
202609280005_faso_mode_schema.sql:432: SECURITY DEFINER
202609280005_faso_mode_schema.sql:453: SECURITY DEFINER
202609280005_faso_mode_schema.sql:465: STABLE SECURITY DEFINER
202609280005_faso_mode_schema.sql:487: alter table faso_mode."addresses" enable row level security;
202609280005_faso_mode_schema.sql:488: alter table faso_mode."admin_gate_attempts" enable row level security;
202609280005_faso_mode_schema.sql:489: alter table faso_mode."cart_items" enable row level security;
202609280005_faso_mode_schema.sql:490: alter table faso_mode."ledger_entries" enable row level security;
202609280005_faso_mode_schema.sql:491: alter table faso_mode."messages" enable row level security;
202609280005_faso_mode_schema.sql:492: alter table faso_mode."notification_state" enable row level security;
202609280005_faso_mode_schema.sql:493: alter table faso_mode."notifications" enable row level security;
202609280005_faso_mode_schema.sql:494: alter table faso_mode."order_items" enable row level security;
202609280005_faso_mode_schema.sql:495: alter table faso_mode."orders" enable row level security;
202609280005_faso_mode_schema.sql:496: alter table faso_mode."products" enable row level security;
202609280005_faso_mode_schema.sql:497: alter table faso_mode."profiles" enable row level security;
202609280005_faso_mode_schema.sql:498: alter table faso_mode."rfqs" enable row level security;
202609280005_faso_mode_schema.sql:499: alter table faso_mode."site_settings" enable row level security;
202609280005_faso_mode_schema.sql:500: alter table faso_mode."stock_items" enable row level security;
202609280005_faso_mode_schema.sql:501: alter table faso_mode."stock_movements" enable row level security;
202609280005_faso_mode_schema.sql:502: alter table faso_mode."whatsapp_otp_challenges" enable row level security;
202609280005_faso_mode_schema.sql:504: create policy "addresses_delete_participant" on faso_mode."addresses" as permissive for delete to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
202609280005_faso_mode_schema.sql:505: create policy "addresses_insert_participant" on faso_mode."addresses" as permissive for insert to public with check (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
202609280005_faso_mode_schema.sql:506: create policy "addresses_select_participant" on faso_mode."addresses" as permissive for select to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
202609280005_faso_mode_schema.sql:507: create policy "addresses_update_participant" on faso_mode."addresses" as permissive for update to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode())) with check (((user_phone = faso_mode.current_prof
202609280005_faso_mode_schema.sql:508: create policy "cart_items_delete_own" on faso_mode."cart_items" as permissive for delete to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id));
202609280005_faso_mode_schema.sql:509: create policy "cart_items_insert_own" on faso_mode."cart_items" as permissive for insert to "authenticated" with check ((( SELECT auth.uid() AS uid) = user_id));
202609280005_faso_mode_schema.sql:510: create policy "cart_items_select_own" on faso_mode."cart_items" as permissive for select to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id));
202609280005_faso_mode_schema.sql:511: create policy "cart_items_update_own" on faso_mode."cart_items" as permissive for update to "authenticated" using ((( SELECT auth.uid() AS uid) = user_id)) with check ((( SELECT auth.uid() AS uid) = user_id));
202609280005_faso_mode_schema.sql:512: create policy "ledger_entries_fasomode_all" on faso_mode."ledger_entries" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:513: create policy "messages_insert_participant" on faso_mode."messages" as permissive for insert to "authenticated" with check ((faso_mode.is_fasomode() OR ((sender_phone = faso_mode.current_profile_phone()) AND (conversation_id = faso_mode.cur
202609280005_faso_mode_schema.sql:514: create policy "messages_select_participant" on faso_mode."messages" as permissive for select to "authenticated" using ((faso_mode.is_fasomode() OR (conversation_id = faso_mode.current_profile_phone())));
202609280005_faso_mode_schema.sql:515: create policy "messages_update_read" on faso_mode."messages" as permissive for update to "authenticated" using ((faso_mode.is_fasomode() OR (conversation_id = faso_mode.current_profile_phone()))) with check ((faso_mode.is_fasomode() OR (con
202609280005_faso_mode_schema.sql:516: create policy "notification_state_fasomode_all" on faso_mode."notification_state" as permissive for all to "authenticated" using (((viewer = 'fasomode'::text) AND (EXISTS ( SELECT 1
202609280005_faso_mode_schema.sql:521: create policy "notifications_fasomode_all" on faso_mode."notifications" as permissive for all to "authenticated" using (((viewer = 'fasomode'::text) AND (EXISTS ( SELECT 1
202609280005_faso_mode_schema.sql:526: create policy "order_items_fasomode_all" on faso_mode."order_items" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:527: create policy "order_items_select" on faso_mode."order_items" as permissive for select to public using ((EXISTS ( SELECT 1
202609280005_faso_mode_schema.sql:530: create policy "orders_select_own" on faso_mode."orders" as permissive for select to public using (((user_phone = faso_mode.current_profile_phone()) OR faso_mode.is_fasomode()));
202609280005_faso_mode_schema.sql:531: create policy "orders_update_fasomode" on faso_mode."orders" as permissive for update to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:532: create policy "products_fasomode_all" on faso_mode."products" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:533: create policy "products_select_active" on faso_mode."products" as permissive for select to public using (((is_active = true) OR faso_mode.is_fasomode()));
202609280005_faso_mode_schema.sql:534: create policy "profiles_insert_own_client" on faso_mode."profiles" as permissive for insert to "authenticated" with check (((id = auth.uid()) AND (role = 'CLIENT'::text)));
202609280005_faso_mode_schema.sql:535: create policy "profiles_select_own" on faso_mode."profiles" as permissive for select to public using (((( SELECT auth.uid() AS uid) = id) OR faso_mode.is_fasomode()));
202609280005_faso_mode_schema.sql:536: create policy "profiles_update_own_safe" on faso_mode."profiles" as permissive for update to "authenticated" using (((id = auth.uid()) AND (role = 'CLIENT'::text))) with check (((id = auth.uid()) AND (role = 'CLIENT'::text) AND (phone = fas
202609280005_faso_mode_schema.sql:537: create policy "rfqs_client_delete_own" on faso_mode."rfqs" as permissive for delete to public using ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
202609280005_faso_mode_schema.sql:538: create policy "rfqs_client_insert_own" on faso_mode."rfqs" as permissive for insert to public with check ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
202609280005_faso_mode_schema.sql:539: create policy "rfqs_client_select_own" on faso_mode."rfqs" as permissive for select to public using ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone())));
202609280005_faso_mode_schema.sql:540: create policy "rfqs_client_update_own" on faso_mode."rfqs" as permissive for update to public using ((faso_mode.is_fasomode() OR (buyer_phone = faso_mode.current_profile_phone()))) with check ((faso_mode.is_fasomode() OR (buyer_phone = faso
202609280005_faso_mode_schema.sql:541: create policy "site_settings_delete" on faso_mode."site_settings" as permissive for delete to "authenticated" using ((EXISTS ( SELECT 1
202609280005_faso_mode_schema.sql:544: create policy "site_settings_insert" on faso_mode."site_settings" as permissive for insert to "authenticated" with check ((EXISTS ( SELECT 1
202609280005_faso_mode_schema.sql:547: create policy "site_settings_select" on faso_mode."site_settings" as permissive for select to public using (true);
202609280005_faso_mode_schema.sql:548: create policy "site_settings_update" on faso_mode."site_settings" as permissive for update to "authenticated" using ((EXISTS ( SELECT 1
202609280005_faso_mode_schema.sql:553: create policy "stock_items_fasomode_all" on faso_mode."stock_items" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:554: create policy "stock_movements_fasomode_all" on faso_mode."stock_movements" as permissive for all to public using (faso_mode.is_fasomode()) with check (faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:556: grant all privileges on all tables in schema faso_mode to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:557: grant all privileges on all sequences in schema faso_mode to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:558: grant execute on all functions in schema faso_mode to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:559: alter default privileges for role postgres in schema faso_mode grant all privileges on tables to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:560: alter default privileges for role postgres in schema faso_mode grant all privileges on sequences to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:561: alter default privileges for role postgres in schema faso_mode grant execute on functions to anon, authenticated, service_role;
202609280005_faso_mode_schema.sql:571: create policy "Faso Mode public reads product images" on storage.objects for select to anon, authenticated using (bucket_id = 'faso-product-images');
202609280005_faso_mode_schema.sql:572: create policy "Faso Mode uploads product images" on storage.objects for insert to authenticated with check (bucket_id = 'faso-product-images' and faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:573: create policy "Faso Mode updates product images" on storage.objects for update to authenticated using (bucket_id = 'faso-product-images' and faso_mode.is_fasomode()) with check (bucket_id = 'faso-product-images' and faso_mode.is_fasomode())
202609280005_faso_mode_schema.sql:574: create policy "Faso Mode deletes product images" on storage.objects for delete to authenticated using (bucket_id = 'faso-product-images' and faso_mode.is_fasomode());
202609280005_faso_mode_schema.sql:575: create policy "Faso Mode owner or admin reads chat attachments" on storage.objects for select to authenticated using (bucket_id = 'faso-chat-attachments' and ((storage.foldername(name))[1] = faso_mode.current_profile_phone() or faso_mode.is
202609280005_faso_mode_schema.sql:576: create policy "Faso Mode owner or admin uploads chat attachments" on storage.objects for insert to authenticated with check (bucket_id = 'faso-chat-attachments' and ((storage.foldername(name))[1] = faso_mode.current_profile_phone() or faso_
202609280005_faso_mode_schema.sql:577: create policy "Faso Mode owner or admin reads payment proofs" on storage.objects for select to authenticated using (bucket_id = 'faso-payment-proofs' and (faso_mode.is_fasomode() or exists (select 1 from faso_mode.orders o where o.id = spli
202609280005_faso_mode_schema.sql:578: create policy "Faso Mode order participants upload payment proofs" on storage.objects for insert to authenticated with check (bucket_id = 'faso-payment-proofs' and (faso_mode.is_fasomode() or exists (select 1 from faso_mode.orders o where o
202609280006_agency_catalog.sql:33: alter table public.agency_settings enable row level security;
202609280006_agency_catalog.sql:34: alter table public.agency_offers enable row level security;
202609280006_agency_catalog.sql:35: revoke all on public.agency_settings from anon, authenticated;
202609280006_agency_catalog.sql:36: revoke all on public.agency_offers from anon, authenticated;
202609290001_tenant_scoped_signup.sql:19: returns trigger language plpgsql security definer set search_path = '' as $$
202609290002_mgs_account_core.sql:69: alter table public.mgs_profiles enable row level security;
202609290002_mgs_account_core.sql:70: alter table public.mgs_account_stores enable row level security;
202609290002_mgs_account_core.sql:74: revoke all on public.mgs_profiles from anon, authenticated;
202609290002_mgs_account_core.sql:75: revoke all on public.mgs_account_stores from anon, authenticated;
202609290002_mgs_account_core.sql:77: grant select on public.mgs_profiles to authenticated;
202609290002_mgs_account_core.sql:78: grant select on public.mgs_account_stores to authenticated;
202609290002_mgs_account_core.sql:80: drop policy if exists "clients read their own MGS profile" on public.mgs_profiles;
202609290002_mgs_account_core.sql:81: create policy "clients read their own MGS profile"
202609290002_mgs_account_core.sql:87: drop policy if exists "clients update their own MGS profile" on public.mgs_profiles;
202609290002_mgs_account_core.sql:88: create policy "clients update their own MGS profile"
202609290002_mgs_account_core.sql:93: drop policy if exists "clients read their own store history" on public.mgs_account_stores;
202609290002_mgs_account_core.sql:94: create policy "clients read their own store history"
202609290002_mgs_account_core.sql:109: security definer
202609290002_mgs_account_core.sql:119: revoke all on function public.mgs_account_for(uuid) from public, anon;
202609290002_mgs_account_core.sql:120: grant execute on function public.mgs_account_for(uuid) to service_role;
202609290002_mgs_account_core.sql:130: security definer
202609290002_mgs_account_core.sql:153: revoke all on function public.mgs_ensure_profile() from public, anon;
202609290002_mgs_account_core.sql:154: grant execute on function public.mgs_ensure_profile() to authenticated;
202609290002_mgs_account_core.sql:172: security definer
202609290002_mgs_account_core.sql:180: revoke all on function public.my_mgs_profile() from public, anon;
202609290002_mgs_account_core.sql:181: grant execute on function public.my_mgs_profile() to authenticated;
202609290002_mgs_account_core.sql:196: security definer
202609290002_mgs_account_core.sql:237: revoke all on function public.mgs_sync_identity(text, text, text, text) from public, anon;
202609290002_mgs_account_core.sql:238: grant execute on function public.mgs_sync_identity(text, text, text, text) to authenticated;
202609290002_mgs_account_core.sql:247: security definer
202609290002_mgs_account_core.sql:256: revoke all on function public.mgs_record_order(uuid, uuid) from public, anon, authenticated;
202609290002_mgs_account_core.sql:257: grant execute on function public.mgs_record_order(uuid, uuid) to service_role;
202609290003_mgs_account_stores.sql:42: security definer
202609290003_mgs_account_stores.sql:75: security definer
202609290003_mgs_account_stores.sql:92: grant execute on function royal_shop.my_mgs_orders() to authenticated;
202609290003_mgs_account_stores.sql:118: security definer
202609290003_mgs_account_stores.sql:142: grant execute on function faso_mode.mgs_profile_for_phone(text) to service_role;
202609290003_mgs_account_stores.sql:152: security definer
202609290003_mgs_account_stores.sql:190: security definer
202609290003_mgs_account_stores.sql:207: grant execute on function faso_mode.my_mgs_orders() to authenticated;
202609290003_mgs_account_stores.sql:227: security definer
202609290003_mgs_account_stores.sql:235: revoke all on function public.my_mgs_orders() from public, anon;
202609290003_mgs_account_stores.sql:236: grant execute on function public.my_mgs_orders() to authenticated;
202609290003_mgs_account_stores.sql:251: security definer
202609290003_mgs_account_stores.sql:275: revoke all on function public.my_mgs_stores() from public, anon;
202609290003_mgs_account_stores.sql:276: grant execute on function public.my_mgs_stores() to authenticated;
202609290004_mgs_account_automatic.sql:27: security definer
202609290004_mgs_account_automatic.sql:43: revoke all on function public.mgs_ensure_profile_for(uuid) from public, anon, authenticated;
202609290004_mgs_account_automatic.sql:44: grant execute on function public.mgs_ensure_profile_for(uuid) to service_role;
202609290004_mgs_account_automatic.sql:53: security definer
202609290004_mgs_account_automatic.sql:63: revoke all on function public.mgs_site_for_tenant(uuid) from public, anon, authenticated;
202609290004_mgs_account_automatic.sql:64: grant execute on function public.mgs_site_for_tenant(uuid) to service_role;
202609290004_mgs_account_automatic.sql:73: security definer
202609290004_mgs_account_automatic.sql:95: revoke all on function public.mgs_note_order(uuid, uuid) from public, anon, authenticated;
202609290004_mgs_account_automatic.sql:96: grant execute on function public.mgs_note_order(uuid, uuid) to service_role;
202609290004_mgs_account_automatic.sql:103: security definer
202609290004_mgs_account_automatic.sql:130: security definer
202609290007_platform_admins.sql:35: alter table public.platform_admins enable row level security;
202609290007_platform_admins.sql:37: drop policy if exists platform_admins_lire_soi_meme on public.platform_admins;
202609290007_platform_admins.sql:38: create policy platform_admins_lire_soi_meme
202609290007_platform_admins.sql:44: revoke insert, update, delete, truncate on public.platform_admins from anon, authenticated;
202609290007_platform_admins.sql:47: -- SECURITY DEFINER car les schemas clients n'ont pas les droits de lecture
202609290007_platform_admins.sql:53: security definer
202609290007_platform_admins.sql:70: security definer
202609290007_platform_admins.sql:85: security definer
202609290008_site_admins.sql:13: -- SECURITY DEFINER : les schemas clients n'ont pas les droits de lecture sur
202609290008_site_admins.sql:19: security definer
202609290008_site_admins.sql:32: revoke all on function public.is_tenant_admin(text) from public, anon;
202609290008_site_admins.sql:33: grant execute on function public.is_tenant_admin(text) to authenticated;
202609290008_site_admins.sql:47: security definer
202609290008_site_admins.sql:63: security definer
202609290008_site_admins.sql:84: -- Elle est en SECURITY DEFINER et son execution n'est accordee a personne d'autre
202609290008_site_admins.sql:103: security definer
202609290008_site_admins.sql:122: revoke all on function public.admin_roster() from public, anon, authenticated;
202609290008_site_admins.sql:131: security definer
202609290008_site_admins.sql:140: revoke all on function public.user_id_par_email(text) from public, anon, authenticated;
202609290010_billing.sql:139: alter table public.billing_plans enable row level security;
202609290010_billing.sql:140: alter table public.billing_subscriptions enable row level security;
202609290010_billing.sql:141: alter table public.billing_invoices enable row level security;
202609290010_billing.sql:142: alter table public.billing_invoice_lines enable row level security;
202609290010_billing.sql:143: alter table public.billing_settings enable row level security;
202609290010_billing.sql:145: revoke all on public.billing_plans from anon, authenticated;
202609290010_billing.sql:146: revoke all on public.billing_subscriptions from anon, authenticated;
202609290010_billing.sql:147: revoke all on public.billing_invoices from anon, authenticated;
202609290010_billing.sql:148: revoke all on public.billing_invoice_lines from anon, authenticated;
202609290010_billing.sql:149: revoke all on public.billing_settings from anon, authenticated;
202609290010_billing.sql:187: security definer
202609290010_billing.sql:199: revoke all on function public.next_invoice_number(text) from public, anon, authenticated;
202609290010_billing.sql:208: security definer
202609290010_billing.sql:214: revoke all on function public.billing_requires_active_subscription() from public, anon;
202609290010_billing.sql:215: grant execute on function public.billing_requires_active_subscription() to authenticated;
202609290010_billing.sql:224: security definer
202609290010_billing.sql:236: revoke all on function public.tenant_has_active_subscription(uuid) from public, anon;
202609290010_billing.sql:237: grant execute on function public.tenant_has_active_subscription(uuid) to authenticated;
202609290011_sonde_et_journaux.sql:15: security definer
202609290011_sonde_et_journaux.sql:26: revoke all on function public.table_manquante(text) from public, anon, authenticated;
202609290011_sonde_et_journaux.sql:34: security definer
202609290011_sonde_et_journaux.sql:40: revoke all on function public.derniere_migration() from public, anon, authenticated;
202609290011_sonde_et_journaux.sql:53: security definer
202609290011_sonde_et_journaux.sql:71: revoke all on function public.purger_journaux(integer) from public, anon, authenticated;
202609290012_presence_des_sites.sql:48: alter table public.sites enable row level security;
202609290012_presence_des_sites.sql:49: alter table public.site_credentials enable row level security;
202609290012_presence_des_sites.sql:50: alter table public.api_request_log enable row level security;
202609290012_presence_des_sites.sql:52: revoke all on public.sites from anon, authenticated;
202609290012_presence_des_sites.sql:53: revoke all on public.site_credentials from anon, authenticated;
202609290012_presence_des_sites.sql:54: revoke all on public.api_request_log from anon, authenticated;
202609290013_disponibilite_des_sites.sql:56: grant select, update (url, probed_at, reachable) on public.sites to service_role;
202609290014_offre_active.sql:12: -- declaree `security definer` avec `search_path` vide, et son execution est
202609290014_offre_active.sql:49: security definer
202609290014_offre_active.sql:100: revoke all on function public.billing_offre_doit_etre_active() from public, anon, authenticated;
202609290015_demandes_prestations_agence.sql:232: security definer
202609290015_demandes_prestations_agence.sql:250: 'Ecrit l''evenement d''ouverture (created) de la demande, dans la meme transaction qu''elle : si l''evenement echoue, la demande n''est pas creee. SECURITY DEFINER et search_path vide : le trigger ecrit dans agency_request_events avec les d
202609290015_demandes_prestations_agence.sql:252: revoke all on function public.agency_demande_evenement_creation() from public, anon, authenticated;
202609290015_demandes_prestations_agence.sql:285: security definer
202609290015_demandes_prestations_agence.sql:300: revoke all on function public.agency_demande_peut_etre_cloturee(uuid) from public, anon, authenticated;
202609290015_demandes_prestations_agence.sql:301: grant execute on function public.agency_demande_peut_etre_cloturee(uuid) to service_role;
202609290015_demandes_prestations_agence.sql:372: alter table public.agency_services enable row level security;
202609290015_demandes_prestations_agence.sql:373: alter table public.agency_requests enable row level security;
202609290015_demandes_prestations_agence.sql:374: alter table public.agency_request_events enable row level security;
202609290015_demandes_prestations_agence.sql:376: revoke all on public.agency_services from anon, authenticated;
202609290015_demandes_prestations_agence.sql:377: revoke all on public.agency_requests from anon, authenticated;
202609290015_demandes_prestations_agence.sql:378: revoke all on public.agency_request_events from anon, authenticated;
202609290015_demandes_prestations_agence.sql:383: grant select, insert, update, delete on public.agency_services to service_role;
202609290015_demandes_prestations_agence.sql:384: grant select, insert, update, delete on public.agency_requests to service_role;
202609290015_demandes_prestations_agence.sql:385: grant select, insert, update, delete on public.agency_request_events to service_role;
202609290016_securiser_tickets.sql:47: alter table public.tickets enable row level security;
202609290016_securiser_tickets.sql:49: revoke all on public.tickets from anon, authenticated;
202609290016_securiser_tickets.sql:51: grant select, insert, update on public.tickets to service_role;
202609290016_securiser_tickets.sql:63: alter table public.announcements enable row level security;
202609290016_securiser_tickets.sql:64: alter table public.leads enable row level security;
202609290016_securiser_tickets.sql:66: revoke all on public.announcements from anon, authenticated;
202609290016_securiser_tickets.sql:67: revoke all on public.leads from anon, authenticated;
202609290016_securiser_tickets.sql:69: grant select, insert, delete on public.announcements to service_role;
202609290016_securiser_tickets.sql:70: grant select, insert, update on public.leads to service_role;
202609290016_securiser_tickets.sql:84: revoke all on public.platform_admins from anon;
202609290016_securiser_tickets.sql:85: revoke references, trigger on public.platform_admins from authenticated;
202609290016_securiser_tickets.sql:86: grant select on public.platform_admins to authenticated;
202609290016_securiser_tickets.sql:92: revoke all on sequence public.api_request_log_id_seq from anon, authenticated;
202609290017_agence_commune_et_bouton_flottant.sql:220: -- SECURITY DEFINER et search_path vide, comme le trigger d'ouverture du suivi
202609290017_agence_commune_et_bouton_flottant.sql:228: security definer
202609290017_agence_commune_et_bouton_flottant.sql:255: revoke all on function public.agency_demande_recopie_service() from public, anon, authenticated;
202609290017_agence_commune_et_bouton_flottant.sql:403: revoke all on public.agency_services from anon, authenticated;
202609290017_agence_commune_et_bouton_flottant.sql:404: revoke all on public.agency_requests from anon, authenticated;
202609290017_agence_commune_et_bouton_flottant.sql:405: revoke all on public.agency_settings from anon, authenticated;
202609290017_agence_commune_et_bouton_flottant.sql:407: grant select, insert, update, delete on public.agency_services to service_role;
202609290017_agence_commune_et_bouton_flottant.sql:408: grant select, insert, update, delete on public.agency_requests to service_role;
202609290017_agence_commune_et_bouton_flottant.sql:411: grant select, insert, update, delete on public.agency_settings to service_role;
202609300001_durcir_faso_mode.sql:11: --   1. `grant all privileges on all tables in schema faso_mode to anon,
202609300001_durcir_faso_mode.sql:36: --      `SECURITY DEFINER` et sa garde s'appuie sur une logique a trois
202609300001_durcir_faso_mode.sql:41: --      poursuit, et comme elle est `SECURITY DEFINER` elle ecrit dans
202609300001_durcir_faso_mode.sql:49: --      `SECURITY DEFINER`, sans aucun test de role, avec `EXECUTE` accorde a
202609300001_durcir_faso_mode.sql:94: -- (donc le caractere `SECURITY DEFINER`) et la signature, ce qui suffit : aucun
202609300001_durcir_faso_mode.sql:120: security definer
202609300001_durcir_faso_mode.sql:145: security definer
202609300001_durcir_faso_mode.sql:163: security definer
202609300001_durcir_faso_mode.sql:182: security definer
202609300001_durcir_faso_mode.sql:240: security definer
202609300001_durcir_faso_mode.sql:342: -- une fuite : dans un wrapper `SECURITY DEFINER`, `session_user` reste le role
202609300001_durcir_faso_mode.sql:363: security definer
202609300001_durcir_faso_mode.sql:445: --                       `using (true)` : ce sont les coordonnees, les
202609300001_durcir_faso_mode.sql:464: grant select on faso_mode.products to anon;
202609300001_durcir_faso_mode.sql:465: grant select on faso_mode.site_settings to anon;
202609300001_durcir_faso_mode.sql:466: grant select on faso_mode.stock_movements to anon;
202609300001_durcir_faso_mode.sql:543: grant select, insert, update on faso_mode.orders to authenticated;
202609300001_durcir_faso_mode.sql:594: grant usage on schema faso_mode to service_role;
202609300001_durcir_faso_mode.sql:595: grant all privileges on all tables in schema faso_mode to service_role;
202609300001_durcir_faso_mode.sql:606: grant all privileges on all sequences in schema faso_mode to service_role;
202609300001_durcir_faso_mode.sql:632: grant execute on function faso_mode.is_fasomode() to anon, authenticated, service_role;
202609300001_durcir_faso_mode.sql:633: grant execute on function faso_mode.current_profile_phone() to anon, authenticated, service_role;
202609300001_durcir_faso_mode.sql:649: grant execute on function faso_mode.current_user_role() to service_role;
202609300001_durcir_faso_mode.sql:658: grant execute on function faso_mode.handle_new_user() to authenticated, service_role;
202609300001_durcir_faso_mode.sql:659: grant execute on function faso_mode.update_rfqs_updated_at() to authenticated, service_role;
202609300001_durcir_faso_mode.sql:669: grant execute on function faso_mode.my_mgs_orders() to authenticated, service_role;
202609300001_durcir_faso_mode.sql:670: grant execute on function faso_mode.mgs_profile_for_phone(text) to service_role;
202609300001_durcir_faso_mode.sql:678: grant execute on function faso_mode.set_order_mgs_account() to service_role;
202609300001_durcir_faso_mode.sql:680: grant execute on all functions in schema faso_mode to service_role;
202609300001_durcir_faso_mode.sql:719: grant all privileges on tables to service_role;
202609300001_durcir_faso_mode.sql:721: grant all privileges on sequences to service_role;
202609300001_durcir_faso_mode.sql:723: grant execute on functions to service_role;
202609300001_durcir_faso_mode.sql:729: 'Receptacle de recitatif ecrit sous l''identite FasoMode (+22654020293). SECURITY DEFINER, donc elle contourne messages_insert_participant : c''est elle, et non la RLS, qui porte la regle d''autorisation. Deux barriers. (1) Le verdict est r
202609300001_durcir_faso_mode.sql:732: 'Alimente products.sold_count par delta atomique au passage d''une commande en statut vendu. SECURITY DEFINER sans test de role : un droit EXECUTE accorde a anon permettrait de falsifier n''importe quel compteur de vente. Garde en tete (ser
202609300001_durcir_faso_mode.sql:741: 'Declencheur BEFORE INSERT sur faso_mode.orders (202609290004) : rattache la commande a un compte MGS. SECURITY DEFINER avec search_path vide. Fonction declencheur, non appelable directement ; le droit EXECUTE herite de public/anon/authenti
202609300002_durcir_agence_et_fiabilite.sql:79: security definer
202609300002_durcir_agence_et_fiabilite.sql:141: revoke all on function public.agency_demande_refuser_facturation_incluse() from public, anon, authenticated;
202609300002_durcir_agence_et_fiabilite.sql:199: security definer
202609300002_durcir_agence_et_fiabilite.sql:244: revoke all on function public.api_requete_admise(uuid, text) from public, anon, authenticated;
202609300002_durcir_agence_et_fiabilite.sql:245: grant execute on function public.api_requete_admise(uuid, text) to service_role;
202609300002_durcir_agence_et_fiabilite.sql:273: security definer
202609300002_durcir_agence_et_fiabilite.sql:315: revoke all on function public.mgs_privileges_dangereux() from public, anon, authenticated;
202609300002_durcir_agence_et_fiabilite.sql:316: grant execute on function public.mgs_privileges_dangereux() to service_role;
202610010001_demandes_rattachees_et_purge_par_lots.sql:215: -- La fonction reste `security definer` avec `search_path` vide : elle ecrit
202610010001_demandes_rattachees_et_purge_par_lots.sql:224: security definer
202610010001_demandes_rattachees_et_purge_par_lots.sql:319: revoke all on function public.purger_journaux(integer) from public, anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:366: alter table public.admin_audit_log enable row level security;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:368: revoke all on public.admin_audit_log from anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:369: revoke all on table public.admin_audit_log from anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:370: grant select, insert on public.admin_audit_log to service_role;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:371: grant usage, select on sequence public.admin_audit_log_id_seq to service_role;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:385: security definer
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:412: revoke all on function public.journaliser_action(text, text, text, text, jsonb, jsonb, jsonb)
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:414: grant execute on function public.journaliser_action(text, text, text, text, jsonb, jsonb, jsonb)
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:470: alter table public.membres_cache enable row level security;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:472: revoke all on table public.membres_cache from anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:473: grant select, insert, update on public.membres_cache to service_role;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:557: security definer
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:567: 'Role d''administration d''une adresse, ou `null` si elle n''est pas au registre. `security definer` parce que les schemas clients n''ont pas le droit de lecture sur le registre. Version nominative de `is_platform_admin()`, qui repond par u
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:569: revoke all on function public.droits_administration(text) from public, anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:570: grant execute on function public.droits_administration(text) to service_role;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:623: security definer
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:639: revoke all on function public.noter_presence_site(uuid, integer) from public, anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:640: grant execute on function public.noter_presence_site(uuid, integer) to service_role;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:681: security definer
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:702: revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
202610020001_admin_entreprise_et_passage_a_l_echelle.sql:703: grant execute on function public.mesures_plateforme(timestamptz) to service_role;
202610020002_ecritures_atomiques_de_la_console.sql:32: -- Dans les trois cas, la reponse est la meme : une fonction `security definer`
202610020002_ecritures_atomiques_de_la_console.sql:94: security definer
202610020002_ecritures_atomiques_de_la_console.sql:153: revoke all on function public.creer_facture(uuid, uuid, date, date, integer, text)
202610020002_ecritures_atomiques_de_la_console.sql:155: grant execute on function public.creer_facture(uuid, uuid, date, date, integer, text)
202610020002_ecritures_atomiques_de_la_console.sql:200: security definer
202610020002_ecritures_atomiques_de_la_console.sql:227: revoke all on function public.creer_offre(text, text, text) from public, anon, authenticated;
202610020002_ecritures_atomiques_de_la_console.sql:228: grant execute on function public.creer_offre(text, text, text) to service_role;
202610020002_ecritures_atomiques_de_la_console.sql:278: security definer
202610020002_ecritures_atomiques_de_la_console.sql:311: revoke all on function public.reordonner_offres(uuid[]) from public, anon, authenticated;
202610020002_ecritures_atomiques_de_la_console.sql:312: grant execute on function public.reordonner_offres(uuid[]) to service_role;
202610020002_ecritures_atomiques_de_la_console.sql:321: security definer
202610020002_ecritures_atomiques_de_la_console.sql:362: revoke all on function public.reordonner_prestations(uuid, uuid[]) from public, anon, authenticated;
202610020002_ecritures_atomiques_de_la_console.sql:363: grant execute on function public.reordonner_prestations(uuid, uuid[]) to service_role;
202610020002_ecritures_atomiques_de_la_console.sql:371: -- `security definer` signifie « execute avec les droits du proprietaire de la
202610030001_renouvellement_des_abonnements.sql:95: security definer
202610030001_renouvellement_des_abonnements.sql:281: revoke all on function public.renew_subscriptions(integer) from public, anon, authenticated;
202610030001_renouvellement_des_abonnements.sql:282: grant execute on function public.renew_subscriptions(integer) to service_role;
202610030002_portail_des_abonnements.sql:32: security definer
202610030002_portail_des_abonnements.sql:237: revoke all on function public.demarrer_abonnement(uuid, uuid, integer)
202610030002_portail_des_abonnements.sql:239: grant execute on function public.demarrer_abonnement(uuid, uuid, integer)
202610030002_portail_des_abonnements.sql:245: security definer
202610030002_portail_des_abonnements.sql:282: revoke all on function public.activer_abonnement_apres_reglement()
202610030002_portail_des_abonnements.sql:284: grant execute on function public.activer_abonnement_apres_reglement()
202610050001_reordonner_le_catalogue_commun.sql:94: security definer
202610050001_reordonner_le_catalogue_commun.sql:165: revoke all on function public.reordonner_prestations(uuid, uuid[], integer[])
202610050001_reordonner_le_catalogue_commun.sql:167: grant execute on function public.reordonner_prestations(uuid, uuid[], integer[])
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:95: -- `security definer` avec `search_path = ''` parce qu'elle est appelee par le
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:104: security definer
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:124: revoke all on function public.tenant_a_facture_impayee(uuid) from public, anon, authenticated;
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:125: grant execute on function public.tenant_a_facture_impayee(uuid) to service_role;
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:137: security definer
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:331: revoke all on function public.renew_subscriptions(integer) from public, anon, authenticated;
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:332: grant execute on function public.renew_subscriptions(integer) to service_role;
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:346: security definer
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:378: revoke all on function public.activer_abonnement_apres_reglement()
202610060001_fiabiliser_le_moteur_de_renouvellement.sql:380: grant execute on function public.activer_abonnement_apres_reglement()
202610070001_agence_devis_contrats_factures.sql:231: security definer
202610070001_agence_devis_contrats_factures.sql:272: security definer
202610070001_agence_devis_contrats_factures.sql:304: security definer
202610070001_agence_devis_contrats_factures.sql:317: security definer
202610070001_agence_devis_contrats_factures.sql:330: security definer
202610070001_agence_devis_contrats_factures.sql:360: security definer
202610070001_agence_devis_contrats_factures.sql:423: security definer
202610070001_agence_devis_contrats_factures.sql:487: security definer
202610070001_agence_devis_contrats_factures.sql:589: security definer
202610070001_agence_devis_contrats_factures.sql:653: security definer
202610070001_agence_devis_contrats_factures.sql:692: revoke all on public.agency_quotes from anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:693: revoke all on public.agency_quote_items from anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:694: revoke all on public.agency_contracts from anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:695: revoke all on public.agency_invoices from anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:697: grant select, insert, update, delete on public.agency_quotes to service_role;
202610070001_agence_devis_contrats_factures.sql:698: grant select, insert, update, delete on public.agency_quote_items to service_role;
202610070001_agence_devis_contrats_factures.sql:699: grant select, insert, update, delete on public.agency_contracts to service_role;
202610070001_agence_devis_contrats_factures.sql:700: grant select, insert, update, delete on public.agency_invoices to service_role;
202610070001_agence_devis_contrats_factures.sql:702: revoke all on function public.agency_devis_recalculer_total() from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:703: revoke all on function public.agency_devis_verrouiller_si_envoye() from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:704: revoke all on function public.agency_quote_number() from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:705: revoke all on function public.agency_contract_number() from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:706: revoke all on function public.agency_invoice_number() from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:707: revoke all on function public.agency_devis_creer(uuid, jsonb, integer, text) from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:708: revoke all on function public.agency_devis_envoyer(uuid) from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:709: revoke all on function public.agency_devis_decider(uuid, boolean, text, text) from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:710: revoke all on function public.agency_facture_emettre(uuid, integer) from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:711: revoke all on function public.agency_facture_encaisser(uuid) from public, anon, authenticated;
202610070001_agence_devis_contrats_factures.sql:713: grant execute on function public.agency_devis_creer(uuid, jsonb, integer, text) to service_role;
202610070001_agence_devis_contrats_factures.sql:714: grant execute on function public.agency_devis_envoyer(uuid) to service_role;
202610070001_agence_devis_contrats_factures.sql:715: grant execute on function public.agency_devis_decider(uuid, boolean, text, text) to service_role;
202610070001_agence_devis_contrats_factures.sql:716: grant execute on function public.agency_facture_emettre(uuid, integer) to service_role;
202610070001_agence_devis_contrats_factures.sql:717: grant execute on function public.agency_facture_encaisser(uuid) to service_role;
202610070002_limite_connexion_admin.sql:43: revoke all on table public.admin_login_attempts from anon, authenticated;
202610070002_limite_connexion_admin.sql:44: grant all on table public.admin_login_attempts to service_role;
202610070002_limite_connexion_admin.sql:56: security definer
202610070002_limite_connexion_admin.sql:81: security definer
202610070002_limite_connexion_admin.sql:121: security definer
202610070002_limite_connexion_admin.sql:131: security definer
202610070002_limite_connexion_admin.sql:145: security definer
202610070004_agence_messages.sql:15: revoke all on table public.agency_request_messages from anon, authenticated;
202610070004_agence_messages.sql:16: grant select, insert, update, delete on table public.agency_request_messages to service_role;
202610070005_clore_demande_apres_refus_devis.sql:12: security definer
202610070008_messagerie_agence_atomique.sql:11: security definer
202610070008_messagerie_agence_atomique.sql:63: revoke all on function public.agency_request_message_send(uuid, uuid, uuid, text, text)
202610070008_messagerie_agence_atomique.sql:65: grant execute on function public.agency_request_message_send(uuid, uuid, uuid, text, text)
202610070010_formation_initiale_apres_creation_payee.sql:45: security definer
202610070010_formation_initiale_apres_creation_payee.sql:120: revoke all on function public.agency_demande_appliquer_formation_incluse() from public, anon, authenticated;
202610070010_formation_initiale_apres_creation_payee.sql:146: revoke all on function public.agency_demande_formation_incluse_sans_frais() from public, anon, authenticated;
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:50: security definer
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:215: revoke all on function public.demarrer_abonnement(uuid, uuid, integer, uuid)
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:217: grant execute on function public.demarrer_abonnement(uuid, uuid, integer, uuid)
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:235: security definer
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:267: revoke all on function public.provisionner_site_client(text, text, text, text, text, text, text)
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:269: grant execute on function public.provisionner_site_client(text, text, text, text, text, text, text)
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:280: security definer
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:308: revoke all on function public.rotater_identifiants_site(uuid, text, text)
202610080001_types_de_sites_et_compatibilite_des_forfaits.sql:310: grant execute on function public.rotater_identifiants_site(uuid, text, text)
202610090001_auth_user_lookup_for_email_delivery.sql:5: security definer
202610090001_auth_user_lookup_for_email_delivery.sql:18: revoke all on function public.auth_user_exists_by_email(text) from public, anon, authenticated;
202610090001_auth_user_lookup_for_email_delivery.sql:19: grant execute on function public.auth_user_exists_by_email(text) to service_role;
202610100001_auth_email_branding.sql:41: alter table public.auth_email_branding enable row level security;
202610100001_auth_email_branding.sql:42: revoke all on public.auth_email_branding from public, anon, authenticated;
202610100001_auth_email_branding.sql:43: grant all on public.auth_email_branding to service_role;
202610100002_hierarchie_et_mutation_atomique_admins.sql:9: security definer
202610100002_hierarchie_et_mutation_atomique_admins.sql:110: revoke all on function public.modifier_registre_admin(text, text, text, text)
202610100002_hierarchie_et_mutation_atomique_admins.sql:112: grant execute on function public.modifier_registre_admin(text, text, text, text)
202610120002_retention_demandes_mgs.sql:34: revoke all on function public.leads_set_updated_at() from public, anon, authenticated;
202610120002_retention_demandes_mgs.sql:40: security definer
202610120002_retention_demandes_mgs.sql:61: revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
202610120002_retention_demandes_mgs.sql:62: grant execute on function public.mesures_plateforme(timestamptz) to service_role;
202610120002_retention_demandes_mgs.sql:76: security definer
202610120002_retention_demandes_mgs.sql:126: revoke all on function public.purger_demandes_expirees(uuid) from public, anon, authenticated;
202610120002_retention_demandes_mgs.sql:127: grant execute on function public.purger_demandes_expirees(uuid) to service_role;
202610120003_acces_facture_echue_et_contenu_vitrine.sql:19: security definer
202610120003_acces_facture_echue_et_contenu_vitrine.sql:33: revoke all on function public.tenant_access_blocked(uuid) from public, anon, authenticated;
202610120003_acces_facture_echue_et_contenu_vitrine.sql:34: grant execute on function public.tenant_access_blocked(uuid) to service_role;
202610120003_acces_facture_echue_et_contenu_vitrine.sql:49: alter table public.agency_site_content enable row level security;
202610120003_acces_facture_echue_et_contenu_vitrine.sql:50: revoke all on public.agency_site_content from anon, authenticated;
202610120004_historique_achats_mgs_anciens.sql:22: security definer
202610120004_historique_achats_mgs_anciens.sql:44: grant execute on function royal_shop.my_mgs_orders() to authenticated;
202610120004_historique_achats_mgs_anciens.sql:57: security definer
202610120004_historique_achats_mgs_anciens.sql:84: grant execute on function faso_mode.my_mgs_orders() to authenticated;
202610120005_activite_clients.sql:29: alter table public.customer_activity enable row level security;
202610120005_activite_clients.sql:30: revoke all on public.customer_activity from public, anon, authenticated;
202610120005_activite_clients.sql:31: grant select on public.customer_activity to service_role;
202610120005_activite_clients.sql:32: grant usage, select on sequence public.customer_activity_id_seq to service_role;
202610120005_activite_clients.sql:37: security definer
202610120005_activite_clients.sql:228: revoke all on function public.enregistrer_activite_boutique() from public, anon, authenticated;
202610120005_activite_clients.sql:279: security definer
202610120005_activite_clients.sql:332: revoke all on function public.enregistrer_connexion_client() from public, anon, authenticated;
202610120005_activite_clients.sql:341: security definer
202610120005_activite_clients.sql:377: revoke all on function public.purger_activites_clients(integer) from public, anon, authenticated;
202610120005_activite_clients.sql:378: grant execute on function public.purger_activites_clients(integer) to service_role;
202610120005_activite_clients.sql:387: security definer
202610120005_activite_clients.sql:487: revoke all on function public.lire_achats_clients_admin(uuid, integer, integer) from public, anon, authenticated;
202610120005_activite_clients.sql:488: grant execute on function public.lire_achats_clients_admin(uuid, integer, integer) to service_role;
202610120006_relais_activite_clients.sql:9: grant insert on public.customer_activity to service_role;
202610130006_server_reserved_stock_lookup.sql:33: security definer
202610130006_server_reserved_stock_lookup.sql:56: 'grant execute on function %I.get_reserved_order_stock(text[]) to service_role',
202610130007_allow_contentless_catalog_and_rfq_events.sql:9: drop policy if exists "messages_insert_participant" on public.messages;
202610130007_allow_contentless_catalog_and_rfq_events.sql:10: create policy "messages_insert_participant"
202610140001_validate_special_order_transport.sql:34: security definer
202610150001_reconcile_fasomode_runtime_schema.sql:35: security definer
202610150001_reconcile_fasomode_runtime_schema.sql:129: security definer
202610150001_reconcile_fasomode_runtime_schema.sql:149: grant update (read_at) on faso_mode.messages to authenticated;
202610150001_reconcile_fasomode_runtime_schema.sql:152: create policy messages_insert_participant
202610150002_recherche_et_stats_activite_clients.sql:52: security definer
202610150002_recherche_et_stats_activite_clients.sql:164: revoke all on function public.statistiques_activite_clients_admin(uuid) from public, anon, authenticated;
202610150002_recherche_et_stats_activite_clients.sql:165: grant execute on function public.statistiques_activite_clients_admin(uuid) to service_role;
202610150002_recherche_et_stats_activite_clients.sql:175: security definer
202610150002_recherche_et_stats_activite_clients.sql:305: revoke all on function public.rechercher_achats_clients_admin(uuid, integer, integer, text) from public, anon, authenticated;
202610150002_recherche_et_stats_activite_clients.sql:306: grant execute on function public.rechercher_achats_clients_admin(uuid, integer, integer, text) to service_role;
202610150003_stats_commandes_reelles.sql:7: security definer
202610150003_stats_commandes_reelles.sql:165: revoke all on function public.statistiques_activite_clients_admin(uuid) from public, anon, authenticated;
202610150003_stats_commandes_reelles.sql:166: grant execute on function public.statistiques_activite_clients_admin(uuid) to service_role;
202610150004_personnaliser_emails_auth_et_nouveaux_tenants.sql:28: security definer
202610150004_personnaliser_emails_auth_et_nouveaux_tenants.sql:82: revoke all on function public.creer_modele_email_nouveau_tenant() from public, anon, authenticated;
202610160001_exclude_rfq_orders_from_stock_reservations.sql:9: security definer
202610170001_suivi_dossiers_et_transfert_leads.sql:21: alter table public.admin_dossier_suivi enable row level security;
202610170001_suivi_dossiers_et_transfert_leads.sql:22: revoke all on public.admin_dossier_suivi from anon, authenticated;
202610170001_suivi_dossiers_et_transfert_leads.sql:23: grant select, insert, update on public.admin_dossier_suivi to service_role;
202610170001_suivi_dossiers_et_transfert_leads.sql:46: security definer
202610170001_suivi_dossiers_et_transfert_leads.sql:113: revoke all on function public.transferer_lead_vers_agence(uuid, uuid, text) from public, anon, authenticated;
202610170001_suivi_dossiers_et_transfert_leads.sql:114: grant execute on function public.transferer_lead_vers_agence(uuid, uuid, text) to service_role;
202610180001_historique_achats_pagine.sql:42: security definer
202610180001_historique_achats_pagine.sql:103: security definer
202610180001_historique_achats_pagine.sql:120: grant execute on function faso_mode.my_mgs_orders() to authenticated;
202610180001_historique_achats_pagine.sql:137: security definer
202610180001_historique_achats_pagine.sql:271: revoke all on function public.my_mgs_orders_page(integer, integer, text, text, text, timestamptz, timestamptz)
202610180001_historique_achats_pagine.sql:273: grant execute on function public.my_mgs_orders_page(integer, integer, text, text, text, timestamptz, timestamptz)
202610180002_priorite_et_attribution_tickets.sql:81: revoke all on function public.retirer_attribution_ticket_lecteur() from public, anon, authenticated;
202610180002_priorite_et_attribution_tickets.sql:109: revoke all on function public.verifier_attribution_ticket() from public, anon, authenticated;
202610180003_historique_deploiements_vercel.sql:36: alter table public.vercel_deployment_events enable row level security;
202610180003_historique_deploiements_vercel.sql:37: revoke all on public.vercel_deployment_events from public, anon, authenticated;
202610180003_historique_deploiements_vercel.sql:38: grant select on public.vercel_deployment_events to service_role;
202610180003_historique_deploiements_vercel.sql:51: security definer
202610180003_historique_deploiements_vercel.sql:136: revoke all on function public.enregistrer_evenement_deploiement_vercel(
202610180003_historique_deploiements_vercel.sql:139: grant execute on function public.enregistrer_evenement_deploiement_vercel(
202610180004_site_runner_snapshot_tickets.sql:17: ALTER TABLE public.site_runner_snapshot_tickets ENABLE ROW LEVEL SECURITY;
202610180004_site_runner_snapshot_tickets.sql:18: REVOKE ALL ON TABLE public.site_runner_snapshot_tickets FROM PUBLIC, anon, authenticated;
202610180004_site_runner_snapshot_tickets.sql:19: GRANT ALL ON TABLE public.site_runner_snapshot_tickets TO service_role;
202610180005_statut_deploiement_vercel_production.sql:13: security definer
202610180006_roles_fins_administration.sql:26: security definer
202610180006_roles_fins_administration.sql:32: revoke all on function public.roles_administration() from public, anon, authenticated;
202610180006_roles_fins_administration.sql:33: grant execute on function public.roles_administration() to service_role;
202610180006_roles_fins_administration.sql:43: security definer
202610180006_roles_fins_administration.sql:139: revoke all on function public.modifier_registre_admin(text, text, text, text)
202610180006_roles_fins_administration.sql:141: grant execute on function public.modifier_registre_admin(text, text, text, text)
202610180007_notifications_administration.sql:24: alter table public.admin_notification_state enable row level security;
202610180007_notifications_administration.sql:25: alter table public.admin_notification_preferences enable row level security;
202610180007_notifications_administration.sql:26: revoke all on public.admin_notification_state from public, anon, authenticated;
202610180007_notifications_administration.sql:27: revoke all on public.admin_notification_preferences from public, anon, authenticated;
202610180007_notifications_administration.sql:28: grant select, insert, update on public.admin_notification_state to service_role;
202610180007_notifications_administration.sql:29: grant select, insert, update on public.admin_notification_preferences to service_role;
202610180008_reserver_admin_boutiques_aux_roles_majeurs.sql:15: security definer
202610210001_formation_incluse_abonnement_actif.sql:28: security definer
202610230002_activer_rls_tables_agence_privees.sql:7: -- migrations par les fonctions `security definer`. Aucune de ces tables n'a de
202610230002_activer_rls_tables_agence_privees.sql:17: alter table public.admin_login_attempts enable row level security;
202610230002_activer_rls_tables_agence_privees.sql:18: alter table public.agency_quotes enable row level security;
202610230002_activer_rls_tables_agence_privees.sql:19: alter table public.agency_quote_items enable row level security;
202610230002_activer_rls_tables_agence_privees.sql:20: alter table public.agency_contracts enable row level security;
202610230002_activer_rls_tables_agence_privees.sql:21: alter table public.agency_invoices enable row level security;
202610230002_activer_rls_tables_agence_privees.sql:22: alter table public.agency_request_messages enable row level security;
202610230002_activer_rls_tables_agence_privees.sql:24: revoke all on table public.admin_login_attempts from anon, authenticated;
202610230002_activer_rls_tables_agence_privees.sql:25: revoke all on table public.agency_quotes from anon, authenticated;
202610230002_activer_rls_tables_agence_privees.sql:26: revoke all on table public.agency_quote_items from anon, authenticated;
202610230002_activer_rls_tables_agence_privees.sql:27: revoke all on table public.agency_contracts from anon, authenticated;
202610230002_activer_rls_tables_agence_privees.sql:28: revoke all on table public.agency_invoices from anon, authenticated;
202610230002_activer_rls_tables_agence_privees.sql:29: revoke all on table public.agency_request_messages from anon, authenticated;
202610230002_activer_rls_tables_agence_privees.sql:31: grant all on table public.admin_login_attempts to service_role;
202610230002_activer_rls_tables_agence_privees.sql:32: grant select, insert, update, delete on table public.agency_quotes to service_role;
202610230002_activer_rls_tables_agence_privees.sql:33: grant select, insert, update, delete on table public.agency_quote_items to service_role;
202610230002_activer_rls_tables_agence_privees.sql:34: grant select, insert, update, delete on table public.agency_contracts to service_role;
202610230002_activer_rls_tables_agence_privees.sql:35: grant select, insert, update, delete on table public.agency_invoices to service_role;
202610230002_activer_rls_tables_agence_privees.sql:36: grant select, insert, update, delete on table public.agency_request_messages to service_role;
202610240001_create_jobs_table.sql:63: alter table public.jobs enable row level security;
202610240001_create_jobs_table.sql:64: revoke all on table public.jobs from anon, authenticated;
202610240001_create_jobs_table.sql:65: grant select, insert, update, delete on table public.jobs to service_role;
202610240002_create_webhooks_config_table.sql:34: alter table public.webhooks_config enable row level security;
202610240002_create_webhooks_config_table.sql:35: revoke all on table public.webhooks_config from anon, authenticated;
202610240002_create_webhooks_config_table.sql:36: grant select, insert, update, delete on table public.webhooks_config to service_role;
202610240003_create_users_2fa_table.sql:21: alter table public.users_2fa enable row level security;
202610240003_create_users_2fa_table.sql:22: revoke all on table public.users_2fa from anon, authenticated;
202610240003_create_users_2fa_table.sql:23: grant select, insert, update, delete on table public.users_2fa to service_role;
202610240004_create_monitoring_alertes_table.sql:63: alter table public.monitoring_metrics enable row level security;
202610240004_create_monitoring_alertes_table.sql:64: alter table public.monitoring_alertes enable row level security;
202610240004_create_monitoring_alertes_table.sql:65: alter table public.notifications_envoyees enable row level security;
202610240004_create_monitoring_alertes_table.sql:67: revoke all on table public.monitoring_metrics from anon, authenticated;
202610240004_create_monitoring_alertes_table.sql:68: revoke all on table public.monitoring_alertes from anon, authenticated;
202610240004_create_monitoring_alertes_table.sql:69: revoke all on table public.notifications_envoyees from anon, authenticated;
202610240004_create_monitoring_alertes_table.sql:71: grant select, insert, update, delete on table public.monitoring_metrics to service_role;
202610240004_create_monitoring_alertes_table.sql:72: grant select, insert, update, delete on table public.monitoring_alertes to service_role;
202610240004_create_monitoring_alertes_table.sql:73: grant select, insert, update, delete on table public.notifications_envoyees to service_role;
202610240005_create_evenements_analytics_table.sql:27: alter table public.evenements_analytics enable row level security;
202610240005_create_evenements_analytics_table.sql:28: revoke all on table public.evenements_analytics from anon, authenticated;
202610240005_create_evenements_analytics_table.sql:29: grant select, insert, update, delete on table public.evenements_analytics to service_role;
202610240006_create_factures_table.sql:31: alter table public.factures enable row level security;
202610240006_create_factures_table.sql:32: revoke all on table public.factures from anon, authenticated;
202610240006_create_factures_table.sql:33: grant select, insert, update, delete on table public.factures to service_role;
202610240007_create_backups_table.sql:20: alter table public.backups enable row level security;
202610240007_create_backups_table.sql:21: revoke all on table public.backups from anon, authenticated;
202610240007_create_backups_table.sql:22: grant select, insert, update, delete on table public.backups to service_role;
202610240008_rattacher_jobs_aux_sites.sql:62: alter table public.jobs enable row level security;
202610240008_rattacher_jobs_aux_sites.sql:63: revoke all on table public.jobs from anon, authenticated;
202610240008_rattacher_jobs_aux_sites.sql:64: grant select, insert, update, delete on table public.jobs to service_role;
202610240009_recuperer_jobs_bloques.sql:15: security definer
202610240009_recuperer_jobs_bloques.sql:55: revoke all on function public.recuperer_jobs_bloques(integer) from public, anon, authenticated;
202610240009_recuperer_jobs_bloques.sql:56: grant execute on function public.recuperer_jobs_bloques(integer) to service_role;
202610240011_recuperer_jobs_bloques_par_site.sql:16: security definer
202610240011_recuperer_jobs_bloques_par_site.sql:57: revoke all on function public.recuperer_jobs_bloques(integer, uuid) from public, anon, authenticated;
202610240011_recuperer_jobs_bloques_par_site.sql:58: grant execute on function public.recuperer_jobs_bloques(integer, uuid) to service_role;
202610300001_archivage_demandes_et_tickets.sql:67: security definer
202610300001_archivage_demandes_et_tickets.sql:96: revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
202610300001_archivage_demandes_et_tickets.sql:97: grant execute on function public.mesures_plateforme(timestamptz) to service_role;
202610300004_proteger_administrateurs_des_espaces.sql:10: security definer
202610300004_proteger_administrateurs_des_espaces.sql:89: revoke all on function public.modifier_membre_tenant(uuid, uuid, text, text)
202610300004_proteger_administrateurs_des_espaces.sql:91: grant execute on function public.modifier_membre_tenant(uuid, uuid, text, text)
202610310001_desactivation_publique_archive_site.sql:24: security definer
202610310001_desactivation_publique_archive_site.sql:54: revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
202610310001_desactivation_publique_archive_site.sql:55: grant execute on function public.mesures_plateforme(timestamptz) to service_role;
202611010001_limiter_connexions_administration.sql:50: alter table public.admin_auth_rate_limit_events enable row level security;
202611010001_limiter_connexions_administration.sql:64: security definer
202611010001_limiter_connexions_administration.sql:131: security definer
202611010001_limiter_connexions_administration.sql:148: revoke all on table public.admin_auth_rate_limit_events from public, anon, authenticated;
202611010001_limiter_connexions_administration.sql:149: revoke all on function public.consume_admin_auth_rate_limit(text, text, text) from public, anon, authenticated;
202611010001_limiter_connexions_administration.sql:150: revoke all on function public.reset_admin_auth_rate_limit(text, text) from public, anon, authenticated;
202611010001_limiter_connexions_administration.sql:151: grant execute on function public.consume_admin_auth_rate_limit(text, text, text) to service_role;
202611010001_limiter_connexions_administration.sql:152: grant execute on function public.reset_admin_auth_rate_limit(text, text) to service_role;
202611020001_suppression_definitive_espace.sql:10: security definer
202611020001_suppression_definitive_espace.sql:68: revoke all on function public.supprimer_espace_client_definitivement(uuid, uuid[]) from public, anon, authenticated;
202611020001_suppression_definitive_espace.sql:69: grant execute on function public.supprimer_espace_client_definitivement(uuid, uuid[]) to service_role;
202611020002_phrase_securite_admin.sql:16: alter table public.admin_security_phrases enable row level security;
202611020002_phrase_securite_admin.sql:17: revoke all on public.admin_security_phrases from public, anon, authenticated;
202611020002_phrase_securite_admin.sql:18: grant select, insert, update, delete on public.admin_security_phrases to service_role;
202611020002_phrase_securite_admin.sql:23: security definer
202611020002_phrase_securite_admin.sql:73: security definer
202611020002_phrase_securite_admin.sql:90: revoke all on function public.noter_echec_phrase_securite_admin(text) from public, anon, authenticated;
202611020002_phrase_securite_admin.sql:91: revoke all on function public.reinitialiser_echecs_phrase_securite_admin(text) from public, anon, authenticated;
202611020002_phrase_securite_admin.sql:92: grant execute on function public.noter_echec_phrase_securite_admin(text) to service_role;
202611020002_phrase_securite_admin.sql:93: grant execute on function public.reinitialiser_echecs_phrase_securite_admin(text) to service_role;
202611020004_proprietaire_et_code_maitre_admin.sql:12: alter table public.admin_security_attempts enable row level security;
202611020004_proprietaire_et_code_maitre_admin.sql:13: revoke all on public.admin_security_attempts from public, anon, authenticated;
202611020004_proprietaire_et_code_maitre_admin.sql:14: grant select, insert, update, delete on public.admin_security_attempts to service_role;
202611020004_proprietaire_et_code_maitre_admin.sql:19: security definer
202611020004_proprietaire_et_code_maitre_admin.sql:69: security definer
202611020004_proprietaire_et_code_maitre_admin.sql:89: revoke all on function public.noter_echec_code_securite_admin(text) from public, anon, authenticated;
202611020004_proprietaire_et_code_maitre_admin.sql:90: revoke all on function public.reinitialiser_echecs_code_securite_admin(text) from public, anon, authenticated;
202611020004_proprietaire_et_code_maitre_admin.sql:91: grant execute on function public.noter_echec_code_securite_admin(text) to service_role;
202611020004_proprietaire_et_code_maitre_admin.sql:92: grant execute on function public.reinitialiser_echecs_code_securite_admin(text) to service_role;
202611020004_proprietaire_et_code_maitre_admin.sql:135: revoke all on function public.proteger_proprietaire_fondateur_admin()
202611020005_verification_finale_et_verrouillage_admin.sql:26: alter table public.admin_security_events enable row level security;
202611020005_verification_finale_et_verrouillage_admin.sql:27: revoke all on public.admin_security_events from public, anon, authenticated;
202611020005_verification_finale_et_verrouillage_admin.sql:28: grant select, insert, update, delete on public.admin_security_events to service_role;
202611020005_verification_finale_et_verrouillage_admin.sql:39: security definer
202611020005_verification_finale_et_verrouillage_admin.sql:115: security definer
202611020005_verification_finale_et_verrouillage_admin.sql:147: security definer
202611020005_verification_finale_et_verrouillage_admin.sql:184: revoke all on function public.noter_echec_code_securite_admin(text, text, text)
202611020005_verification_finale_et_verrouillage_admin.sql:186: revoke all on function public.reinitialiser_echecs_code_securite_admin(text)
202611020005_verification_finale_et_verrouillage_admin.sql:188: revoke all on function public.deverrouiller_compte_admin(text, text)
202611020005_verification_finale_et_verrouillage_admin.sql:190: grant execute on function public.noter_echec_code_securite_admin(text, text, text)
202611020005_verification_finale_et_verrouillage_admin.sql:192: grant execute on function public.reinitialiser_echecs_code_securite_admin(text)
202611020005_verification_finale_et_verrouillage_admin.sql:194: grant execute on function public.deverrouiller_compte_admin(text, text)
202611030001_exemption_verrouillage_proprietaire.sql:18: security definer
202611030001_exemption_verrouillage_proprietaire.sql:89: revoke all on function public.noter_echec_code_securite_admin(text, text, text)
202611030001_exemption_verrouillage_proprietaire.sql:91: grant execute on function public.noter_echec_code_securite_admin(text, text, text)
202611030002_recherche_membres_tenant_admin.sql:15: security definer
202611030002_recherche_membres_tenant_admin.sql:131: revoke all on function public.rechercher_membres_tenant_admin(uuid, text, integer, integer)
202611030002_recherche_membres_tenant_admin.sql:133: grant execute on function public.rechercher_membres_tenant_admin(uuid, text, integer, integer)
202611040001_borner_stats_activite_clients.sql:7: security definer
202611040001_borner_stats_activite_clients.sql:76: revoke all on function public.statistiques_activite_clients_admin(uuid) from public, anon, authenticated;
202611040001_borner_stats_activite_clients.sql:77: grant execute on function public.statistiques_activite_clients_admin(uuid) to service_role;
202611050001_suppression_site_archive.sql:7: security definer
202611050001_suppression_site_archive.sql:29: revoke all on function public.supprimer_site_archive_definitivement(uuid)
202611050001_suppression_site_archive.sql:31: grant execute on function public.supprimer_site_archive_definitivement(uuid)
202611060001_tenant_metadata_auth.sql:9: returns trigger language plpgsql security definer set search_path = '' as $$
202611070001_comptes_fournisseurs_admin.sql:39: alter table public.admin_provider_accounts enable row level security;
202611070001_comptes_fournisseurs_admin.sql:40: revoke all on public.admin_provider_accounts from public, anon, authenticated;
202611070001_comptes_fournisseurs_admin.sql:41: grant select, insert, update, delete on public.admin_provider_accounts to service_role;
202611070001_comptes_fournisseurs_admin.sql:87: alter table public.admin_provider_mode enable row level security;
202611070001_comptes_fournisseurs_admin.sql:88: revoke all on public.admin_provider_mode from public, anon, authenticated;
202611070001_comptes_fournisseurs_admin.sql:89: grant select, insert, update on public.admin_provider_mode to service_role;
202611070002_limiter_acces_fournisseurs_admin.sql:37: alter table public.admin_provider_rate_limit_events enable row level security;
202611070002_limiter_acces_fournisseurs_admin.sql:46: security definer
202611070002_limiter_acces_fournisseurs_admin.sql:128: revoke all on public.admin_provider_rate_limit_events from public, anon, authenticated;
202611070002_limiter_acces_fournisseurs_admin.sql:129: revoke all on function public.consume_admin_provider_rate_limit(text, text, text)
202611070002_limiter_acces_fournisseurs_admin.sql:131: grant execute on function public.consume_admin_provider_rate_limit(text, text, text)
```
