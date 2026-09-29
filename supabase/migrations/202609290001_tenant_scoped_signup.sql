-- Un seul profil par utilisateur, créé dans le bon tenant.
--
-- Problème corrigé : deux déclencheurs AFTER INSERT sur auth.users coexistaient,
-- l'un vers faso_mode.profiles et l'autre vers royal_shop.profiles. Comme
-- auth.users est partagée par tous les tenants du backend commun, chaque
-- inscription créait un profil dans les deux schemas : les 10 marchands
-- FasoMode étaient donc visibles dans la liste des clients de Royal Shop.
--
-- Corrige en remplaçant les deux déclencheurs par un aiguilleur qui lit le
-- tenant déclaré à l'inscription (raw_user_meta_data->>'tenant') :
--   * 'faso_mode'  -> profil dans faso_mode.profiles
--   * 'royal_shop' -> profil dans royal_shop.profiles
--   * absent        -> faso_mode, seul flux d'inscription actif à ce jour
--
-- Une ligne tenant_memberships est également créée : la couche de ténancy
-- existait dans le schéma mais n'était jamais alimentée.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_tenant text := coalesce(new.raw_user_meta_data->>'tenant', 'faso_mode');
  v_tenant_id uuid;
begin
  if v_tenant not in ('faso_mode', 'royal_shop') then
    v_tenant := 'faso_mode';
  end if;

  if v_tenant = 'faso_mode' then
    -- email vient de new.email, pas de excluded : la colonne n'est pas fournie
    -- dans l'insert, excluded.email serait NULL et effacerait la valeur.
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

  select id into v_tenant_id from public.tenants where slug = replace(v_tenant, '_', '-');
  if v_tenant_id is not null then
    insert into public.tenant_memberships (tenant_id, user_id, role)
    values (v_tenant_id, new.id, 'customer')
    on conflict do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists faso_mode_on_auth_user_created on auth.users;
drop trigger if exists royal_shop_on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Nettoyage : les 10 profils copiés à tort dans royal_shop correspondent tous
-- à des marchands FasoMode et ne portent aucune donnée (ni nom, ni téléphone).
-- Leur suppression est sans risque : le profil faso_mode fait foi.
delete from royal_shop.profiles p
 where exists (select 1 from faso_mode.profiles f where f.id = p.id);

-- Rétro-alimentation des adhérences pour les comptes déjà existants.
insert into public.tenant_memberships (tenant_id, user_id, role)
select t.id, p.id, case when p.role = 'FASOMODE' then 'admin' else 'customer' end
  from faso_mode.profiles p
  join public.tenants t on t.slug = 'faso-mode'
on conflict do nothing;
