-- Statut `annule` pour les jobs retires de la file avant execution.
-- 202610240010 - Annulation propre d'un job en attente ou planifie.

alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add constraint jobs_status_check check (status in (
  'en_attente', 'en_cours', 'termine', 'echec', 'planifie', 'annule'
));

comment on column public.jobs.status is
  'en_attente, en_cours, termine, echec, planifie ou annule. Un job annule ne peut plus etre pris par un worker.';
