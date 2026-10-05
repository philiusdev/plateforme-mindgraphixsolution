-- Acces client apres echeance et contenu editable du site vitrine.

-- Les nouveaux forfaits proposent cinq jours d'essai. Les essais deja ouverts
-- ne changent pas : leur date de fin est deja enregistree sur l'abonnement.
alter table public.billing_plans
  alter column trial_days set default 5;

update public.billing_plans
   set trial_days = 5
 where trial_days > 5;

-- Une facture `past_due` peut avoir quinze jours avant son echeance. La porte
-- d'acces ne se ferme qu'apres une echeance impayee, et reste ouverte si le
-- reglage global est desactive.
create or replace function public.tenant_access_blocked(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.require_active_subscription
       from public.billing_settings s
      where s.id = true),
    false
  ) and public.tenant_a_facture_impayee(p_tenant_id);
$$;

comment on function public.tenant_access_blocked(uuid) is
  'Bloque les routes metier uniquement si le reglage global est actif et si l''espace porte une facture echue impayee. Une facture dont l''echeance est a venir ne coupe pas le delai de reglement.';

revoke all on function public.tenant_access_blocked(uuid) from public, anon, authenticated;
grant execute on function public.tenant_access_blocked(uuid) to service_role;

-- Le contenu public est ecrit exclusivement par l'API d'administration. Les
-- pages legales restent hors de ce document et ne sont pas modifiees.
create table if not exists public.agency_site_content (
  id boolean primary key default true check (id),
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by text
);

insert into public.agency_site_content (id)
values (true)
on conflict (id) do nothing;

alter table public.agency_site_content enable row level security;
revoke all on public.agency_site_content from anon, authenticated;

drop trigger if exists agency_site_content_touch on public.agency_site_content;
create trigger agency_site_content_touch
  before update on public.agency_site_content
  for each row execute function public.touch_updated_at();

-- Les medias sont lisibles publiquement car ils apparaissent sur la vitrine,
-- mais les envois passent uniquement par l'API admin avec service_role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'agency-showcase',
  'agency-showcase',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
   set public = excluded.public,
       file_size_limit = excluded.file_size_limit,
       allowed_mime_types = excluded.allowed_mime_types;
