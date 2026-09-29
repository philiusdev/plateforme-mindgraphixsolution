-- Fonctions de diagnostic, utilisees par la sonde /api/health.
--
-- Objectif : distinguer une panne reelle d'un deploiement incomplet. Une sonde
-- qui repond « ok » quand les tables manquent ne sert a rien, et c'est
-- precisement le cas quand une migration n'a pas ete appliquee.

-- Liste les tables attendues qui n'existent pas.
--
-- On passe la liste en texte plutot qu'en tableau : PostgREST gere plus
-- simplement un parametre texte, et la liste est connue et courte.
create or replace function public.table_manquante(p_tables text)
returns table (manquantes text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_to_string(manques, ', '), '')
  from (
    select array_agg(t.nom order by t.nom) as manques
    from unnest(string_to_array(p_tables, ',')) as t(nom)
    where to_regclass('public.' || t.nom) is null
  ) s;
$$;

revoke all on function public.table_manquante(text) from public, anon, authenticated;

-- Derniere migration appliquee. Vide si le suivi n'a jamais demarre, ce qui est
-- different d'une base a jour.
create or replace function public.derniere_migration()
returns table (version text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(max(version), '') from supabase_migrations.schema_migrations;
$$;

revoke all on function public.derniere_migration() from public, anon, authenticated;

-- Purge des journaux d'appels.
--
-- `api_request_log` reçoit une ligne par requete boutique, sans limite de
-- duree : la table grossit indefiniment. On borne la conservation.
--
-- Le seuil est en jours et le resultat est loggue par l'appelant. On ne
-- supprime que les journaux : aucune donnee metier n'est concernee.
create or replace function public.purger_journaux(p_jours integer default 30)
returns table (supprimees bigint)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_total bigint;
begin
  if p_jours < 1 then
    raise exception 'La duree de conservation doit etre d''au moins un jour.';
  end if;

  delete from public.api_request_log
  where created_at < now() - make_interval(days => p_jours);

  get diagnostics v_total = row_count;
  return query select v_total;
end;
$$;

revoke all on function public.purger_journaux(integer) from public, anon, authenticated;
