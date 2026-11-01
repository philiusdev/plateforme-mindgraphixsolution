-- Limitation de debit des connexions au centre de controle.
--
-- Pourquoi cette migration existe
-- -------------------------------
-- Le centre de controle accepte deux preuves d'identite : un lien magique et un
-- code a huit chiffres. Supabase Auth limite deja les envois et les verifications
-- a son niveau, mais cette limite est celle du prestataire : elle peut changer,
-- etre relevee pour un autre usage, ou ne pas couvrir un chemin d'appel ajoute
-- plus tard. Une fois le code saisi, la seule barriere restante etait le nombre
-- de combinaisons, pas le nombre d'essais.
--
-- Le compteur est volontairement cote base, et non en memoire : un deploiement
-- serverless demarre plusieurs instances, et un compteur par instance ne compte
-- que les essais qui ont eu la chance de tomber sur la meme. La fonction prend
-- un verrou consultatif pour que deux requetes simultanees ne lisent pas le meme
-- compte avant d'ecrire, exactement comme `public.consume_auth_rate_limit` de
-- Royal Shop.
--
-- Ce qui est stocke : uniquement des empreintes HMAC-SHA-256. L'adresse e-mail et
-- l'adresse IP ne sont jamais ecrites en clair, et la retention est d'un jour.
-- Les deux empreintes sont calculees cote application avec la cle de service
-- comme secret HMAC : une empreinte seule ne permet pas de retrouver l'adresse.
--
-- Politique appliquee (fenetre glissante de 15 minutes) :
--   - 5 essais par adresse e-mail et par action ;
--   - 20 essais par adresse IP et par action.
-- Un succes remet le compteur de l'adresse a zero : un administrateur qui se
-- connecte plusieurs fois dans la journee ne se verrouille pas lui-meme.

create table if not exists public.admin_auth_rate_limit_events (
  id bigint generated always as identity primary key,
  action text not null,
  email_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists admin_auth_rate_limit_email_idx
  on public.admin_auth_rate_limit_events (action, email_hash, created_at desc);

create index if not exists admin_auth_rate_limit_ip_idx
  on public.admin_auth_rate_limit_events (action, ip_hash, created_at desc);

create index if not exists admin_auth_rate_limit_purge_idx
  on public.admin_auth_rate_limit_events (created_at);

-- Aucune lecture directe : le compteur ne se consulte que par les fonctions
-- ci-dessous, en service_role. La RLS est activee sans politique, donc toute
-- lecture avec la cle anon ou authenticated est refusee par defaut.
alter table public.admin_auth_rate_limit_events enable row level security;

-- Refuse une tentative quand la fenetre est deja pleine, l'enregistre sinon.
--
-- Le verrou est pris sur les deux cles dans un ordre stable (la plus petite
-- d'abord) pour que deux requetes qui croisent e-mail et IP ne puissent pas se
-- bloquer mutuellement.
create or replace function public.consume_admin_auth_rate_limit(
  p_action text,
  p_email_hash text,
  p_ip_hash text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_attempts integer;
  v_ip_attempts integer;
  v_cle_email text;
  v_cle_ip text;
begin
  if p_action is null or p_action !~ '^[a-z_]{1,32}$' then
    raise exception using errcode = 'check_violation', message = 'Action de limitation invalide.';
  end if;
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'check_violation', message = 'Empreinte e-mail invalide.';
  end if;
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'check_violation', message = 'Empreinte IP invalide.';
  end if;

  v_cle_email := p_action || ':email:' || p_email_hash;
  v_cle_ip := p_action || ':ip:' || p_ip_hash;
  if v_cle_email < v_cle_ip then
    perform pg_advisory_xact_lock(hashtextextended(v_cle_email, 0));
    perform pg_advisory_xact_lock(hashtextextended(v_cle_ip, 0));
  else
    perform pg_advisory_xact_lock(hashtextextended(v_cle_ip, 0));
    perform pg_advisory_xact_lock(hashtextextended(v_cle_email, 0));
  end if;

  -- Purge opportuniste : la table ne grossit pas au-dela d'une journee, et la
  -- suppression profite de l'index sur created_at.
  delete from public.admin_auth_rate_limit_events
  where created_at < now() - interval '1 day';

  select count(*) into v_email_attempts
  from public.admin_auth_rate_limit_events
  where action = p_action
    and email_hash = p_email_hash
    and created_at > now() - interval '15 minutes';

  select count(*) into v_ip_attempts
  from public.admin_auth_rate_limit_events
  where action = p_action
    and ip_hash = p_ip_hash
    and created_at > now() - interval '15 minutes';

  if v_email_attempts >= 5 or v_ip_attempts >= 20 then
    return false;
  end if;

  insert into public.admin_auth_rate_limit_events (action, email_hash, ip_hash)
  values (p_action, p_email_hash, p_ip_hash);
  return true;
end;
$$;

-- Un succes efface les essais de cette adresse pour cette action.
--
-- L'IP n'est volontairement pas remise a zero : elle est partagee par plusieurs
-- personnes derriere un meme reseau, et un succes ne prouve pas que les autres
-- essais venaient de la meme personne.
create or replace function public.reset_admin_auth_rate_limit(
  p_action text,
  p_email_hash text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action is null or p_action !~ '^[a-z_]{1,32}$' then
    raise exception using errcode = 'check_violation', message = 'Action de limitation invalide.';
  end if;
  if p_email_hash is null or p_email_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'check_violation', message = 'Empreinte e-mail invalide.';
  end if;

  delete from public.admin_auth_rate_limit_events
  where action = p_action
    and email_hash = p_email_hash;
end;
$$;

revoke all on table public.admin_auth_rate_limit_events from public, anon, authenticated;
revoke all on function public.consume_admin_auth_rate_limit(text, text, text) from public, anon, authenticated;
revoke all on function public.reset_admin_auth_rate_limit(text, text) from public, anon, authenticated;
grant execute on function public.consume_admin_auth_rate_limit(text, text, text) to service_role;
grant execute on function public.reset_admin_auth_rate_limit(text, text) to service_role;

comment on table public.admin_auth_rate_limit_events is
  'Compteur d''essais de connexion au centre de controle. Empreintes HMAC seulement, retention 24 h, acces service_role.';
comment on function public.consume_admin_auth_rate_limit(text, text, text) is
  'Refuse une tentative apres 5 essais par e-mail ou 20 par IP sur 15 minutes, puis enregistre l''essai. Appelee en service_role par les routes de connexion.';
comment on function public.reset_admin_auth_rate_limit(text, text) is
  'Efface les essais d''une adresse apres une connexion reussie, pour qu''un administrateur legitime ne se verrouille pas.';
