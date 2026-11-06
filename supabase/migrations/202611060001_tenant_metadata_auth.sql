-- Rattache les nouveaux comptes invites a leur espace de provisionnement.
--
-- Sans metadonnees de tenant, le declencheur historique affecte tout nouveau
-- compte au tenant Faso Mode. Les comptes crees pour un client MGS recevaient
-- donc une appartenance parasite en plus de celle ajoutee par le provisionneur.
-- Les tenants applicatifs conservent leurs profils historiques; les tenants
-- MGS recoivent uniquement leur appartenance dans le tenant demande.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_tenant text := replace(coalesce(nullif(new.raw_user_meta_data->>'tenant', ''), 'faso_mode'), '-', '_');
  v_tenant_id uuid;
begin
  select id into v_tenant_id
    from public.tenants
   where slug = replace(v_tenant, '_', '-');

  if v_tenant_id is null then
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
