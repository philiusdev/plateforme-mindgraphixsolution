create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  status text not null default 'active'
    check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.tenant_memberships (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'customer')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create index if not exists tenant_memberships_user_idx
  on public.tenant_memberships (user_id, tenant_id);

alter table public.tenants enable row level security;
alter table public.tenant_memberships enable row level security;

revoke all on public.tenants, public.tenant_memberships from anon, authenticated;
grant select on public.tenants to anon, authenticated;
grant select on public.tenant_memberships to authenticated;

create policy "public reads active tenants"
  on public.tenants for select to anon, authenticated
  using (status = 'active');

create policy "members read their tenant memberships"
  on public.tenant_memberships for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.has_tenant_role(
  p_tenant_id uuid,
  p_allowed_roles text[] default null
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenant_memberships membership
    where membership.tenant_id = p_tenant_id
      and membership.user_id = (select auth.uid())
      and (
        p_allowed_roles is null
        or membership.role = any (p_allowed_roles)
      )
  );
$$;

revoke all on function public.has_tenant_role(uuid, text[]) from public, anon;
grant execute on function public.has_tenant_role(uuid, text[]) to authenticated;

alter table public.sites
  add column if not exists tenant_id uuid references public.tenants(id);

insert into public.tenants (slug, name)
values
  ('faso-mode', 'Faso Mode'),
  ('royal-shop', 'Royal Shop')
on conflict (slug) do nothing;

insert into public.sites (name, tenant_id)
select tenant.name, tenant.id
from public.tenants tenant
where tenant.slug in ('faso-mode', 'royal-shop')
  and not exists (
    select 1
    from public.sites site
    where site.tenant_id = tenant.id
  );
