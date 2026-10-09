-- Verifie les lectures de compte sous une identite authentifiee sans donnees de test.
-- L'identifiant simule ne correspond a aucun compte : toute ligne retournee
-- revele donc une fuite d'une autre identite. La transaction ne modifie rien.
begin;

set local role anon;
do $$
begin
  begin
    perform * from public.my_mgs_orders();
    raise exception 'Le role anon a execute public.my_mgs_orders().';
  exception
    when insufficient_privilege then
      null;
  end;
  begin
    perform public.my_mgs_orders_page(1, 20, null, null, null, null, null);
    raise exception 'Le role anon a execute public.my_mgs_orders_page().';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v_user uuid := auth.uid();
  v_total bigint;
  v_page jsonb;
begin
  if v_user is distinct from '00000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'L''identite authentifiee du test n''est pas celle attendue.';
  end if;

  select count(*) into v_total
  from public.my_mgs_orders() commande
  where commande.mgs_account_id is distinct from v_user;
  if v_total <> 0 then
    raise exception 'Une commande appartenant a un autre compte est visible via l''agregateur.';
  end if;

  v_page := public.my_mgs_orders_page(1, 20, null, null, null, null, null);
  if jsonb_typeof(v_page -> 'lignes') is distinct from 'array'
    or v_page ->> 'total' is null
    or v_page ->> 'page' is null
    or v_page ->> 'pages' is null then
    raise exception 'Le contrat de pagination retourne une structure invalide.';
  end if;
  select count(*) into v_total from public.my_mgs_orders();
  if (v_page ->> 'total')::bigint <> v_total then
    raise exception 'Le total pagine ne correspond pas a l''agregateur existant.';
  end if;
  if jsonb_array_length(v_page -> 'lignes') > 20 then
    raise exception 'L''historique pagine a depasse la taille de page demandee.';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(v_page -> 'lignes') as resultats(ligne)
    where ligne ->> 'mgs_account_id' is distinct from v_user::text
  ) then
    raise exception 'Une commande appartenant a un autre compte est visible via l''historique pagine.';
  end if;
  if exists (
    select 1
    from public.my_mgs_orders() commande
    join faso_mode.orders source
      on source.id::text = commande.order_reference
    where commande.store_slug = 'faso-mode'
      and source.mgs_account_link_source <> 'authenticated_session'
  ) then
    raise exception 'Une commande Faso Mode liee par telephone non verifie est visible au client.';
  end if;

  select count(*) into v_total
  from royal_shop.orders commande
  where commande.user_id <> v_user;
  if v_total <> 0 then
    raise exception 'Une commande Royal Shop appartenant a un autre compte est visible directement.';
  end if;

  select count(*) into v_total
  from faso_mode.orders commande
  where commande.user_phone is not null;
  if v_total <> 0 then
    raise exception 'Une commande Faso Mode est visible sans profil telephonique correspondant.';
  end if;

  select count(*) into v_total
  from public.mgs_profiles profil
  where profil.id <> v_user;
  if v_total <> 0 then
    raise exception 'Le profil MGS d''un autre compte est visible directement.';
  end if;

  select count(*) into v_total
  from public.mgs_account_stores boutique
  where boutique.profile_id <> v_user;
  if v_total <> 0 then
    raise exception 'L''historique boutique d''un autre compte est visible directement.';
  end if;
end;
$$;

rollback;
