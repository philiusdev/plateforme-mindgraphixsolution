-- Index de la console d'administration MGS : les lectures de la cloche de
-- notifications, l'onglet Preuves et les deploiements en echec.
--
-- 202611160009_index_console_mgs.sql
--
-- Cette migration NE S'APPLIQUE PAS TOUTE SEULE : elle est destinee a etre
-- appliquee via le workflow `.github/workflows/base-de-donnees.yml`, apres
-- verification explicite par le mainteneur (bouton « Run workflow » +
-- confirmation). Aucune route, aucun code applicatif ne depend de ces index :
-- ils n'accelerent que des lectures deja en place.
--
-- Forme d'ecriture : `create index if not exists` ordinaire, PAS
-- `create index concurrently`. Le workflow applique les migrations par
-- transaction (`supabase db push`), et `concurrently` y est refuse. Si le
-- volume d'une table devient trop grand pour un `create index` en ligne,
-- l'alternative documentee est :
--   1. sur une replica / en staging :
--      create index concurrently if not exists <nom> on <table> (...);
--   2. noter la commande exacte dans le ticket de changement ;
--   3. reposer le fichier ici apres coup (`create index if not exists` est
--      idempotent : il devient un no-op).
-- `payment_proofs`, `tickets` (partie active) et `sites` (deployments en
-- erreur) sont des tables modestes au moment de cette migration : l'index
-- ordinaire y est acceptable. `api_request_log` — table la plus volumineuse de
-- la plateforme — n'est volontairement PAS indexee ici (voir
-- docs/performance-budgets.md, rubrique « Index evalues et ecartes »).
--
-- Retour arriere (manuel, dans l'ordre inverse) :
--   drop index if exists public.sites_deploiements_erreur_idx;
--   drop index if exists public.tickets_alertes_actives_idx;
--   drop index if exists public.payment_proofs_status_created_idx;
--
-- Estimation des tailles (a revalider sur replica avant application) :
--   - payment_proofs_status_created_idx : ~ 24 octets/ligne. 10 000 preuves
--     ~ 300 Ko. Croissance liee au nombre de reglements client.
--   - tickets_alertes_actives_idx : index PARTIEL (archived_at is null) par
--     (priority, created_at desc) : seul le vivier "actifs" est indexe.
--     Quelques centaines de lignes ~ < 100 Ko aujourd'hui.
--   - sites_deploiements_erreur_idx : index PARTIEL (archived_at is null et
--     deployment_status = 'error') : uniquement les deploiements en echec
--     encore actifs. Tres petit (quelques dizaines de lignes).

begin;

-- 1. Onglet « Preuves » de la console : la file est lue par statut, triee
--    de la plus recente a la plus ancienne, borne a 20 ou 50 lignes
--    (app/api/admin/agency/facturation/preuves/route.ts). L'index existant
--    `payment_proofs_status_idx` (status) filtre mais ne couvre pas le tri :
--    sans ce composite, chaque ouverture de la file trie en memoire les
--    preuves du statut demande.
create index if not exists payment_proofs_status_created_idx
  on public.payment_proofs (status, created_at desc);

comment on index public.payment_proofs_status_created_idx is
  'File des preuves par statut, plus recentes d''abord. Sert le tri `order(created_at desc)` du statut filtre sans tri en memoire. Pose par 202611160009.';

-- 2. Cloche de notifications (poll ~ 1 min cote console) : tickets
--    « urgent » et « high » encore actifs, tries du plus recent
--    (app/api/admin/notifications/route.ts). Aucun index existant ne
--    commence par `priority` : `tickets_actifs_queue_idx` commence par
--    `status_rank, priority_rank` (ordre de file, pas `created_at`), et
--    `tickets_priority_queue_idx` n'est pas restreint aux actifs. Cet index
--    partiel couvre exactement le predicat de la cloche.
create index if not exists tickets_alertes_actives_idx
  on public.tickets (priority, created_at desc)
  where archived_at is null;

comment on index public.tickets_alertes_actives_idx is
  'Cloche de notifications : tickets urgent/high actifs, plus recents d''abord. Partiel sur les tickets non archives. Pose par 202611160009.';

-- 3. Cloche de notifications : deploiements Vercel en echec, plus recents
--    d''abord, parmi les sites non archives (app/api/admin/notifications/route.ts:
--    `eq("deployment_status","error").is("archived_at", null)`, tri
--    `deployment_updated_at` desc terminaux nuls). Aucun index
--    n'existe sur `deployment_status` ni sur `deployment_updated_at` dans
--    les migrations du depot : la cloche parcourt aujourd'hui `sites` entier
--    a chaque minute. Ce partiel ne contient que les projets reellement en
--    echec.
create index if not exists sites_deploiements_erreur_idx
  on public.sites (deployment_status, deployment_updated_at desc nulls last)
  where archived_at is null and deployment_status = 'error';

comment on index public.sites_deploiements_erreur_idx is
  'Cloche de notifications : deploiements Vercel en echec, trie du plus recent. Partiel sur les sites actifs en echec. Pose par 202611160009.';

commit;
