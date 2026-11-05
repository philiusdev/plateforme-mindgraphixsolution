-- Suppression atomique d'un site archive; les dependances suivent leurs FK.
create or replace function public.supprimer_site_archive_definitivement(
  p_site_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;

  if p_site_id is null then
    raise exception 'Identifiant de site invalide' using errcode = '22023';
  end if;

  delete from public.sites
  where id = p_site_id
    and archived_at is not null;

  if not found then
    raise exception 'Site introuvable ou non archive' using errcode = '55000';
  end if;
end;
$$;

revoke all on function public.supprimer_site_archive_definitivement(uuid)
  from public, anon, authenticated;
grant execute on function public.supprimer_site_archive_definitivement(uuid)
  to service_role;
