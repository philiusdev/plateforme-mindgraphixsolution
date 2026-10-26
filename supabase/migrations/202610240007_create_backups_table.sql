-- Creation de la table `backups` pour le suivi des sauvegardes.
-- 202610240007 - Sauvegardes et restauration.

create table if not exists public.backups (
  id text primary key,
  type text not null check (type in ('complete', 'partielle')),
  statut text not null check (statut in ('en_cours', 'terminee', 'echec')),
  taille_octets bigint,
  chemin text,
  erreur text,
  created_at timestamptz not null default now(),
  terminee_le timestamptz
);

create index if not exists idx_backups_created_at on public.backups (created_at desc);
create index if not exists idx_backups_statut on public.backups (statut);

comment on table public.backups is 'Historique des sauvegardes de la plateforme MGS.';

alter table public.backups enable row level security;
revoke all on table public.backups from anon, authenticated;
grant select, insert, update, delete on table public.backups to service_role;
