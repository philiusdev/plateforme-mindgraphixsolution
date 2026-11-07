-- Limitation des appels admin qui interrogent GitHub et Vercel.
--
-- Les lectures authentifiees peuvent declencher des appels fournisseur payants
-- ou consommer les quotas des comptes connectes. Les compteurs sont partages
-- entre les instances serverless et ne conservent que des empreintes HMAC.

create table if not exists public.admin_provider_rate_limit_events (
  id bigint generated always as identity primary key,
  action text not null,
  admin_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now(),
  constraint admin_provider_rate_limit_action_check
    check (action in (
      'provider_inventory',
      'provider_repository',
      'provider_repository_write',
      'provider_deployments',
      'provider_logs',
      'provider_account_mutation'
    )),
  constraint admin_provider_rate_limit_admin_hash_check
    check (admin_hash ~ '^[0-9a-f]{64}$'),
  constraint admin_provider_rate_limit_ip_hash_check
    check (ip_hash ~ '^[0-9a-f]{64}$')
);

create index if not exists admin_provider_rate_limit_admin_idx
  on public.admin_provider_rate_limit_events (action, admin_hash, created_at desc);

create index if not exists admin_provider_rate_limit_ip_idx
  on public.admin_provider_rate_limit_events (action, ip_hash, created_at desc);

create index if not exists admin_provider_rate_limit_purge_idx
  on public.admin_provider_rate_limit_events (created_at);

alter table public.admin_provider_rate_limit_events enable row level security;

create or replace function public.consume_admin_provider_rate_limit(
  p_action text,
  p_admin_hash text,
  p_ip_hash text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite_admin integer;
  v_limite_ip integer;
  v_tentatives_admin integer;
  v_tentatives_ip integer;
  v_cle_admin text;
  v_cle_ip text;
begin
  if p_action is null or p_action not in (
    'provider_inventory',
    'provider_repository',
    'provider_repository_write',
    'provider_deployments',
    'provider_logs',
    'provider_account_mutation'
  ) then
    raise exception using errcode = 'check_violation', message = 'Action de limitation invalide.';
  end if;
  if p_admin_hash is null or p_admin_hash !~ '^[0-9a-f]{64}$'
    or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = 'check_violation', message = 'Empreinte invalide.';
  end if;

  case p_action
    when 'provider_inventory' then
      v_limite_admin := 120;
      v_limite_ip := 600;
    when 'provider_deployments' then
      v_limite_admin := 120;
      v_limite_ip := 600;
    when 'provider_repository' then
      v_limite_admin := 60;
      v_limite_ip := 240;
    when 'provider_repository_write' then
      v_limite_admin := 30;
      v_limite_ip := 120;
    when 'provider_logs' then
      v_limite_admin := 60;
      v_limite_ip := 240;
    when 'provider_account_mutation' then
      v_limite_admin := 20;
      v_limite_ip := 100;
  end case;

  v_cle_admin := p_action || ':admin:' || p_admin_hash;
  v_cle_ip := p_action || ':ip:' || p_ip_hash;
  if v_cle_admin < v_cle_ip then
    perform pg_advisory_xact_lock(hashtextextended(v_cle_admin, 0));
    perform pg_advisory_xact_lock(hashtextextended(v_cle_ip, 0));
  else
    perform pg_advisory_xact_lock(hashtextextended(v_cle_ip, 0));
    perform pg_advisory_xact_lock(hashtextextended(v_cle_admin, 0));
  end if;

  delete from public.admin_provider_rate_limit_events
  where created_at < now() - interval '1 day';

  select count(*) into v_tentatives_admin
  from public.admin_provider_rate_limit_events
  where action = p_action
    and admin_hash = p_admin_hash
    and created_at > now() - interval '15 minutes';

  select count(*) into v_tentatives_ip
  from public.admin_provider_rate_limit_events
  where action = p_action
    and ip_hash = p_ip_hash
    and created_at > now() - interval '15 minutes';

  if v_tentatives_admin >= v_limite_admin or v_tentatives_ip >= v_limite_ip then
    return false;
  end if;

  insert into public.admin_provider_rate_limit_events (action, admin_hash, ip_hash)
  values (p_action, p_admin_hash, p_ip_hash);
  return true;
end;
$$;

revoke all on public.admin_provider_rate_limit_events from public, anon, authenticated;
revoke all on function public.consume_admin_provider_rate_limit(text, text, text)
  from public, anon, authenticated;
grant execute on function public.consume_admin_provider_rate_limit(text, text, text)
  to service_role;

comment on table public.admin_provider_rate_limit_events is
  'Compteur de requetes admin vers GitHub/Vercel. Empreintes HMAC uniquement, retention 24 h, acces service_role.';
