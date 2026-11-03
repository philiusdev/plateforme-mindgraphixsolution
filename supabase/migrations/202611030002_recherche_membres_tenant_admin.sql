begin;

create index if not exists tenant_memberships_tenant_role_created_user_idx
  on public.tenant_memberships (tenant_id, role, created_at, user_id);

create or replace function public.rechercher_membres_tenant_admin(
  p_tenant_id uuid,
  p_recherche text default '',
  p_page integer default 1,
  p_taille integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_recherche text := lower(trim(coalesce(p_recherche, '')));
  v_total bigint;
  v_pages integer;
  v_page integer;
  v_membres jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role requis' using errcode = '42501';
  end if;
  if p_tenant_id is null
    or p_recherche is null
    or length(p_recherche) > 128
    or p_page is null
    or p_page < 1
    or p_page > 1000000
    or p_taille is null
    or p_taille < 1
    or p_taille > 500
  then
    raise exception 'Filtres de membres invalides' using errcode = '22023';
  end if;

  select count(*)
    into v_total
    from public.tenant_memberships m
    left join auth.users u on u.id = m.user_id
   where m.tenant_id = p_tenant_id
     and (
       v_recherche = ''
       or strpos(
         lower(
           coalesce(u.email, '')
           || ' '
           || case m.role
             when 'owner' then 'Propriétaire de l’espace'
             when 'admin' then 'Administrateur de l’espace'
             when 'customer' then 'Client'
             else 'Droit non lu'
           end
           || ' '
           || case when u.email is null then 'Adresse inconnue' else '' end
         ),
         v_recherche
       ) > 0
     );

  v_pages := greatest(1, ceil(v_total::numeric / p_taille)::integer);
  v_page := least(p_page, v_pages);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'tenant_id', resultat.tenant_id,
        'user_id', resultat.user_id,
        'email', resultat.email,
        'role', resultat.role,
        'confirmed', resultat.confirmed,
        'joined_at', resultat.joined_at,
        'identite', resultat.identite
      )
      order by resultat.role, resultat.joined_at, resultat.user_id
    ),
    '[]'::jsonb
  )
    into v_membres
    from (
      select
        m.tenant_id,
        m.user_id,
        u.email,
        m.role,
        case when u.email is null then null else u.email_confirmed_at is not null end as confirmed,
        m.created_at as joined_at,
        case when u.id is null then 'inconnue' else 'connue' end as identite
      from public.tenant_memberships m
      left join auth.users u on u.id = m.user_id
      where m.tenant_id = p_tenant_id
        and (
          v_recherche = ''
          or strpos(
            lower(
              coalesce(u.email, '')
              || ' '
              || case m.role
                when 'owner' then 'Propriétaire de l’espace'
                when 'admin' then 'Administrateur de l’espace'
                when 'customer' then 'Client'
                else 'Droit non lu'
              end
              || ' '
              || case when u.email is null then 'Adresse inconnue' else '' end
            ),
            v_recherche
          ) > 0
        )
      order by m.role, m.created_at, m.user_id
      limit p_taille
      offset (v_page - 1) * p_taille
    ) resultat;

  return jsonb_build_object(
    'membres', v_membres,
    'pagination', jsonb_build_object(
      'page', v_page,
      'taille', p_taille,
      'total', v_total,
      'pages', v_pages
    )
  );
end;
$$;

revoke all on function public.rechercher_membres_tenant_admin(uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.rechercher_membres_tenant_admin(uuid, text, integer, integer)
  to service_role;

comment on function public.rechercher_membres_tenant_admin(uuid, text, integer, integer) is
  'Recherche globale paginee des appartenances et adresses auth.users pour les seules routes serveur admin.';

commit;
