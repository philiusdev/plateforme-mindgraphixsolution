-- Création de la table `factures` pour la facturation.
-- 202610240006 — Factures clients.

create table if not exists public.factures (
  id text primary key,
  site_id text not null references public.sites(id) on delete cascade,
  numero text not null,
  montant integer not null, -- en centimes
  devise text not null default 'XOF',
  statut text not null check (statut in (
    'brouillon', 'envoyee', 'payee', 'impayee', 'annulee'
  )),
  date_echeance timestamptz,
  date_paiement timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_factures_site_id on public.factures (site_id);
create index if not exists idx_factures_statut on public.factures (statut);
create index if not exists idx_factures_date_echeance on public.factures (date_echeance);

create or replace trigger factures_updated_at
  before update on public.factures
  for each row
  execute function public.mettre_a_jour_updated_at();

comment on table public.factures is 'Factures émises aux sites clients.';
comment on column public.factures.montant is 'Montant en centimes (devise par défaut XOF).';