-- Les roles specialises MGS ne doivent pas administrer les boutiques clientes.
--
-- Le registre partage etait consulte par `public.is_platform_admin()` sans
-- distinguer le role. Un support, developpeur, comptable ou lecteur inscrit
-- recevait donc aussi les droits RLS globaux de Faso Mode et Royal Shop.
-- Les roles locaux aux boutiques et les appartenances `tenant_memberships`
-- restent inchanges : seuls les roles majeurs du registre gardent l'acces
-- transversal.
begin;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.platform_admins a
    where a.email = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
      and a.role in ('owner', 'administrator')
  );
$$;

comment on function public.is_platform_admin() is
  'Vrai uniquement pour les roles owner et administrator du registre MGS. Les roles specialises conservent leurs droits dans la console, sans acces RLS global aux boutiques.';

commit;
