-- Presence client en temps reel (derniere lecture agregante de customer_activity).
--
-- Ce n'est pas une table temps reel (Realtime, presence channel) — c'est une
-- lecture agregante sur customer_activity, fenetre 30 jours. La "presence"
-- renvoie donc la trace de connexions, pas une session officielle.

begin;
set local search_path = public, extensions;

create or replace function public.presence_plateforme()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'actifs_5min',
      (select count(distinct actor_id) from public.customer_activity
       where actor_kind = 'client'
         and action = 'connexion'
         and created_at > now() - interval '5 minutes'),
    'actifs_60min',
      (select count(distinct actor_id) from public.customer_activity
       where actor_kind = 'client'
         and action = 'connexion'
         and created_at > now() - interval '60 minutes'),
    'uniques_30j',
      (select count(distinct actor_id) from public.customer_activity
       where actor_kind = 'client'
         and created_at > now() - interval '30 days'),
    'connexions_30j',
      (select count(*)::integer from public.customer_activity
       where actor_kind = 'client'
         and action = 'connexion'
         and created_at > now() - interval '30 days'),
    'sites_joignables',
      (select count(*) from public.sites where reachable is true),
    'sites_total',
      (select count(*) from public.sites)
  );
$$;

comment on function public.presence_plateforme() is
  'Presence client agregante (customer_activity) : nombre de clients vus dans la fenetre, connexions enregistres. Lecture seule, sans donnee nominale.';

revoke all on function public.presence_plateforme() from public, anon, authenticated;
grant execute on function public.presence_plateforme() to service_role;

commit;
