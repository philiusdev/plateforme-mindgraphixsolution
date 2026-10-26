-- Limite la reprise des jobs bloques au site appelant.
-- 202610240011 - Isolation des requetes de boutique.

-- Une requete de boutique ne doit pas modifier la file globale ni celle d'une
-- autre boutique. La fonction accepte donc un site optionnel : NULL pour le
-- cron (toute la plateforme), un uuid pour l'entretien declenche par un site.

drop function if exists public.recuperer_jobs_bloques(integer);

create or replace function public.recuperer_jobs_bloques(
  p_age_minutes integer default 30,
  p_site_id uuid default null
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
    and execute_le < v_seuil
    and (p_site_id is null or site_id = p_site_id);

  get diagnostics v_recuperes = row_count;
  return v_recuperes;
end;
$$;

comment on function public.recuperer_jobs_bloques(integer, uuid)
  is 'Remet en file ou en echec les jobs en_cours dont le bail a expire, pour un site ou toute la plateforme.';

revoke all on function public.recuperer_jobs_bloques(integer, uuid) from public, anon, authenticated;
grant execute on function public.recuperer_jobs_bloques(integer, uuid) to service_role;
