-- Catalogue de l'agence : coordonnées publiées et offres mises en avant.
--
-- Ces données alimentent l'onglet « Mon agence » affiché dans le dashboard des
-- boutiques clientes (Royal Shop, Faso Mode…). Elles sont gérables depuis
-- « Paramètres agence » dans l'admin de la plateforme, sans redéploiement : une
-- offre ajoutée ici apparaît automatiquement sur tous les sites clients.
--
-- RLS activée et aucun privilège accordé à anon/authenticated : ces tables ne
-- sont lues que par la plateforme (service_role) et servies aux sites clients
-- via /api/v1/agency, après authentification de leur clé de site.

create table if not exists public.agency_settings (
  id boolean primary key default true check (id),
  name text not null default 'MindGraphixSolution',
  whatsapp text,
  email text,
  website text,
  updated_at timestamptz not null default now()
);

create table if not exists public.agency_offers (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 120),
  description text not null check (char_length(description) between 3 and 280),
  whatsapp_message text not null default '',
  active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists agency_offers_active_order_idx on public.agency_offers(active, display_order);

alter table public.agency_settings enable row level security;
alter table public.agency_offers enable row level security;
revoke all on public.agency_settings from anon, authenticated;
revoke all on public.agency_offers from anon, authenticated;

-- Ligne unique : l'identité de l'agence, modifiable depuis l'admin.
insert into public.agency_settings (id, name) values (true, 'MindGraphixSolution')
on conflict (id) do nothing;

-- Offres de départ. Elles sont modifiables ou supprimables depuis l'admin ;
-- display_order fixe leur ordre d'affichage.
insert into public.agency_offers (title, description, whatsapp_message, display_order) values
  ('Application mobile pour votre boutique', 'Une application sur téléphone pour vendre même quand vous n''êtes pas à l''ordinateur.', 'Bonjour MindGraphixSolution, je souhaite des informations sur une application mobile pour ma boutique.', 1),
  ('Formation à la gestion de votre site', 'Nous vous expliquons comment ajouter vos produits, vos photos et vos commandes.', 'Bonjour MindGraphixSolution, je souhaite une formation pour mieux gérer mon site.', 2),
  ('Flyers et affiches pour votre boutique', 'Des images professionnelles pour annoncer vos ventes et vos promotions.', 'Bonjour MindGraphixSolution, je souhaite des flyers et affiches pour ma boutique.', 3)
on conflict do nothing;
