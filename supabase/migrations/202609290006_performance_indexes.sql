-- Index de performance MGS.
--
-- Deux objectifs :
--   1. Servir les tris et filtres du tableau de bord sans tri en memoire
--      des que le volume de demandes et de tickets grossit.
--   2. Indexer les colonnes de cle etrangere : sans index, chaque jointure
--      et chaque suppression en cascade parcourt la table entiere.
--
-- L'index du rate-limit (api_request_log_rate_idx) existe deja sur
-- (endpoint, request_ip_hash, created_at DESC) : il n'est pas duplique ici.

-- Tableau de bord : listing recent des demandes et des tickets.
create index if not exists leads_created_at_idx
  on public.leads (created_at desc);

create index if not exists leads_status_created_at_idx
  on public.leads (status, created_at desc);

create index if not exists tickets_created_at_idx
  on public.tickets (created_at desc);

create index if not exists tickets_status_created_at_idx
  on public.tickets (status, created_at desc);

create index if not exists sites_name_idx
  on public.sites (name);

create index if not exists announcements_starts_at_idx
  on public.announcements (starts_at desc);

-- Cles etrangeres : jointures et suppressions en cascade.
create index if not exists sites_tenant_id_idx
  on public.sites (tenant_id);

create index if not exists tickets_site_id_idx
  on public.tickets (site_id);

create index if not exists site_credentials_site_id_idx
  on public.site_credentials (site_id);

create index if not exists api_request_log_site_id_idx
  on public.api_request_log (site_id);

-- Nettoyage periodique du journal : la purge vise les plus anciennes lignes.
create index if not exists api_request_log_created_at_idx
  on public.api_request_log (created_at desc);

-- Royal Shop : catalogue et commandes.
create index if not exists royal_shop_products_category_id_idx
  on royal_shop.products (category_id);

create index if not exists royal_shop_order_items_product_id_idx
  on royal_shop.order_items (product_id);

create index if not exists royal_shop_order_items_order_id_idx
  on royal_shop.order_items (order_id);

create index if not exists royal_shop_orders_user_id_idx
  on royal_shop.orders (user_id);

create index if not exists royal_shop_orders_neighborhood_id_idx
  on royal_shop.orders (neighborhood_id);

create index if not exists royal_shop_orders_city_id_idx
  on royal_shop.orders (city_id);

create index if not exists royal_shop_orders_transport_company_id_idx
  on royal_shop.orders (transport_company_id);

create index if not exists royal_shop_payment_proofs_order_id_idx
  on royal_shop.payment_proofs (order_id);

create index if not exists royal_shop_payment_proofs_verified_by_idx
  on royal_shop.payment_proofs (verified_by);

create index if not exists royal_shop_profiles_default_city_id_idx
  on royal_shop.profiles (default_city_id);

create index if not exists royal_shop_profiles_default_neighborhood_id_idx
  on royal_shop.profiles (default_neighborhood_id);
