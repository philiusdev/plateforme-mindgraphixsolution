-- Les comptes d'administration de la plateforme sont crees avec la
-- metadonnee `tenant = 'mgs'`. Ce tenant n'existe pas dans `public.tenants` :
-- le declencheur historique retombait alors sur Faso Mode et creait un profil
-- client parasite pour chaque administrateur.
--
-- Desormais, une metadonnee `tenant` explicite mais inconnue ne cree ni profil
-- ni appartenance. Sans metadonnee, le comportement historique (Faso Mode)
-- reste inchange pour les inscriptions existantes.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_demande text := nullif(new.raw_user_meta_data->>'tenant', '');
  v_tenant text := replace(coalesce(v_tenant_demande, 'faso_mode'), '-', '_');
  v_tenant_id uuid;
begin
  select id into v_tenant_id
    from public.tenants
   where slug = replace(v_tenant, '_', '-');

  if v_tenant_id is null then
    -- Metadonnee explicite (par exemple `mgs`) : aucun tenant applicatif ne
    -- correspond, on ne rabat pas silencieusement sur Faso Mode.
    if v_tenant_demande is not null then
      return new;
    end if;

    v_tenant := 'faso_mode';
    select id into v_tenant_id
      from public.tenants
     where slug = 'faso-mode';
  end if;

  if v_tenant in ('faso_mode', 'royal_shop') then
    if v_tenant = 'faso_mode' then
      insert into faso_mode.profiles (id, email, name, role)
      values (new.id, coalesce(new.email, ''), coalesce(new.raw_user_meta_data->>'name', 'Client'), 'CLIENT')
      on conflict (id) do update
        set email = coalesce(new.email, faso_mode.profiles.email),
            name = coalesce(nullif(new.raw_user_meta_data->>'name', ''), faso_mode.profiles.name),
            updated_at = now();
    else
      insert into royal_shop.profiles (id, email)
      values (new.id, coalesce(new.email, ''))
      on conflict (id) do update set email = excluded.email;
    end if;
  end if;

  if v_tenant_id is not null then
    insert into public.tenant_memberships (tenant_id, user_id, role)
    values (v_tenant_id, new.id, 'customer')
    on conflict do nothing;
  end if;

  return new;
end;
$$;
