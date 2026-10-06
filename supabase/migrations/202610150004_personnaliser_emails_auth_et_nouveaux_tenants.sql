update public.auth_email_branding
set subject = 'Votre lien de connexion à Faso Mode',
    heading = 'Connectez-vous à Faso Mode',
    body_text = 'Vous avez demandé un accès à Faso Mode. Utilisez le bouton pour ouvrir votre session ou saisissez le code dans l’application.',
    footer_text = 'L’équipe Faso Mode',
    updated_at = now()
where scope_key = 'platform:fasomode';

update public.auth_email_branding
set subject = 'Votre lien de connexion à Royal Shop',
    heading = 'Connectez-vous à Royal Shop',
    body_text = 'Vous avez demandé un accès à Royal Shop. Utilisez le bouton pour ouvrir votre session ou saisissez le code dans l’application.',
    footer_text = 'L’équipe Royal Shop',
    updated_at = now()
where scope_key = 'platform:royalshop';

update public.auth_email_branding
set subject = 'Votre lien de connexion à MindGraphix Solution',
    heading = 'Connectez-vous à votre espace MGS',
    body_text = 'Vous avez demandé un accès à votre espace MindGraphix Solution. Utilisez le bouton pour ouvrir votre session ou saisissez le code dans l’application.',
    footer_text = 'L’équipe MindGraphix Solution',
    updated_at = now()
where scope_key = 'platform:mgs';

create or replace function public.creer_modele_email_nouveau_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  modele public.auth_email_branding%rowtype;
  nom_marque text;
begin
  select *
  into modele
  from public.auth_email_branding
  where scope_key = 'platform:mgs';

  if not found then
    raise exception 'Le modèle d’e-mail MGS doit exister avant de créer un espace client.';
  end if;

  nom_marque := left(coalesce(nullif(btrim(new.name), ''), 'Votre boutique'), 80);

  insert into public.auth_email_branding (
    scope_key,
    brand_key,
    tenant_id,
    brand_name,
    sender_name,
    reply_to_email,
    subject,
    heading,
    body_text,
    footer_text,
    logo_url,
    primary_color,
    accent_color
  )
  values (
    'tenant:' || new.id::text,
    'mgs',
    new.id,
    nom_marque,
    nom_marque,
    modele.reply_to_email,
    'Votre lien de connexion à ' || left(nom_marque, 100),
    'Connectez-vous à ' || left(nom_marque, 100),
    'Vous avez demandé un accès à ' || nom_marque || '. Utilisez le bouton pour ouvrir votre session ou saisissez le code dans l’application.',
    'L’équipe ' || nom_marque || ' · Un service accompagné par MindGraphix Solution',
    modele.logo_url,
    modele.primary_color,
    modele.accent_color
  )
  on conflict (scope_key) do nothing;

  return new;
end;
$$;

revoke all on function public.creer_modele_email_nouveau_tenant() from public, anon, authenticated;

drop trigger if exists tenants_creer_modele_email on public.tenants;
create trigger tenants_creer_modele_email
  after insert on public.tenants
  for each row
  execute function public.creer_modele_email_nouveau_tenant();

insert into public.auth_email_branding (
  scope_key,
  brand_key,
  tenant_id,
  brand_name,
  sender_name,
  reply_to_email,
  subject,
  heading,
  body_text,
  footer_text,
  logo_url,
  primary_color,
  accent_color
)
select
  'tenant:' || tenant.id::text,
  'mgs',
  tenant.id,
  left(coalesce(nullif(btrim(tenant.name), ''), 'Votre boutique'), 80),
  left(coalesce(nullif(btrim(tenant.name), ''), 'Votre boutique'), 80),
  modele.reply_to_email,
  'Votre lien de connexion à ' || left(coalesce(nullif(btrim(tenant.name), ''), 'Votre boutique'), 100),
  'Connectez-vous à ' || left(coalesce(nullif(btrim(tenant.name), ''), 'Votre boutique'), 100),
  'Vous avez demandé un accès à ' || left(coalesce(nullif(btrim(tenant.name), ''), 'Votre boutique'), 80) || '. Utilisez le bouton pour ouvrir votre session ou saisissez le code dans l’application.',
  'L’équipe ' || left(coalesce(nullif(btrim(tenant.name), ''), 'Votre boutique'), 80) || ' · Un service accompagné par MindGraphix Solution',
  modele.logo_url,
  modele.primary_color,
  modele.accent_color
from public.tenants tenant
cross join public.auth_email_branding modele
where modele.scope_key = 'platform:mgs'
  and tenant.slug not in ('faso-mode', 'royal-shop')
  and not exists (
    select 1
    from public.auth_email_branding existing
    where existing.tenant_id = tenant.id
  )
on conflict (scope_key) do nothing;
