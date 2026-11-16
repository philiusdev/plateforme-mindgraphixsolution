-- Brouillon distinct de la publication, et versions bornees de la vitrine.

-- Deux emplacements sur la meme ligne, comme l'unique ligne de contenu :
-- `content` reste la version PUBLIEE (lue par /api/v1/site-content),
-- `draft_content` porte le travail en cours et n'est jamais lu par le site
-- public. La console ecrit le brouillon puis le copie dans `content` au
-- moment de la publication ; le brouillon est alors efface.
alter table public.agency_site_content
  add column if not exists draft_content jsonb,
  add column if not exists draft_updated_at timestamptz,
  add column if not exists draft_updated_by text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'agency_site_content_draft_object'
  ) then
    alter table public.agency_site_content
      add constraint agency_site_content_draft_object
      check (draft_content is null or jsonb_typeof(draft_content) = 'object');
  end if;
end $$;

comment on column public.agency_site_content.draft_content is
  'Brouillon de la vitrine, non publie. Jamais lu par la route publique ; efface par la publication.';

-- Le trigger d'horodatage ne marque plus la ligne quand seul le brouillon
-- change : `updated_at` doit dire quand la version PUBLIEE a change, sinon la
-- verification post-publication compare un horodatage qui n'a plus ce sens.
drop trigger if exists agency_site_content_touch on public.agency_site_content;
create trigger agency_site_content_touch
  before update on public.agency_site_content
  for each row when (old.content is distinct from new.content)
  execute function public.touch_updated_at();

-- Historique borne des publications : une ligne par publication, avec le
-- document complet (avant fusion avec les cles inconnues), l'acteur et les
-- sections modifiees. La purge des 50 dernieres versions est faite par
-- l'API d'administration au moment de la publication ; cette table n'a pas
-- vocation a etre une seconde trace d'audit.
create table if not exists public.agency_site_content_versions (
  id bigint generated always as identity primary key,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  sections text[] not null default '{}',
  published_by text not null,
  published_at timestamptz not null default now()
);

create index if not exists agency_site_content_versions_date
  on public.agency_site_content_versions (published_at desc, id desc);

alter table public.agency_site_content_versions enable row level security;
revoke all on public.agency_site_content_versions from anon, authenticated;

comment on table public.agency_site_content_versions is
  'Versions publiees de la vitrine, bornees aux 50 dernieres par l''API (purge a la publication). Restaurer = copier en brouillon.';
