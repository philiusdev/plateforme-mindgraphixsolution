-- Système B — MGS Account : rendre le rattachement automatique.
--
-- Pourquoi ce fichier existe : les déclencheurs de 202609290003 appelaient
-- public.mgs_account_for(), qui renvoie null si le profil n'existe pas encore.
-- Or rien n'appelait mgs_ensure_profile() au moment de commander. Le compte
-- était donc inerte : aucune commande ne se rattachait jamais, et le client
-- devait connaître la fonction pour en créer un.
--
-- Ici, la commande crée le compte si besoin. C'est le comportement attendu par
-- la règle « pré-remplis automatiquement sur toutes les boutiques MGS au moment
-- de commander » : le client n'a rien à faire, et le compte apparaît partout.
--
-- Aucun code des boutiques n'a besoin d'être modifié : tout se joue dans les
-- déclencheurs, qui existaient déjà.

begin;
set local search_path = public, extensions;

-- Crée le profil s'il est absent. Réservé au rôle service_role : c'est une
-- fonction d'écriture appelée par les déclencheurs des schémas de boutique,
-- jamais directement par un navigateur. C'est pourquoi elle prend un
-- identifiant en paramètre, alors que mgs_ensure_profile() le prend dans la
-- session.
create or replace function public.mgs_ensure_profile_for(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return null;
  end if;

  insert into public.mgs_profiles (id)
  values (p_user_id)
  on conflict (id) do nothing;

  return p_user_id;
end;
$$;

revoke all on function public.mgs_ensure_profile_for(uuid) from public, anon, authenticated;
grant execute on function public.mgs_ensure_profile_for(uuid) to service_role;

-- Site de déploiement d'une boutique. Résout le tenant (que les schémas de
-- boutique connaissent déjà via royal_shop.tenant_id()) vers le site, pour
-- que la présence du client soit enregistrée au bon endroit.
create or replace function public.mgs_site_for_tenant(p_tenant_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select site.id
  from public.sites site
  where site.tenant_id = p_tenant_id
  order by site.created_at
  limit 1
$$;

revoke all on function public.mgs_site_for_tenant(uuid) from public, anon, authenticated;
grant execute on function public.mgs_site_for_tenant(uuid) to service_role;

-- Enregistre la présence du client sur la boutique, sans jamais échouer.
create or replace function public.mgs_note_order(
  p_profile_id uuid,
  p_tenant_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_site_id uuid;
begin
  if p_profile_id is null or p_tenant_id is null then
    return;
  end if;

  v_site_id := public.mgs_site_for_tenant(p_tenant_id);
  if v_site_id is null then
    return;
  end if;

  insert into public.mgs_account_stores (profile_id, site_id, last_order_at)
  values (p_profile_id, v_site_id, now())
  on conflict (profile_id, site_id) do update
    set last_order_at = greatest(public.mgs_account_stores.last_order_at, excluded.last_order_at);
end;
$$;

revoke all on function public.mgs_note_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mgs_note_order(uuid, uuid) to service_role;

-- ---------------------------------------------------------------- Royal Shop

create or replace function royal_shop.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.mgs_account_id is null and new.user_id is not null then
    begin
      new.mgs_account_id := public.mgs_ensure_profile_for(new.user_id);
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is not null then
    begin
      perform public.mgs_note_order(new.mgs_account_id, royal_shop.tenant_id());
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;

-- ----------------------------------------------------------------- Faso Mode

create or replace function faso_mode.set_order_mgs_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Le numéro de la commande l'emporte : c'est l'acheteur réel sur cette
  -- boutique, pas la personne qui se trouve sur l'appareil.
  if new.mgs_account_id is null then
    begin
      new.mgs_account_id := faso_mode.mgs_profile_for_phone(new.user_phone);
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is null then
    begin
      new.mgs_account_id := public.mgs_ensure_profile_for((select auth.uid()));
    exception when others then
      new.mgs_account_id := null;
    end;
  end if;
  if new.mgs_account_id is not null then
    begin
      perform public.mgs_note_order(
        new.mgs_account_id,
        (select tenant.id from public.tenants tenant where tenant.slug = 'faso-mode')
      );
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;

commit;
