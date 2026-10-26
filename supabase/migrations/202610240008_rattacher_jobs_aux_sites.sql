-- Rattachement des jobs a un site et ordre de priorite executable en base.
-- 202610240008 - Jobs: site_id, rang de priorite et index de prise.

-- Un job appartient a un site quand il a ete cree par son API. Les jobs
-- globaux (sauvegarde, rapport) restent sans site. La cle etrangere rend le
-- rattachement verifiable et supprime les jobs d'un site supprime.
alter table public.jobs
  add column if not exists site_id uuid references public.sites(id) on delete cascade;

-- Le rang evite de trier une colonne texte dont l'ordre alphabetique
-- ("basse" < "critique" < "haute" < "normale") n'est pas l'ordre metier.
-- Colonne generee : elle ne peut pas diverger de `priority`.
alter table public.jobs
  add column if not exists priority_rang smallint
  generated always as (
    case priority
      when 'critique' then 0
      when 'haute' then 1
      when 'normale' then 2
      else 3
    end
  ) stored;

-- Reprise des jobs crees avant la colonne. Le motif refuse tout ce qui n'est
-- pas un UUID : une meta libre ne doit pas faire echouer la migration.
update public.jobs
set site_id = case
  when meta->>'siteId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (meta->>'siteId')::uuid
  else null
end
where site_id is null
  and meta ? 'siteId';

-- Un job en attente sans date de disponibilite n'etait jamais pris par
-- l'ancienne requete (`disponible_a <= now()` est faux avec NULL). On le rend
-- visible immediatement.
update public.jobs
set disponible_a = created_at
where disponible_a is null
  and status in ('en_attente', 'planifie');

-- Un job planifie dont l'echeance est passee est en attente, pas encore
-- planifie : le worker doit le voir sans attendre une autre transition.
update public.jobs
set status = 'en_attente'
where status = 'planifie'
  and disponible_a <= pg_catalog.now();

create index if not exists idx_jobs_site_created
  on public.jobs (site_id, created_at desc);

-- Index de prise : le worker filtre les deux statuts prets et trie par rang,
-- puis par date de disponibilite et de creation.
create index if not exists idx_jobs_file_attente
  on public.jobs (priority_rang, disponible_a, created_at)
  where status in ('en_attente', 'planifie');

comment on column public.jobs.site_id is 'Site proprietaire du job; null pour un job global.';
comment on column public.jobs.priority_rang is 'Rang de priorite calcule: 0 critique, 1 haute, 2 normale, 3 basse.';

alter table public.jobs enable row level security;
revoke all on table public.jobs from anon, authenticated;
grant select, insert, update, delete on table public.jobs to service_role;
