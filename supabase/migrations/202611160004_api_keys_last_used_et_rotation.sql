-- Suivi d'usage et rotation des cles API des sites.
--
-- 202611160004_api_keys_last_used_et_rotation.sql
--
-- No schema breaking / all additive : rien n'est modifie, rien n'est retire.
-- La migration ajoute un compteur d'appels a `public.api_keys` et une fonction
-- `incrementer_compteur_cle_api` qui l'incremente de facon atomique, pour que
-- la console puisse montrer le volume d'usage d'une cle sans verrouiller la
-- ligne cote application (un `update col = col + 1` n'existe pas cote
-- PostgREST).
--
-- Invariants tenus ici :
--   - `last_usage_request_count` est `not null default 0` : les lignes deja
--     en base recoivent 0 a l'application de la migration, aucune ecriture
--     applicative n'est necessaire pour les remettre en etat ;
--   - `incrementer_compteur_cle_api` ne touche que les cles actives, comme la
--     note d'usage (`last_used_at`) : une cle revoquee n'absorbe plus de
--     compteur ;
--   - la fonction est `security definer` et n'est grantable qu'a
--     `service_role`, comme le reste de la table. Aucune politique RLS n'est
--     ajoutee : personne d'autre que la cle de service ne voit les lignes.
--
-- Idempotente : `add column if not exists`, `create or replace function`.

begin;

alter table public.api_keys
  add column if not exists last_usage_request_count integer not null default 0;

comment on column public.api_keys.last_usage_request_count is
  'Nombre d''appels authentifies enregistres pour cette cle. Incremente par incrementer_compteur_cle_api (lib/api-keys.ts) ; 0 pour les cles creees avant 202611160004.';

-- Incremente le compteur d'usage d'une cle active, atomiquement. L'appel part
-- en arriere-plan depuis le serveur ; un echec n'annule jamais l'appel
-- metier, il est seulement consigne au journal serveur.
create or replace function public.incrementer_compteur_cle_api(
  p_key_id uuid
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.api_keys
     set last_usage_request_count = last_usage_request_count + 1
   where id = p_key_id
     and active;
$$;

revoke all on function public.incrementer_compteur_cle_api(uuid)
  from public, anon, authenticated;
grant execute on function public.incrementer_compteur_cle_api(uuid)
  to service_role;

commit;
