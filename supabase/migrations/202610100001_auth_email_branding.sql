create table if not exists public.auth_email_branding (
  scope_key text primary key,
  brand_key text not null
    check (brand_key in ('fasomode', 'royalshop', 'mgs')),
  tenant_id uuid references public.tenants(id) on delete cascade,
  brand_name text not null
    check (char_length(brand_name) between 2 and 80),
  sender_name text not null
    check (char_length(sender_name) between 2 and 80),
  reply_to_email text,
  subject text not null
    check (char_length(subject) between 2 and 140),
  heading text not null
    check (char_length(heading) between 2 and 120),
  body_text text not null
    check (char_length(body_text) between 2 and 800),
  footer_text text not null
    check (char_length(footer_text) between 2 and 240),
  logo_url text,
  primary_color text not null
    check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  accent_color text not null
    check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  updated_at timestamptz not null default now(),
  constraint auth_email_branding_scope_key_matches check (
    (tenant_id is null and scope_key = 'platform:' || brand_key)
    or
    (tenant_id is not null and brand_key = 'mgs'
      and scope_key = 'tenant:' || tenant_id::text)
  )
);

create unique index if not exists auth_email_branding_platform_brand_idx
  on public.auth_email_branding (brand_key)
  where tenant_id is null;

create unique index if not exists auth_email_branding_tenant_idx
  on public.auth_email_branding (tenant_id)
  where tenant_id is not null;

alter table public.auth_email_branding enable row level security;
revoke all on public.auth_email_branding from public, anon, authenticated;
grant all on public.auth_email_branding to service_role;

insert into public.auth_email_branding (
  scope_key, brand_key, brand_name, sender_name, subject, heading, body_text,
  footer_text, primary_color, accent_color
)
values
  (
    'platform:fasomode', 'fasomode', 'Faso Mode', 'Faso Mode',
    'Votre accès Faso Mode', 'Connectez-vous à Faso Mode',
    'Voici votre code de connexion et votre lien sécurisé pour retrouver votre espace Faso Mode.',
    'L’équipe Faso Mode', '#7A1632', '#E4B04A'
  ),
  (
    'platform:royalshop', 'royalshop', 'Royal Shop', 'Royal Shop',
    'Votre accès Royal Shop', 'Connectez-vous à Royal Shop',
    'Voici votre code de connexion et votre lien sécurisé pour retrouver votre espace Royal Shop.',
    'L’équipe Royal Shop', '#4A3270', '#D8B45A'
  ),
  (
    'platform:mgs', 'mgs', 'MindGraphix Solution', 'MGS Agence',
    'Votre accès sécurisé', 'Connectez-vous à votre espace',
    'Voici votre code de connexion et votre lien sécurisé pour retrouver votre espace.',
    'MindGraphix Solution', '#143D2D', '#E9B949'
  )
on conflict (scope_key) do nothing;

comment on table public.auth_email_branding is
  'Modèles d’authentification personnalisables par plateforme et par espace client. Accessible uniquement depuis les services serveur.';
