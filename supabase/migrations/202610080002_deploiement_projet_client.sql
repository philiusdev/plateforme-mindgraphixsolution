alter table public.sites
  add column if not exists github_repository text,
  add column if not exists vercel_project_id text,
  add column if not exists deployment_status text;

alter table public.sites
  drop constraint if exists sites_deployment_status_valide;

alter table public.sites
  add constraint sites_deployment_status_valide
  check (deployment_status is null or deployment_status in ('queued', 'ready', 'error'));

comment on column public.sites.github_repository is
  'Nom complet du dépôt GitHub provisionné pour ce site, sans jeton ni secret.';
comment on column public.sites.vercel_project_id is
  'Identifiant du projet Vercel provisionné pour ce site.';
comment on column public.sites.deployment_status is
  'Dernier état connu du déploiement automatisé : queued, ready ou error.';
