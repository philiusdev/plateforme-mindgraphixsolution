begin;

alter table public.admin_security_attempts
  add column if not exists locked_at timestamptz;

update public.admin_security_attempts
   set failed_attempts = 0,
       failure_window_started_at = null,
       locked_until = null,
       locked_at = null,
       updated_at = now();

create table if not exists public.admin_security_events (
  id uuid primary key default gen_random_uuid(),
  admin_email text not null,
  event_type text not null check (event_type in ('account_locked', 'account_unlocked')),
  occurred_at timestamptz not null default now(),
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  user_agent text check (user_agent is null or length(user_agent) <= 512),
  actor_email text
);

create index if not exists admin_security_events_recent_idx
  on public.admin_security_events (event_type, occurred_at desc);

alter table public.admin_security_events enable row level security;
revoke all on public.admin_security_events from public, anon, authenticated;
grant select, insert, update, delete on public.admin_security_events to service_role;

drop function if exists public.noter_echec_code_securite_admin(text);

create function public.noter_echec_code_securite_admin(
  p_email text,
  p_ip_hash text default null,
  p_user_agent text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_echecs integer;
  v_debut timestamptz;
  v_verrou_jusqua timestamptz;
  v_verrouille_le timestamptz;
  v_maintenant timestamptz := now();
  v_email text := lower(trim(p_email));
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;
  if v_email is null or v_email = '' then
    raise exception 'Adresse administrateur invalide' using errcode = '22023';
  end if;
  if p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Empreinte IP invalide' using errcode = '22023';
  end if;

  insert into public.admin_security_attempts (admin_email)
  values (v_email)
  on conflict (admin_email) do nothing;

  select failed_attempts, failure_window_started_at, locked_until, locked_at
    into v_echecs, v_debut, v_verrou_jusqua, v_verrouille_le
    from public.admin_security_attempts
   where admin_email = v_email
   for update;

  if v_verrouille_le is not null then
    return v_verrouille_le;
  end if;
  if v_verrou_jusqua is not null and v_verrou_jusqua > v_maintenant then
    return v_verrou_jusqua;
  end if;

  if v_debut is null then
    v_echecs := 1;
    v_debut := v_maintenant;
  else
    v_echecs := v_echecs + 1;
  end if;

  if v_echecs >= 3 then
    v_verrouille_le := v_maintenant;
    insert into public.admin_security_events (
      admin_email, event_type, occurred_at, ip_hash, user_agent
    )
    values (
      v_email,
      'account_locked',
      v_maintenant,
      p_ip_hash,
      left(regexp_replace(coalesce(p_user_agent, ''), '[[:cntrl:]]', '', 'g'), 512)
    );
  end if;

  update public.admin_security_attempts
     set failed_attempts = v_echecs,
         failure_window_started_at = v_debut,
         locked_until = null,
         locked_at = v_verrouille_le,
         updated_at = v_maintenant
   where admin_email = v_email;

  return v_verrouille_le;
end;
$$;

drop function if exists public.reinitialiser_echecs_code_securite_admin(text);

create function public.reinitialiser_echecs_code_securite_admin(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reinitialise boolean := false;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;

  insert into public.admin_security_attempts (
    admin_email, failed_attempts, failure_window_started_at, locked_until, locked_at, updated_at
  )
  values (lower(trim(p_email)), 0, null, null, null, now())
  on conflict (admin_email) do update
    set failed_attempts = 0,
        failure_window_started_at = null,
        locked_until = null,
        updated_at = now()
    where public.admin_security_attempts.locked_at is null
  returning true into v_reinitialise;

  return coalesce(v_reinitialise, false);
end;
$$;

create or replace function public.deverrouiller_compte_admin(
  p_email text,
  p_acteur_email text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_acteur text := lower(trim(p_acteur_email));
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;
  if v_email is null or v_acteur is null or v_email = v_acteur then
    raise exception 'Un autre administrateur doit effectuer le déblocage.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.platform_admins where lower(trim(email)) = v_acteur) then
    raise exception 'Administrateur acteur introuvable.' using errcode = '42501';
  end if;

  update public.admin_security_attempts
     set failed_attempts = 0,
         failure_window_started_at = null,
         locked_until = null,
         locked_at = null,
         updated_at = now()
   where admin_email = v_email
     and (locked_at is not null or locked_until > now());

  if not found then return false; end if;

  insert into public.admin_security_events (
    admin_email, event_type, occurred_at, actor_email
  )
  values (v_email, 'account_unlocked', now(), v_acteur);

  return true;
end;
$$;

revoke all on function public.noter_echec_code_securite_admin(text, text, text)
  from public, anon, authenticated;
revoke all on function public.reinitialiser_echecs_code_securite_admin(text)
  from public, anon, authenticated;
revoke all on function public.deverrouiller_compte_admin(text, text)
  from public, anon, authenticated;
grant execute on function public.noter_echec_code_securite_admin(text, text, text)
  to service_role;
grant execute on function public.reinitialiser_echecs_code_securite_admin(text)
  to service_role;
grant execute on function public.deverrouiller_compte_admin(text, text)
  to service_role;

comment on table public.admin_security_events is
  'Historique prive des verrouillages et deblocages de comptes administrateurs ; aucune phrase de securite ni adresse IP en clair.';
comment on column public.admin_security_events.ip_hash is
  'Empreinte HMAC de l’adresse IP, sans adresse IP en clair.';

commit;
