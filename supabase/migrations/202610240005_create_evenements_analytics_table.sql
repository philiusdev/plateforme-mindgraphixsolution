-- Creation de la table `evenements_analytics` pour le suivi analytics.
-- 202610240005 - Evenements analytics metier.

create table if not exists public.evenements_analytics (
  id bigserial primary key,
  type text not null check (type in (
    'demande_creee', 'demande_acceptee', 'demande_refusee',
    'devis_envoye', 'paiement_effectue', 'facture_impayee',
    'abonnement_actif', 'abonnement_expire',
    'connexion_site', 'deconnexion_site',
    'webhook_envoye', 'job_echec', 'erreur_api'
  )),
  site_id uuid references public.sites(id) on delete set null,
  tenant_id uuid references public.tenants(id) on delete set null,
  donnees jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_evenements_analytics_type_created
  on public.evenements_analytics (type, created_at desc);

create index if not exists idx_evenements_analytics_site_created
  on public.evenements_analytics (site_id, created_at desc);

comment on table public.evenements_analytics is 'Evenements analytics metier pour rapports et tableaux de bord.';

alter table public.evenements_analytics enable row level security;
revoke all on table public.evenements_analytics from anon, authenticated;
grant select, insert, update, delete on table public.evenements_analytics to service_role;
