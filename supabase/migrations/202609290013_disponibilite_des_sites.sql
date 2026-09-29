-- 202609290013_disponibilite_des_sites.sql
--
-- La colonne `last_seen_at` ne disait pas si une boutique etait joignable, mais
-- si elle avait appele l'API recemment. Deux consequences :
--
--   * une boutique parfaitement fonctionnelle, sans visite depuis deux heures,
--     etait annoncee « hors ligne » ;
--   * a l'inverse, une boutique dont le site public est tombe ne le serait pas
--     detectee tant qu'un autre service l'interroge.
--
-- La mesure etait inversee par rapport a ce que son nom annoncait. On ne peut
-- pas corriger cela tant que la console ignore l'adresse des boutiques : aucune
-- colonne d'URL n'existait. C'est ce que cette migration ajoute.
--
-- `last_seen_at` est conservee telle quelle. Elle reste utile : elle distingue
-- « joignable » de « actif », deux etats qu'on confondait en un seul.

alter table public.sites
  add column if not exists url text,
  add column if not exists probed_at timestamptz,
  add column if not exists reachable boolean;

comment on column public.sites.url is
  'Adresse publique de la boutique. C''est elle que la console teste pour savoir '
  'si la boutique repond, et non si elle nous a appele recemment.';

comment on column public.sites.probed_at is
  'Dernier test de joignabilite effectue sur `url`.';

comment on column public.sites.reachable is
  'Resultat du dernier test : la boutique a repondu, ou pas. NULL = jamais testee.';

-- Une adresse publique est une URL http(s). La contrainte bloque les saisies
-- qui ne peuvent pas servir a un test de joignabilite (et limite le risque si
-- une URL interne finit par etre enregistree par erreur).
alter table public.sites
  add constraint sites_url_http check (
    url is null or url ~ '^https?://[^/[:space:]]+'
  );

-- Les deux boutiques existantes sont renseignees a partir des domaines reels
-- deployes, pour que la console soit immediately exploitable. Le reste de la
-- colonne reste vide : une valeur inventee serait pire qu'une absence : elle
-- ferait annoncer « joignable » un site qui n'existe pas.
update public.sites set url = 'https://friperie-app.vercel.app' where name = 'Royal Shop';
update public.sites set url = 'https://fasomodeofficielle.vercel.app' where name = 'Faso Mode';

-- Index cible par le test de disponibilite, qui parcourt les sites ayant une
-- adresse. Sans URL, le test n'a rien a faire.
create index if not exists sites_url_probe_idx
  on public.sites (probed_at)
  where url is not null;

-- Les privileges `public` ont ete revoques en 202609290010 : on les re-pose
-- explicitement plutot que de compter sur un defaut herite.
grant select, update (url, probed_at, reachable) on public.sites to service_role;
