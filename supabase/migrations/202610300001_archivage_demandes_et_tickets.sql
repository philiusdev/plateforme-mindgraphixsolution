-- Archiver les demandes de devis, les demandes agence et les tickets sans les supprimer.
--
-- L'archivage est une date, pas un statut metier : `status` continue de dire
-- ou en est le dossier, `archived_at` dit seulement qu'il a ete range. Deux
-- colonnes separees evitent d'inventer un statut « archive » qui devrait etre
-- ajoute a chaque filtre et a chaque contrainte existante.
--
-- La console lit par defaut les dossiers actifs (`archived_at is null`) ; un
-- filtre explicite demande les archives ou les deux. Les demandes deja
-- presentes restent actives : ajouter la colonne ne change pas leur etat.

alter table public.leads
  add column if not exists archived_at timestamptz;

alter table public.tickets
  add column if not exists archived_at timestamptz;

alter table public.agency_requests
  add column if not exists archived_at timestamptz;

comment on column public.leads.archived_at is
  'Date a laquelle la demande a ete archivee depuis la console. NULL signifie active. Ne remplace pas le statut metier.';

comment on column public.tickets.archived_at is
  'Date a laquelle le ticket a ete archive depuis la console. NULL signifie actif. Ne remplace pas le statut metier.';

comment on column public.agency_requests.archived_at is
  'Date a laquelle la demande agence a ete archivee depuis la console. NULL signifie active. Ne remplace pas le statut metier.';

-- Les listes par defaut trient les dossiers actifs par date de creation. Les
-- index partiels gardent ces parcours etroits sans peser sur les archives.
create index if not exists leads_actifs_created_at_idx
  on public.leads (created_at desc, id)
  where archived_at is null;

create index if not exists leads_archives_created_at_idx
  on public.leads (created_at desc, id)
  where archived_at is not null;

create index if not exists agency_requests_actives_created_at_idx
  on public.agency_requests (tenant_id, created_at desc, id)
  where archived_at is null;

create index if not exists agency_requests_archives_created_at_idx
  on public.agency_requests (tenant_id, created_at desc, id)
  where archived_at is not null;

-- La file des tickets garde son tri par statut et priorite : l'index partiel
-- porte les memes colonnes que `tickets_priority_queue_idx`, restreint aux
-- tickets actifs, qui sont ceux que la console affiche par defaut.
create index if not exists tickets_actifs_queue_idx
  on public.tickets (status_rank, priority_rank, created_at desc, id)
  where archived_at is null;

create index if not exists tickets_archives_created_at_idx
  on public.tickets (created_at desc, id)
  where archived_at is not null;

-- Les mesures du bandeau ne comptent que les dossiers encore au travail : un
-- ticket archive n'est plus « ouvert » pour l'operateur, et une demande rangee
-- ne doit plus gonfler la file d'attente. Le reste de la fonction est recopie
-- tel quel depuis 202610120002.
create or replace function public.mesures_plateforme(p_seuil timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'active_tenants', (select count(*) from public.tenants where status = 'active'),
    'total_sites', (select count(*) from public.sites),
    'live_sites', (select count(*) from public.sites where reachable is true),
    'unreachable_sites', (select count(*) from public.sites where reachable is false),
    'idle_sites', (
      select count(*) from public.sites
      where reachable is true
        and (last_seen_at is null or last_seen_at < p_seuil)
    ),
    'open_leads', (
      select count(*) from public.leads
      where status in ('nouveau', 'contacte')
        and archived_at is null
    ),
    'open_tickets', (
      select count(*) from public.tickets
      where status = 'ouvert'
        and archived_at is null
    )
  );
$$;

comment on function public.mesures_plateforme(timestamptz) is
  'Les sept mesures du bandeau d''administration, en une requete. Les demandes nouvelles et celles en cours de contact restent ouvertes jusqu''a leur cloture ou conversion; les dossiers archives ne sont plus comptes dans les files.';

revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
grant execute on function public.mesures_plateforme(timestamptz) to service_role;
