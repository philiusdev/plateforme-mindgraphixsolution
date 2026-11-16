-- Cles API des sites : grace courte apres rotation.
--
-- 202611160007_api_keys_rotation_grace.sql
--
-- Additif et idempotent. Rien n'est supprime, rien n'est renomme ; seule la
-- fonction `rotater_cle_api_site` change de contrat (son ancienne signature a
-- cinq parametres est retiree au profit de la nouvelle, dont le sixieme
-- parametre `p_grace` porte une valeur par defaut de 24 heures : un appel a
-- cinq arguments reste valide et obtient la grace implicite).
--
-- Ce que la migration change
-- ---------------------------
-- Jusqu'ici, tourner la cle d'un site revoquait l'ancienne immediatement dans
-- la meme transaction que l'insertion de la nouvelle (migration 202611160003).
-- C'est brutal pour les integrations qui tournent leur cle : un site qui
-- bascule d'une cle a l'autre entre deux appels se prend un 401 au hasard, et
-- l'operateur n'a aucun moyen de donner un sursis.
--
-- Desormais, l'ancienne cle active est marquee REMPLACEE (`replaced_at`), et
-- reste utilisable jusqu'a `grace_until` — une grace courte, configurable a
-- l'appel (`p_grace`, borne a 30 jours) et pilotee cote serveur par la
-- variable MGS_API_KEY_ROTATION_GRACE_HEURES (24 heures par defaut). Au-dela,
-- elle est refusee exactement comme une cle revoquee. La nouvelle cle, elle,
-- est la seule `active` : l'index unique partiel `api_keys_une_active_par_site`
-- est preserve.
--
-- Etats d'une ligne, desormais lisibles sans ambiguite :
--   - active      : active = true, revoked_at nul, replaced_at nul ;
--   - remplacee   : active = false, replaced_at renseigne (grace en cours ou
--                   ecoulee selon grace_until), revoked_at nul ou non ;
--   - revoquee    : revoked_at renseigne (revocation manuelle, prioritaire
--                   sur la grace : une cle revoquee ne sert jamais, meme en
--                   cours de grace).
--
-- Invariants tenus ici, pas par l'application :
--   - `grace_until` est toujours posterieur ou egal a `replaced_at` quand les
--     deux sont poses (now() + p_grace, p_grace >= 0) ;
--   - `p_grace` hors [0, 30 jours] est refuse : une grace negative ou infinie
--     est une erreur de configuration, pas un etat a persister ;
--   - `noter_usage_cle_api` et `incrementer_compteur_cle_api` ne comptabilisent
--     que les cles encore utilisables (actives, ou remplacees en grace, jamais
--     revoquees) : un appel qui s'est authentifie doit se compter, un appel
--     refuse ne compte pas.
--
-- Idempotente : `add column if not exists`, `drop function if exists` puis
-- `create or replace function`, `create or replace function` pour le compteur.

begin;

alter table public.api_keys
  add column if not exists replaced_at timestamptz,
  add column if not exists grace_until timestamptz;

comment on column public.api_keys.replaced_at is
  'Horodatage de la rotation qui a remplace cette cle (rotater_cle_api_site). NULL tant que la cle n''a jamais ete remplacee. Renseigne uniquement par la rotation ; la revocation manuelle passe par revoked_at.';
comment on column public.api_keys.grace_until is
  'Date limite de validite de l''ancienne cle apres rotation : elle est refusee apres cet instant meme si elle n''est pas revoquee. NULL tant que la cle n''a pas ete remplacee.';

-- Le compteur d'usage, en une seule instruction, pour les cles reellement
-- utilisables. La note d'usage (`last_used_at` + compteur) passe par cette
-- fonction depuis 202611160007 : une cle remplacee en grace est encore
-- utilisable, donc ses appels doivent se compter ; une cle revoquee ne compte
-- plus rien, meme pendant une grace residuelle.
create or replace function public.noter_usage_cle_api(
  p_key_id uuid
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.api_keys
     set last_used_at = now(),
         last_usage_request_count = last_usage_request_count + 1
   where id = p_key_id
     and revoked_at is null
     and (
       active
       or (replaced_at is not null
           and grace_until is not null
           and grace_until > now())
     );
$$;

revoke all on function public.noter_usage_cle_api(uuid)
  from public, anon, authenticated;
grant execute on function public.noter_usage_cle_api(uuid)
  to service_role;

-- Meme predicat que noter_usage_cle_api : les deux fonctions ne doivent pas
-- pouvoir se contredire sur ce qui « compte ».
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
     and revoked_at is null
     and (
       active
       or (replaced_at is not null
           and grace_until is not null
           and grace_until > now())
     );
$$;

-- Rotation atomique avec grace. L'ancienne signature a cinq parametres est
-- retiree : son remplacement (six parametres, p_grace borne et par defaut a
-- 24 heures) accepte toujours les appels a cinq arguments.
drop function if exists public.rotater_cle_api_site(uuid, uuid, text, text, text);

create or replace function public.rotater_cle_api_site(
  p_site_id uuid,
  p_tenant_id uuid,
  p_label text,
  p_key_id_encrypted text,
  p_key_hash text,
  p_grace interval default interval '24 hours'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cree_id uuid;
  v_cree_at timestamptz;
  v_grace_fin timestamptz;
begin
  if p_site_id is null
     or p_tenant_id is null
     or (p_label is not null and char_length(p_label) > 120)
     or p_key_id_encrypted is null
     or char_length(p_key_id_encrypted) > 64
     or p_key_hash !~ '^[a-f0-9]{64}$'
     or p_grace is null
     or p_grace < interval '0 seconds'
     or p_grace > interval '30 days' then
    raise exception 'Parametres de rotation invalides.' using errcode = '22023';
  end if;

  -- Le site doit exister et appartenir au tenant annonce : empeche
  -- d'inscrire une cle sous un tenant arbitraire.
  perform 1
    from public.sites
   where id = p_site_id
     and tenant_id = p_tenant_id
     for update;
  if not found then
    return jsonb_build_object('resultat', 'site_introuvable');
  end if;

  v_grace_fin := now() + p_grace;

  -- L'ancienne cle active est marquee remplacee, pas revoquee : elle reste
  -- acceptee jusqu'a v_grace_fin, puis l'authentification la refuse.
  update public.api_keys
     set active = false,
         replaced_at = now(),
         grace_until = v_grace_fin
   where site_id = p_site_id
     and active;

  insert into public.api_keys (site_id, tenant_id, label, key_id_encrypted, key_hash)
  values (p_site_id, p_tenant_id, nullif(btrim(p_label), ''), p_key_id_encrypted, p_key_hash)
  returning id, created_at into v_cree_id, v_cree_at;

  return jsonb_build_object(
    'resultat', 'cle_api_rotationnee',
    'id', v_cree_id,
    'created_at', v_cree_at,
    'grace_until', v_grace_fin
  );
end;
$$;

revoke all on function public.rotater_cle_api_site(uuid, uuid, text, text, text, interval)
  from public, anon, authenticated;
grant execute on function public.rotater_cle_api_site(uuid, uuid, text, text, text, interval)
  to service_role;

commit;
