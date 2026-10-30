-- L'archivage desactive un site sans supprimer son espace ni ses references.
-- Les identifiants restent en place afin qu'une restauration soit reversible ;
-- la porte d'authentification refuse les sites archives tant que cette date
-- n'est pas remise a NULL.

alter table public.sites
  add column if not exists archived_at timestamptz;

comment on column public.sites.archived_at is
  'Date de desactivation reversible depuis la console. NULL signifie que le site est actif.';

create index if not exists sites_archives_created_at_idx
  on public.sites (created_at desc, id)
  where archived_at is not null;

create index if not exists sites_actifs_created_at_idx
  on public.sites (created_at desc, id)
  where archived_at is null;
