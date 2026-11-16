-- Phase 1/2 du cahier des charges MGS : tracabilite des operations de cycle de
-- vie des sites (archiver, restaurer, supprimer), protection des projets
-- critiques et sauvegarde prealable avant suppression.
--
-- 202611160001_site_operations_et_protections.sql
--
-- Contenu :
--   1. public.site_operations : une ligne par operation, etapes et verification
--      par URL en jsonb. Index unique partiel : une seule operation en cours
--      par site (la contrainte existait nulle part avant cette migration).
--   2. public.protected_projects : noms de projets qui refusent toute
--      suspension/suppression depuis le Centre de controle (plateforme et
--      vitrine, ainsi que tout projet inscrit en base par un proprietaire).
--   3. public.sites.protected : ceinture supplementaire, lue par les routes.
--   4. public.site_deletion_backups : export prealable a toute suppression
--      (configuration Vercel assainie, noms de variables, coordonnees du
--      depot, etat des lignes de donnees du site). 30 jours de conservation,
--      aucune purge automatique : la suppression de cette table est une
--      decision manuelle.
--
-- Retour arriere (a executer manuellement, dans l'ordre inverse) :
--   drop table if exists public.site_deletion_backups;
--   alter table public.sites drop column if exists protected;
--   drop table if exists public.protected_projects;
--   drop table if exists public.site_operations;
--
-- Les contraintes renommees ou ajoutees ne sont pas restaurees par ce retour
-- arriere : cette migration n'en renomme aucune.

begin;

-- 1. Journal d'operations de cycle de vie des sites -------------------------

create table if not exists public.site_operations (
  id bigint generated always as identity primary key,
  -- SET NULL (et non CASCADE) : la trace de l'operation doit survivre a la
  -- suppression du site pour que l'audit reste possible apres coup.
  site_id uuid references public.sites (id) on delete set null,
  type text not null check (type in ('archiver', 'restaurer', 'supprimer')),
  status text not null default 'pending'
    check (status in ('pending', 'running', 'succeeded', 'failed', 'partial')),
  correlation_id text not null,
  requested_by text not null,
  raison text,
  environnement text,
  snapshot_before jsonb,
  steps jsonb not null default '[]'::jsonb,
  verification jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

-- Un seul chantier en cours par site : deux administrateurs ne peuvent pas
-- suspendre le meme site en meme temps (le second recoit 409).
create unique index if not exists site_operations_en_cours_par_site
  on public.site_operations (site_id)
  where status in ('pending', 'running');

create index if not exists site_operations_site_created_at_idx
  on public.site_operations (site_id, created_at desc);

alter table public.site_operations enable row level security;
revoke all on public.site_operations from anon, authenticated;
grant select, insert, update on public.site_operations to service_role;

comment on table public.site_operations is
  'Trace machine-a-etats des operations archiver/restaurer/supprimer sur les sites. Une etape est une ligne de steps (jsonb) : etape, etat, detail, debut, fin.';
comment on column public.site_operations.snapshot_before is
  'Etat exact avant l operation : Vercel (paused, ssoProtection, dernier deploiement READY, variables), base (archive flags), inventaire et empreintes des URL publiques.';
comment on column public.site_operations.verification is
  'Resultat par URL : url, code HTTP, bloquee, methode, verifie_a.';

-- 2. Projets proteges --------------------------------------------------------
-- Le nom du projet Vercel est la reference stable dont disposent les routes ;
-- l identifiant (prj_...) est ecrit par l application au premier refus si
-- besoin, mais n est jamais necessaire pour refuser.

create table if not exists public.protected_projects (
  project_name text primary key,
  motif text not null default 'Projet critique : refus de toute suspension et suppression depuis le Centre de controle.',
  created_at timestamptz not null default now(),
  created_by text not null default 'migration'
);

alter table public.protected_projects enable row level security;
revoke all on public.protected_projects from anon, authenticated;
grant select, insert, delete on public.protected_projects to service_role;

comment on table public.protected_projects is
  'Projets qui ne peuvent jamais etre suspendus ni supprimes depuis le Centre. Retrait ou ajout : hors interface, par action SQL manuelle auditee.';

insert into public.protected_projects (project_name, motif, created_by)
values
  ('plateforme-mindgraphixsolution', 'La plateforme elle-meme : jamais suspendable ni supprimable.', 'migration'),
  ('site-vitrine-mindgraphixsolution', 'La vitrine publique de MindGraphix : jamais suspendable ni supprimable.', 'migration')
on conflict (project_name) do nothing;

-- 3. Ceinture supplementaire sur sites --------------------------------------

alter table public.sites
  add column if not exists protected boolean not null default false;

comment on column public.sites.protected is
  'Ceinture supplementaire : true refuse toute suspension et toute suppression du site, quel que soit le role.';

-- 4. Sauvegarde prealable a la suppression ----------------------------------

create table if not exists public.site_deletion_backups (
  id uuid primary key default gen_random_uuid(),
  -- Absence de cle etrangere volontaire : la sauvegarde survit au site.
  site_id uuid not null,
  site_name text not null,
  tenant_id uuid,
  payload jsonb not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  -- 30 jours de conservation indicatifs : aucune purge automatique n existe,
  -- la suppression de ces lignes reste une decision manuelle et auditee.
  expires_at timestamptz not null default (now() + interval '30 days')
);

create index if not exists site_deletion_backups_created_at_idx
  on public.site_deletion_backups (created_at desc);

alter table public.site_deletion_backups enable row level security;
revoke all on public.site_deletion_backups from anon, authenticated;
grant select, insert, delete on public.site_deletion_backups to service_role;

comment on table public.site_deletion_backups is
  'Export cree avant toute suppression definitive : ligne du site, ligne du tenant, configuration Vercel assainie, noms de variables, meta du depot GitHub, compteurs des donnees liees au site.';

commit;
