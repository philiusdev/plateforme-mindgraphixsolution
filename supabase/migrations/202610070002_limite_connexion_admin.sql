-- Limitation des tentatives de connexion administrateur.
--
-- ---------------------------------------------------------------------------
-- POURQUOI UNE TABLE, ET NON UN COMPTEUR EN MEMOIRE
-- ---------------------------------------------------------------------------
-- Le repli par mot de passe n'a de valeur que s'il ne peut pas etre devine.
-- Une limite gardee en variable d'un process Node serait repartie a chaque
-- instance serverless : Vercel lance une instance par undeployment et par
-- region, donc dix tentatives depuis dix regions ne compteraient pas comme
-- dix. Une limite qui s'oublie d'elle-meme n'est pas une limite.
--
-- La table est donc la seule source, et elle est consultee par la meme cle
-- que celle qui compte.
--
-- ---------------------------------------------------------------------------
-- CE QUE LA TABLE NE DOIT PAS DEVENIR
-- ---------------------------------------------------------------------------
-- Elle ne doit jamais garder d'adresse en clair pour un tiers : la ligne porte
-- l'email, qui est une donnee personnelle. Elle n'est pas lisible par
-- `anon` ni par `authenticated` — uniquement par `service_role`, comme tout le
-- reste de l'administration. Elle n'est pas non plus un journal : elle compte,
-- elle expire, elle s'efface. Aucune adresse IP n'y est conservee : elle
-- serait personnelle et surtout inutile, la cle etant deja l'email.

create table if not exists public.admin_login_attempts (
  email text primary key
    check (email = lower(btrim(email))),
  tentatives integer not null default 0
    check (tentatives >= 0),
  premiere_tentative_at timestamptz,
  derniere_tentative_at timestamptz not null default now(),
  -- Volumineux, et volontaire : bloquer quelqu'un sur une erreur de frappe
  -- serait pire que de laisser passer quelques essais de plus.
  bloque_jusqua timestamptz
);

comment on table public.admin_login_attempts is
  'Compteur de tentatives de connexion administrateur par email. Sert uniquement au repli par mot de passe.';

-- L'ecran de connexion n'interroge que ses propres compteurs, pour le compte
-- en cours de saisie. Aucun acces public : la lecture se fait par `service_role`
-- depuis la route de connexion.
revoke all on table public.admin_login_attempts from anon, authenticated;
grant all on table public.admin_login_attempts to service_role;

-- ---------------------------------------------------------------------------
-- OUVRIR UNE FENETRE D'ESSAIS
-- ---------------------------------------------------------------------------
-- La fenetre compte a rebours et non le temps depuis la premiere tentative :
-- un attaquant peut seizing tentatives a la seconde pendant une heure, puis
-- attendre que la premiere soit tres vieille et recommencer. Ce qui compte est
-- le temps ecoule depuis la derniere.
create or replace function public.admin_tentatives_reinitialisees(p_email text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select p_email is not null
     and exists (
       select 1
         from public.admin_login_attempts
        where email = lower(btrim(p_email))
          and bloque_jusqua > now()
     );
$$;

comment on function public.admin_tentatives_reinitialisees(text) is
  'Vrai si cette adresse est encore bloquee ; un blocage expire est leve lors de la prochaine tentative.';

-- Incremente le compteur et renvoie le nombre de tentatives restantes avant
-- blocage. Une transaction par appel : deux requetes simultanees sur le meme
-- email ne doivent pas lire le meme compteur puis ecrire deux fois.
create or replace function public.admin_tentative_echouee(
  p_email text,
  p_max integer default 8,
  p_bloque_minutes integer default 15
)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.admin_login_attempts as t (
    email, tentatives, premiere_tentative_at, derniere_tentative_at
  )
  values (
    lower(btrim(p_email)), 1, now(), now()
  )
  on conflict (email) do update
    set tentatives = case
          when t.bloque_jusqua is not null and t.bloque_jusqua <= now() then 1
          else t.tentatives + 1
        end,
        premiere_tentative_at = case
          when t.bloque_jusqua is not null and t.bloque_jusqua <= now() then now()
          else coalesce(t.premiere_tentative_at, now())
        end,
        derniere_tentative_at = now(),
        bloque_jusqua = case
          when t.bloque_jusqua > now() then t.bloque_jusqua
          when (case
            when t.bloque_jusqua is not null and t.bloque_jusqua <= now() then 1
            else t.tentatives + 1
          end) >= p_max
            then now() + make_interval(mins => p_bloque_minutes)
          else null
        end
  returning greatest(p_max - tentatives, 0);
$$;

comment on function public.admin_tentative_echouee(text, integer, integer) is
  'Enregistre un echec et renvoie le nombre d essais restant avant blocage.';

-- Oubli d'une tentative reussie. Le compteur est remis a zero et la ligne
-- supprimee : un administrateur qui entre correctement ne doit pas laisser
-- derriere lui un historique qui retarderait sa prochaine erreur.
create or replace function public.admin_tentative_reussie(p_email text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.admin_login_attempts where email = lower(btrim(p_email));
$$;

-- Renvoie le nombre de tentatives restantes, sans les incrementer.
create or replace function public.admin_tentatives_restantes(p_email text, p_max integer default 8)
returns integer
language sql
security definer
set search_path = public
as $$
  select greatest(
    p_max - coalesce((select tentatives from public.admin_login_attempts where email = lower(btrim(p_email))), 0),
    0
  );
$$;

-- Pose un blocage manuel, pour une adresse compromise qu'il faut neutraliser
-- sans attendre le compteur.
create or replace function public.admin_bloquer_email(p_email text, p_minutes integer default 60)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.admin_login_attempts as t (email, tentatives, derniere_tentative_at, bloque_jusqua)
  values (lower(btrim(p_email)), 0, now(), now() + make_interval(mins => p_minutes))
  on conflict (email) do update set bloque_jusqua = now() + make_interval(mins => p_minutes);
$$;