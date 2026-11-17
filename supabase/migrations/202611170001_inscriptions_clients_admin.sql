-- Nouveaux clients inscrits sur les espaces commerciaux (Faso Mode et
-- Royal Shop). La console ne les listait pas jusqu'a aujourd'hui.
--
-- Lecture fondue des deux schemas "magasin" (faso_mode et royal_shop),
-- bornes par espace (tenant_id associe au slug). Aucune donnee sensible :
-- nom indique, email, date d'inscription. Chaque boutique porte son espace
-- via le join sur public.tenants (slug -> id).
--
-- Idempotente : create-or-replace partout. Revocation/grant dediee a la
-- cle service (l'application n'expose jamais l'email au navigateur
-- autrement que dans la reponse JSON no-store de la route admin).
--
-- RETOUR ARRIERE (a jouer manuellement si necessaire, jamais
-- automatiquement) :
--   drop function if exists public.inscriptions_clients_admin(uuid, integer, integer, text, timestamptz);

begin;
set local search_path = public, extensions;

create or replace function public.inscriptions_clients_admin(
  p_tenant_id uuid default null,
  p_page integer default 1,
  p_taille integer default 20,
  p_recherche text default '',
  p_depuis timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
  v_recherche text := nullif(lower(btrim(coalesce(p_recherche, ''))), '');
  v_depuis timestamptz := coalesce(p_depuis, now() - interval '90 days');
begin
  if p_page is null or p_page < 1 or p_page > 1000 then
    raise exception 'Pagination invalide';
  end if;
  if p_taille is null or p_taille < 1 or p_taille > 100 then
    raise exception 'Taille de page invalide';
  end if;
  if v_depuis > now() then
    raise exception 'La date de debut ne peut pas etre dans le futur';
  end if;
  if p_tenant_id is not null and not exists (
    select 1 from public.tenants espace where espace.id = p_tenant_id
  ) then
    raise exception 'Boutique inconnue';
  end if;

  with union_inscriptions as (
    select
      p.id::text as profil_id,
      lower(btrim(coalesce(p.email, ''))) as email,
      coalesce(nullif(btrim(coalesce(p.name, '')), ''), 'Client') as nom,
      p.created_at,
      espace.id as tenant_id,
      espace.slug as boutique_slug,
      espace.name as boutique_name
    from faso_mode.profiles p
    cross join lateral (
      select espace.id, espace.slug, espace.name
      from public.tenants espace
      where espace.slug = 'faso-mode'
    ) as espace
    where p.email is not null
    union all
    select
      p.id::text,
      lower(btrim(coalesce(p.email, ''))) as email,
      coalesce(nullif(btrim(coalesce(p.name, '')), ''), 'Client') as nom,
      p.created_at,
      espace.id as tenant_id,
      espace.slug as boutique_slug,
      espace.name as boutique_name
    from royal_shop.profiles p
    cross join lateral (
      select espace.id, espace.slug, espace.name
      from public.tenants espace
      where espace.slug = 'royal-shop'
    ) as espace
    where p.email is not null
  ),
  filtrees as (
    select * from union_inscriptions
    where created_at >= v_depuis
      and (p_tenant_id is null or tenant_id = p_tenant_id)
      and (
        v_recherche is null
        or position(v_recherche in lower(coalesce(email, ''))) > 0
        or position(v_recherche in lower(coalesce(nom, ''))) > 0
      )
  )
  select jsonb_build_object(
    'depuis', v_depuis,
    'tenant_id', p_tenant_id,
    'page', p_page,
    'taille', p_taille,
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(ligne) order by ligne.created_at desc, ligne.profil_id)
      from (
        select profil_id, email, nom, created_at, tenant_id, boutique_slug, boutique_name
        from filtrees
        order by created_at desc, profil_id
        limit p_taille
        offset (p_page - 1) * p_taille
      ) ligne
    ), '[]'::jsonb),
    'total', (select count(*)::integer from filtrees)
  ) into v_resultat;

  return v_resultat;
end;
$$;

revoke all on function public.inscriptions_clients_admin(uuid, integer, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.inscriptions_clients_admin(uuid, integer, integer, text, timestamptz) to service_role;

comment on function public.inscriptions_clients_admin(uuid, integer, integer, text, timestamptz) is
  'Liste paginee des nouveaux clients inscrits sur les espaces commerciaux (faso-mode, royal-shop), bornes par tenant_id, fenetre par p_depuis. Ανακτα exclusivement par service_role via la route admin activite-clients.';

commit;
