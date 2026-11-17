-- Plateforme : quel magasin porte quel schema de moyens de paiement.
--
-- Chaque boutique gere ses propres moyens de paiement manuels dans son
-- propre schema (regle metier : le marchand possede ses instructions /
-- ses numero de telephone). La console les edite via service_role en
-- service de lecture/ecriture par-tenant. Cette table decrit COMMENT.
--
-- Colonnes :
--   tenant_id    : le tenant gere (public.tenants)
--   schema_name  : schema Postgres du magasin (ex. 'royal_shop',
--                  'faso_mode')
--   editor_kind  : 'table'           -> lecture/ecriture de lignes
--                                       dans `schema_name.payment_methods`
--                  'jsonb_settings'  -> les moyens et portefeuilles sont des
--                                       colonnes jsonb d'une ligne unique de
--                                       `schema_name.site_settings`
--   table_name   : nom de la table qui porte les lignes ('table' uniquement,
--                  ex. 'payment_methods')
--
-- Idempotente : create-or-replace partout. Revocation/grant dediee.
--
-- RETOUR ARRIERE (a jouer manuellement si necessaire, jamais
-- automatiquement) :
--   drop table if exists public.site_paiements_config;

begin;
set local search_path = public, extensions;

create table if not exists public.site_paiements_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  schema_name text not null,
  editor_kind text not null check (editor_kind in ('table', 'jsonb_settings')),
  table_name text,
  constraint site_paiements_config_schema_valide
    check (schema_name ~ '^[a-z_][a-z0-9_]*$'),
  constraint site_paiements_config_table_exigee
    check ((editor_kind = 'table') = (table_name is not null))
);

comment on table public.site_paiements_config is
  'Descripteur par-tenant indiquant ou la console lit et ecrit les moyens de paiement manuels du magasin.';

alter table public.site_paiements_config enable row level security;

revoke all on public.site_paiements_config from public, anon, authenticated;
grant select, insert, update, delete on public.site_paiements_config to service_role;

-- Ammorcage les deux magasins existants.
insert into public.site_paiements_config (tenant_id, schema_name, editor_kind, table_name)
values
  ('11f69a5f-9733-4eb2-bd87-48eddf605d3b', 'royal_shop', 'table', 'payment_methods'),
  ('a601539d-3fa7-4078-9bfa-a904a96295a8', 'faso_mode', 'jsonb_settings', null)
on conflict (tenant_id) do nothing;

commit;
