begin;

insert into public.tenant_memberships (tenant_id, user_id, role)
select tenant.id, profile.id, 'admin'
from public.tenants tenant
join royal_shop.profiles profile on profile.role = 'admin'
where tenant.slug = 'royal-shop'
on conflict (tenant_id, user_id) do update
  set role = 'admin'
  where public.tenant_memberships.role = 'customer';

insert into public.tenant_memberships (tenant_id, user_id, role)
select tenant.id, profile.id, 'admin'
from public.tenants tenant
join faso_mode.profiles profile on profile.role = 'FASOMODE'
where tenant.slug = 'faso-mode'
on conflict (tenant_id, user_id) do update
  set role = 'admin'
  where public.tenant_memberships.role = 'customer';

create or replace function royal_shop.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_platform_admin()
    or public.is_tenant_admin('royal-shop');
$$;

create or replace function faso_mode.is_fasomode()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_platform_admin()
    or public.is_tenant_admin('faso-mode');
$$;

comment on function royal_shop.is_admin() is
  'Acces admin Royal Shop via le registre plateforme ou l''appartenance centrale au tenant.';

comment on function faso_mode.is_fasomode() is
  'Acces admin Faso Mode via le registre plateforme ou l''appartenance centrale au tenant.';

commit;
