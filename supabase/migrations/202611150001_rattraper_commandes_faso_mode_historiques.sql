-- Rattraper les commandes faso_mode historiques qui ne sont pas liees a un compte.
--
-- Pourquoi : la plupart des commandes Faso Mode ont ete creees par telephone,
-- sans compte (mgs_account_id = null). Le filtre de my_mgs_orders_page ne
-- montre au client que ses commandes authentifiees : ces commandes restent donc
-- invisibles pour lui sur l'espace client, meme s'il s'agit bien des siennes.
--
-- Cette migration fait le meme rattrapage que mgs_profile_for_phone, mais en
-- batch et sans erreur si aucune ligne ne correspond : elle est idempotente.
-- Les commandes sans profil correspondant restent en `legacy_phone` et ne
-- seront pas liees automatiquement — c'est voulu, car un numero sous qui
-- personne ne prouve un compte ne peut pas remplacer la session.

begin;

set local search_path = public, extensions;

-- Comptabilite avant / apres.
do $$
declare
  v_legacy_avant integer;
  v_lies_apres integer;
begin
  select count(*) into v_legacy_avant
  from faso_mode.orders
  where mgs_account_id is null and mgs_account_link_source = 'legacy_phone';
  raise notice 'avant : % commandes en legacy_phone', v_legacy_avant;
end $$;

-- 1) Creer les profils MGS manquants pour les profils faso_mode qui ont deja
--    un compte Auth correspondant (c'est-a-dire tous les profils faso_mode dont
--    l'id existe aussi dans auth.users).
with profils as (
  select p.id as profile_id
  from faso_mode.profiles p
  where exists (select 1 from auth.users u where u.id = p.id)
    and not exists (select 1 from public.mgs_profiles mp where mp.id = p.id)
)
insert into public.mgs_profiles (id)
select profile_id
from profils
on conflict (id) do nothing;

-- 2) Attacher les commandes historiques faso_mode par correspondance de
--    numero (normalize) aux profils faso_mode.
update faso_mode.orders o
set mgs_account_id = matched.profile_id,
    mgs_account_link_source = 'authenticated_session'
from (
  select o.id as order_id,
         profile.id as profile_id
  from faso_mode.orders o
  join faso_mode.profiles profile
    on regexp_replace(coalesce(profile.phone, ''), '[^0-9]', '', 'g')
     = regexp_replace(coalesce(o.user_phone, ''), '[^0-9]', '', 'g')
  where o.mgs_account_id is null
    and o.mgs_account_link_source = 'legacy_phone'
    and profile.phone is not null
) matched
where o.id = matched.order_id;

do $$
declare
  v_legacy_apres integer;
begin
  select count(*) into v_legacy_apres
  from faso_mode.orders
  where mgs_account_id is null and mgs_account_link_source = 'legacy_phone';
  raise notice 'apres : % commandes en legacy_phone', v_legacy_apres;
end $$;

comment on column faso_mode.orders.mgs_account_link_source is
  'Provenance du rattachement au compte MGS. authenticated_session : li via
   session (email/password ou Magic Link). legacy_phone : telephone seul, non
   rattachable a un compte.';

commit;
