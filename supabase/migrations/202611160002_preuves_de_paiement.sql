-- Preuves de paiement (photos / PDF de recu, depot dans un bucket prive).
--
-- 202611160002_preuves_de_paiement.sql
--
-- A : le client d'un site envoie une photo / son PDF de recu pour la facture
-- qu'il doit regle. B : en personne a l'agence, le personnel enregistre le
-- reglement avec le meme depot de preuve. Dans les deux cas, la facture ne
-- passe jamais payee toute seule : un administrateur valide la preuve, en
-- verifiant le montant et la reference contre son releve, avec reauthentification
-- et journal.

begin;

-- Bucket prive : service_role uniquement, aucune route anonyme ne le lit.
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public)
    values ('payment-proofs', 'payment-proofs', false)
    on conflict (id) do nothing;
  end if;
end $$;

create table if not exists public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- Deux univers de facturation : billing_invoices (abonnement plateforme) et
  -- agency_invoices (prestation d'agence). Le type porte le choix.
  invoice_kind text not null check (invoice_kind in ('billing_invoices', 'agency_invoices')),
  invoice_id uuid not null,
  invoice_number text not null check (char_length(invoice_number) between 1 and 60),
  -- Chemin dans le bucket prive : {tenant_id}/{preuve_id}.{extension}
  file_path text not null unique,
  -- SHA-256 du contenu : refuse un recu redepose a l'identique.
  file_hash text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
  file_bytes integer not null check (file_bytes > 0 and file_bytes <= 5242880),
  file_name text check (file_name is null or char_length(file_name) between 1 and 240),
  -- Montant declare en centimes ; la verification reste a l'administrateur,
  -- sur son releve. Aucune addition du serveur : c'est voulu.
  amount_declared integer not null check (amount_declared >= 0),
  -- Reference de transaction cote prestataire (Wave, Orange Money, virement...).
  transaction_ref text not null check (char_length(transaction_ref) between 3 and 120),
  declared_by text not null check (char_length(declared_by) between 3 and 200),
  source text not null default 'site' check (source in ('site', 'agence')),
  status text not null default 'en_attente'
    check (status in ('en_attente', 'validee', 'rejetee')),
  reviewed_by text,
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_proofs_tenant_created_idx
  on public.payment_proofs (tenant_id, created_at desc);
create index if not exists payment_proofs_invoice_idx
  on public.payment_proofs (invoice_kind, invoice_id);
create index if not exists payment_proofs_status_idx
  on public.payment_proofs (status);

alter table public.payment_proofs enable row level security;
revoke all on public.payment_proofs from anon, authenticated;
grant select, insert, update, delete on public.payment_proofs to service_role;

-- Heritage du trigger updated_at (si present dans la base).
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'mettre_a_jour_updated_at') then
    execute 'create trigger payment_proofs_updated_at before update on public.payment_proofs
              for each row execute function public.mettre_a_jour_updated_at()';
  end if;
end $$;

comment on table public.payment_proofs is
  'Preuves de paiement (photos / PDF de recu). Le fichier reste dans un bucket prive ; seuls servent les administrateurs.';
comment on column public.payment_proofs.file_hash is
  'SHA-256 du contenu : une preuve redeposee a l''identique est refusee.';
comment on column public.payment_proofs.source is
  'site : preuve envoyee depuis l''espace client ; agence : reglement en personne (comptoir).';
comment on column public.payment_proofs.amount_declared is
  'Montant declare en centimes ; la verification est toujours humaine (releve / application prestataire), jamais automatique.';

commit;
