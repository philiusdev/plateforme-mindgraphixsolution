-- Reprise des jobs bloques en `en_cours`.
-- 202610240009 - Bail d'execution et recuperation apres worker interrompu.

-- Une fonction serverless peut etre coupee apres avoir pris un job et avant
-- d'ecrire son resultat. Sans bail, la ligne reste `en_cours` pour toujours et
-- aucun worker ne la reprend. Les jobs durent au plus 60 s sur la plateforme :
-- au-dela de 30 minutes, un `execute_le` encore la est necessairement un
-- worker mort, pas un traitement long.

create or replace function public.recuperer_jobs_bloques(
  p_age_minutes integer default 30
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_age integer := greatest(coalesce(p_age_minutes, 30), 1);
  v_seuil timestamptz := pg_catalog.now() - pg_catalog.make_interval(mins => v_age);
  v_recuperes integer := 0;
begin
  update public.jobs
  set
    status = case
      when tentatives >= max_tentatives then 'echec'
      else 'en_attente'
    end,
    execute_le = case
      when tentatives >= max_tentatives then execute_le
      else null
    end,
    termine_le = case
      when tentatives >= max_tentatives then pg_catalog.now()
      else null
    end,
    disponible_a = case
      when tentatives >= max_tentatives then null
      else pg_catalog.now()
    end,
    erreur = 'Execution interrompue: worker expire.',
    updated_at = pg_catalog.now()
  where status = 'en_cours'
    and execute_le is not null
    and execute_le < v_seuil;

  get diagnostics v_recuperes = row_count;
  return v_recuperes;
end;
$$;

comment on function public.recuperer_jobs_bloques(integer)
  is 'Remet en file ou en echec les jobs en_cours dont le bail a expire.';

revoke all on function public.recuperer_jobs_bloques(integer) from public, anon, authenticated;
grant execute on function public.recuperer_jobs_bloques(integer) to service_role;
