-- Facturation et abonnements, commune a tous les espaces clients.
--
-- Aucun prestataire de paiement n'a ete choisi a ce jour. On installe donc la
-- couche neutre : catalogue, abonnements, factures, et le droit d'acces. Le
-- branchement d'un prestataire (Wave, Orange Money, carte) se fera derriere
-- `lib/billing/provider.ts`, sans toucher au schema ni a l'interface.
--
-- Rappel de securite : sur le schema `public`, les privileges par defaut
-- accordent ALL a `anon` et `authenticated` (voir migration de fondation).
-- Toute table de facturation contient des montants et des references de
-- paiement : on retire explicitement ces droits, et on corrige aussi le
-- defaut pour que les prochaines tables ne soient pas exposees par megarde.

-- ----------------------------------------------------------------------------
-- Privileges par defaut
--
-- Toutes les lectures et ecritures passent par l'API, qui utilise
-- SUPABASE_SERVICE_ROLE_KEY (bypass RLS). Les schemas clients utilisent la cle
-- anonyme pour LEUR propre boutique, dans LEUR schema : ils ne sont pas
-- affectes. On ne touche donc qu'au defaut du schema `public`.
-- ----------------------------------------------------------------------------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- ----------------------------------------------------------------------------
-- Catalogue
-- ----------------------------------------------------------------------------
create table if not exists public.billing_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  description text,
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null default 'month' check (billing_interval in ('month', 'year')),
  features jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  trial_days integer not null default 0 check (trial_days >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.billing_plans is
  'Offres disponibles. Les montants sont des prix de liste : la remise eventuelle se porte sur la facture.';

-- ----------------------------------------------------------------------------
-- Abonnements : un seul actif par espace, c'est la contrainte metier.
-- ----------------------------------------------------------------------------
create table if not exists public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references public.tenants (id) on delete cascade,
  plan_id uuid not null references public.billing_plans (id) on delete restrict,
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete')),
  provider text not null default 'none',
  provider_customer_ref text,
  provider_subscription_ref text,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_subscription_period_ordonne check (current_period_end > current_period_start)
);

create index if not exists billing_subscriptions_plan_id_idx on public.billing_subscriptions (plan_id);
create index if not exists billing_subscriptions_statut_idx on public.billing_subscriptions (status);

comment on column public.billing_subscriptions.provider is
  'Prestataire de paiement. La valeur `none` signifie : encaissement enregistre a la main.';

-- ----------------------------------------------------------------------------
-- Factures
-- ----------------------------------------------------------------------------
create table if not exists public.billing_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  subscription_id uuid references public.billing_subscriptions (id) on delete set null,
  number text not null unique,
  status text not null default 'draft' check (status in ('draft', 'open', 'paid', 'void', 'uncollectible')),
  amount_cents integer not null default 0 check (amount_cents >= 0),
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  period_start date,
  period_end date,
  issued_at timestamptz not null default now(),
  due_at timestamptz,
  paid_at timestamptz,
  provider_invoice_ref text,
  created_at timestamptz not null default now(),
  constraint billing_invoice_coherence check (
    (status <> 'paid' or paid_at is not null)
    and (paid_at is null or paid_at >= issued_at)
  )
);

create index if not exists billing_invoices_tenant_id_idx on public.billing_invoices (tenant_id);
create index if not exists billing_invoices_subscription_id_idx on public.billing_invoices (subscription_id);
-- Index partiel : les impayees sont la seule liste consultee en routine.
create index if not exists billing_invoices_impayees_idx
  on public.billing_invoices (tenant_id, due_at)
  where status in ('open', 'uncollectible');

create table if not exists public.billing_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.billing_invoices (id) on delete cascade,
  description text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  amount_cents integer not null check (amount_cents >= 0),
  created_at timestamptz not null default now(),
  constraint billing_ligne_coherence check (amount_cents = quantity * unit_price_cents)
);

create index if not exists billing_invoice_lines_invoice_id_idx on public.billing_invoice_lines (invoice_id);

-- ----------------------------------------------------------------------------
-- Reglages : une seule ligne, garantie par la cle.
-- ----------------------------------------------------------------------------
create table if not exists public.billing_settings (
  id boolean primary key default true check (id),
  require_active_subscription boolean not null default false,
  default_currency text not null default 'XOF' check (default_currency ~ '^[A-Z]{3}$'),
  invoice_prefix text not null default 'MGS',
  updated_at timestamptz not null default now()
);

insert into public.billing_settings (id) values (true) on conflict (id) do nothing;

comment on column public.billing_settings.require_active_subscription is
  'Tant que ce reglage est faux, un espace sans abonnement actif continue d''acceder a ses donnees. Il permet de basculer la facturation en service sans couper l''acces des clients deja en place.';

-- ----------------------------------------------------------------------------
-- Fermeture de l'acces direct aux tables
--
-- RLS activee + aucun droit pour anon/authenticated : les seules entrees
-- possibles sont les routes API, qui utilisent la cle service_role.
-- ----------------------------------------------------------------------------
alter table public.billing_plans enable row level security;
alter table public.billing_subscriptions enable row level security;
alter table public.billing_invoices enable row level security;
alter table public.billing_invoice_lines enable row level security;
alter table public.billing_settings enable row level security;

revoke all on public.billing_plans from anon, authenticated;
revoke all on public.billing_subscriptions from anon, authenticated;
revoke all on public.billing_invoices from anon, authenticated;
revoke all on public.billing_invoice_lines from anon, authenticated;
revoke all on public.billing_settings from anon, authenticated;

-- ----------------------------------------------------------------------------
-- Horodatage de mise a jour
-- ----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists billing_subscriptions_touch on public.billing_subscriptions;
create trigger billing_subscriptions_touch
  before update on public.billing_subscriptions
  for each row execute function public.touch_updated_at();

drop trigger if exists billing_settings_touch on public.billing_settings;
create trigger billing_settings_touch
  before update on public.billing_settings
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- Numerotation des factures
--
-- Une sequence plutot qu'un max()+1 : deux factures creees en meme temps ne
-- peuvent pas obtenir le meme numero.
-- ----------------------------------------------------------------------------
create sequence if not exists public.billing_invoice_seq start 1;

create or replace function public.next_invoice_number(p_prefix text default 'MGS')
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_next bigint;
begin
  select nextval('public.billing_invoice_seq') into v_next;
  return upper(coalesce(nullif(trim(p_prefix), ''), 'MGS'))
    || '-' || to_char(now(), 'YYYY') || '-' || lpad(v_next::text, 5, '0');
end;
$$;

revoke all on function public.next_invoice_number(text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- Fonctions de decision, appelees par les politiques RLS
-- ----------------------------------------------------------------------------
create or replace function public.billing_requires_active_subscription()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select require_active_subscription from public.billing_settings where id), false);
$$;

revoke all on function public.billing_requires_active_subscription() from public, anon;
grant execute on function public.billing_requires_active_subscription() to authenticated;

-- Abonne de fait si l'essai ou la periode payee court encore. Une facture
-- impayee fait tomber l'abonnement en `past_due`, donc l'acces est coupe
-- uniquement quand la periode est reellement echue, pas au premier retard.
create or replace function public.tenant_has_active_subscription(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.billing_subscriptions s
    where s.tenant_id = p_tenant_id
      and s.status in ('trialing', 'active')
      and s.current_period_end > now()
  );
$$;

revoke all on function public.tenant_has_active_subscription(uuid) from public, anon;
grant execute on function public.tenant_has_active_subscription(uuid) to authenticated;

comment on function public.tenant_has_active_subscription(uuid) is
  'Vrai si l''espace a un abonnement actif ou un essai en cours, periode non echue.';

-- Regle unique, a recopier dans les politiques qui doivent conditioner l'acces :
--   not public.billing_requires_active_subscription()
--   or public.tenant_has_active_subscription(<tenant_id>)

-- ----------------------------------------------------------------------------
-- Offres initiales
--
-- Montants provisoires, a valider avec le client. Le marche est le Burkina
-- Faso : la devise de reference est le franc CFA (XOF).
-- ----------------------------------------------------------------------------
insert into public.billing_plans (code, name, description, price_cents, currency, billing_interval, features, trial_days, sort_order)
values
  ('essentiel', 'Essentiel',
   'Boutique en ligne, catalogue et commandes.',
   2500000, 'XOF', 'month',
   '["Catalogue en ligne", "Commandes et paiements a la livraison", "Tableau de bord"]'::jsonb,
   14, 1),
  ('professionnel', 'Professionnel',
   'Essentiel, plus le pilotage de l''offre et les espaces clients.',
   6000000, 'XOF', 'month',
   '["Tout Essentiel", "Espaces clients", "Statistiques de ventes", "Campagnes d''annonces"]'::jsonb,
   14, 2),
  ('entreprise', 'Entreprise',
   'Professionnel, plus la multi-boutique et l''accompagnement.',
   15000000, 'XOF', 'month',
   '["Tout Professionnel", "Plusieurs boutiques", "Accompagnement dedie"]'::jsonb,
   30, 3)
on conflict (code) do nothing;
