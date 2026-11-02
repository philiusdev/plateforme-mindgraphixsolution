-- Le code choisi par le propriétaire fondateur peut confirmer les actions
-- sensibles de tout administrateur; les tentatives restent limitées par compte.

create table if not exists public.admin_security_attempts (
  admin_email text primary key references public.platform_admins(email) on delete cascade,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  failure_window_started_at timestamptz,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.admin_security_attempts enable row level security;
revoke all on public.admin_security_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.admin_security_attempts to service_role;

create or replace function public.noter_echec_code_securite_admin(p_email text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_echecs integer;
  v_debut timestamptz;
  v_verrou timestamptz;
  v_maintenant timestamptz := now();
  v_email text := lower(trim(p_email));
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;

  insert into public.admin_security_attempts (admin_email)
  values (v_email)
  on conflict (admin_email) do nothing;

  select failed_attempts, failure_window_started_at, locked_until
    into v_echecs, v_debut, v_verrou
    from public.admin_security_attempts
   where admin_email = v_email
   for update;

  if v_verrou is not null and v_verrou > v_maintenant then
    return v_verrou;
  end if;

  if v_debut is null or v_debut < v_maintenant - interval '15 minutes' then
    v_echecs := 1;
    v_debut := v_maintenant;
  else
    v_echecs := v_echecs + 1;
  end if;

  v_verrou := case when v_echecs >= 5 then v_maintenant + interval '15 minutes' else null end;
  update public.admin_security_attempts
     set failed_attempts = v_echecs,
         failure_window_started_at = v_debut,
         locked_until = v_verrou,
         updated_at = v_maintenant
   where admin_email = v_email;

  return v_verrou;
end;
$$;

create or replace function public.reinitialiser_echecs_code_securite_admin(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;

  insert into public.admin_security_attempts (
    admin_email, failed_attempts, failure_window_started_at, locked_until, updated_at
  )
  values (lower(trim(p_email)), 0, null, null, now())
  on conflict (admin_email) do update
    set failed_attempts = 0,
        failure_window_started_at = null,
        locked_until = null,
        updated_at = now();
end;
$$;

revoke all on function public.noter_echec_code_securite_admin(text) from public, anon, authenticated;
revoke all on function public.reinitialiser_echecs_code_securite_admin(text) from public, anon, authenticated;
grant execute on function public.noter_echec_code_securite_admin(text) to service_role;
grant execute on function public.reinitialiser_echecs_code_securite_admin(text) to service_role;

-- La ligne de Philippe est le compte propriétaire fondateur, pas seulement le
-- dernier owner amovible. La réparation initiale précède la protection trigger.
insert into public.platform_admins (email, role)
values ('philippefaizsanon@gmail.com', 'owner')
on conflict (email) do update set role = 'owner';

create or replace function public.proteger_proprietaire_fondateur_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     and lower(trim(old.email)) = 'philippefaizsanon@gmail.com' then
    raise exception 'Le propriétaire fondateur ne peut pas être retiré.'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE'
     and lower(trim(old.email)) = 'philippefaizsanon@gmail.com'
     and (
       lower(trim(new.email)) is distinct from 'philippefaizsanon@gmail.com'
       or new.role is distinct from 'owner'
     ) then
    raise exception 'Le propriétaire fondateur ne peut pas être modifié.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists platform_admins_proteger_proprietaire_fondateur
  on public.platform_admins;
create trigger platform_admins_proteger_proprietaire_fondateur
before update or delete on public.platform_admins
for each row execute function public.proteger_proprietaire_fondateur_admin();

revoke all on function public.proteger_proprietaire_fondateur_admin()
  from public, anon, authenticated;

comment on table public.admin_security_attempts is
  'Compteur de verrouillage indépendant par administrateur pour la vérification des codes personnels ou du code maître.';
