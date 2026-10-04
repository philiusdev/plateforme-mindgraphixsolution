create or replace function public.auth_user_exists_by_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users user_row
    where lower(trim(user_row.email)) = lower(trim(p_email))
  );
$$;

comment on function public.auth_user_exists_by_email(text) is
  'Server-only account existence check for email login delivery; never creates an Auth user.';

revoke all on function public.auth_user_exists_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_exists_by_email(text) to service_role;
