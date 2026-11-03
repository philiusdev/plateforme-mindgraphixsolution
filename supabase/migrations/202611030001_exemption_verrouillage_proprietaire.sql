begin;

update public.admin_security_attempts
   set failed_attempts = 0,
       failure_window_started_at = null,
       locked_until = null,
       locked_at = null,
       updated_at = now()
 where lower(trim(admin_email)) = 'philippefaizsanon@gmail.com';

create or replace function public.noter_echec_code_securite_admin(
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

  if v_echecs >= 3 and v_email <> 'philippefaizsanon@gmail.com' then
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

revoke all on function public.noter_echec_code_securite_admin(text, text, text)
  from public, anon, authenticated;
grant execute on function public.noter_echec_code_securite_admin(text, text, text)
  to service_role;

comment on function public.noter_echec_code_securite_admin(text, text, text) is
  'Compte un échec de code administrateur. Le propriétaire fondateur est exempté du verrouillage permanent et reste protégé par la limitation temporaire des tentatives.';

commit;
