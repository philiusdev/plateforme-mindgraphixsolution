begin;
set local search_path = public, extensions;

create table if not exists public.customer_activity (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  tenant_id uuid references public.tenants(id) on delete set null,
  site_id uuid references public.sites(id) on delete set null,
  actor_id uuid,
  actor_label text not null,
  actor_kind text not null check (actor_kind in ('client', 'equipe', 'systeme')),
  action text not null,
  resource text not null,
  resource_id text,
  details jsonb not null default '{}'::jsonb
);

comment on table public.customer_activity is
  'Journal borne des connexions et changements metier sur le backend MGS partage. Aucune lecture, saisie clavier, preuve de paiement ou conversation n''est copiee.';

create index if not exists customer_activity_created_idx
  on public.customer_activity (created_at desc, id desc);
create index if not exists customer_activity_tenant_created_idx
  on public.customer_activity (tenant_id, created_at desc, id desc);
create index if not exists customer_activity_actor_created_idx
  on public.customer_activity (actor_id, created_at desc)
  where actor_id is not null;

alter table public.customer_activity enable row level security;
revoke all on public.customer_activity from public, anon, authenticated;
grant select on public.customer_activity to service_role;
grant usage, select on sequence public.customer_activity_id_seq to service_role;

create or replace function public.enregistrer_activite_boutique()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nouveau jsonb;
  v_ancien jsonb;
  v_acteur uuid;
  v_libelle text;
  v_role text;
  v_tenant_id uuid;
  v_site_id uuid;
  v_boutique text;
  v_action text := lower(tg_op);
  v_details jsonb := '{}'::jsonb;
  v_identifiant text;
begin
  if tg_op = 'DELETE' then
    v_ancien := to_jsonb(old);
    v_nouveau := v_ancien;
  else
    v_nouveau := to_jsonb(new);
    if tg_op = 'UPDATE' then
      v_ancien := to_jsonb(old);
      if tg_table_name = 'orders' then
        if (v_nouveau - 'updated_at' - 'stock_reserved') = (v_ancien - 'updated_at' - 'stock_reserved') then
          return new;
        end if;
      elsif (v_nouveau - 'updated_at') = (v_ancien - 'updated_at') then
        return new;
      end if;
    end if;
  end if;

  v_acteur := auth.uid();
  v_identifiant := coalesce(
    v_nouveau ->> 'verified_by',
    v_nouveau ->> 'quoted_by',
    v_nouveau ->> 'sender_id'
  );
  if v_acteur is null and tg_table_name = 'profiles' and tg_op = 'INSERT' then
    v_identifiant := v_nouveau ->> 'id';
  end if;
  if v_acteur is null and v_identifiant ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_acteur := v_identifiant::uuid;
  end if;

  if tg_table_schema = 'faso_mode' then
    v_boutique := 'faso-mode';
    if v_acteur is not null then
      select coalesce(
        nullif(btrim(concat_ws(' ', profil.first_name, profil.last_name)), ''),
        nullif(profil.name, ''),
        nullif(profil.email, ''),
        nullif(profil.phone, '')
      ), profil.role
      into v_libelle, v_role
      from faso_mode.profiles profil
      where profil.id = v_acteur;
    end if;
  elsif tg_table_schema = 'royal_shop' then
    v_boutique := 'royal-shop';
    if v_acteur is not null then
      select coalesce(nullif(profil.full_name, ''), nullif(profil.email, '')), profil.role
      into v_libelle, v_role
      from royal_shop.profiles profil
      where profil.id = v_acteur;
    end if;
  else
    v_boutique := null;
  end if;

  if v_acteur is not null and v_libelle is null then
    select nullif(compte.email, '')
    into v_libelle
    from auth.users compte
    where compte.id = v_acteur;
  end if;

  if v_acteur is null then
    v_libelle := coalesce(
      nullif(v_nouveau ->> 'customer_name', ''),
      nullif(v_nouveau ->> 'buyer_name', ''),
      nullif(v_nouveau ->> 'requester_name', ''),
      nullif(v_nouveau ->> 'user_phone', ''),
      nullif(v_nouveau ->> 'buyer_phone', ''),
      nullif(v_nouveau ->> 'sender_phone', ''),
      'Automatisme ou acteur non identifie'
    );
  end if;

  if v_role in ('FASOMODE', 'admin') then
    v_role := 'equipe';
  elsif v_acteur is null and tg_op = 'INSERT' and tg_table_name in ('orders', 'rfqs', 'messages', 'cart_items') then
    v_role := 'client';
  elsif v_acteur is null then
    v_role := 'systeme';
  else
    v_role := 'client';
  end if;

  if v_boutique is not null then
    select espace.id
    into v_tenant_id
    from public.tenants espace
    where espace.slug = v_boutique;

    if v_tenant_id is not null then
      v_site_id := public.mgs_site_for_tenant(v_tenant_id);
    end if;
  end if;

  v_identifiant := coalesce(v_nouveau ->> 'id', v_nouveau ->> 'order_id');

  if tg_table_name = 'orders' then
    v_details := jsonb_build_object(
      'statut_avant', case when tg_op = 'UPDATE' then v_ancien ->> 'status' end,
      'statut_apres', case when tg_op <> 'DELETE' then v_nouveau ->> 'status' end,
      'paiement_avant', case when tg_op = 'UPDATE' then v_ancien ->> 'payment_proof_status' end,
      'paiement_apres', case when tg_op <> 'DELETE' then v_nouveau ->> 'payment_proof_status' end,
      'montant', v_nouveau ->> 'total',
      'commande', v_nouveau ->> 'id'
    );
  elsif tg_table_name = 'order_items' then
    v_details := jsonb_build_object(
      'commande', v_nouveau ->> 'order_id',
      'article', coalesce(
        v_nouveau ->> 'product_name_snapshot',
        v_nouveau -> 'product_snapshot' ->> 'title',
        v_nouveau -> 'product_snapshot' ->> 'name',
        v_nouveau -> 'product_snapshot' ->> 'product_name',
        'Article'
      ),
      'quantite', v_nouveau ->> 'quantity'
    );
  elsif tg_table_name = 'payment_proofs' then
    v_details := jsonb_build_object(
      'commande', v_nouveau ->> 'order_id',
      'statut_avant', case when tg_op = 'UPDATE' then v_ancien ->> 'status' end,
      'statut_apres', case when tg_op <> 'DELETE' then v_nouveau ->> 'status' end
    );
  elsif tg_table_name = 'rfqs' then
    v_details := jsonb_build_object(
      'article', v_nouveau ->> 'product_title',
      'quantite', v_nouveau ->> 'quantity',
      'statut_avant', case when tg_op = 'UPDATE' then v_ancien ->> 'status' end,
      'statut_apres', case when tg_op <> 'DELETE' then v_nouveau ->> 'status' end
    );
  elsif tg_table_name = 'cart_items' then
    v_details := jsonb_build_object(
      'article', coalesce(
        v_nouveau -> 'product_snapshot' ->> 'title',
        v_nouveau -> 'product_snapshot' ->> 'name',
        'Article'
      ),
      'quantite', v_nouveau ->> 'quantity'
    );
  elsif tg_table_name = 'messages' then
    v_details := jsonb_build_object('contenu', 'non conserve');
  end if;

  if tg_op = 'INSERT' then
    v_action := 'creation';
  elsif tg_op = 'UPDATE' then
    v_action := 'modification';
  else
    v_action := 'suppression';
  end if;

  insert into public.customer_activity (
    tenant_id, site_id, actor_id, actor_label, actor_kind,
    action, resource, resource_id, details
  )
  values (
    v_tenant_id,
    v_site_id,
    v_acteur,
    coalesce(nullif(v_libelle, ''), 'Compte sans nom'),
    v_role,
    v_action,
    tg_table_schema || '.' || tg_table_name,
    v_identifiant,
    v_details
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.enregistrer_activite_boutique() from public, anon, authenticated;

drop trigger if exists faso_activite_addresses on faso_mode.addresses;
create trigger faso_activite_addresses
  after insert or update or delete on faso_mode.addresses
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists faso_activite_cart_items on faso_mode.cart_items;
create trigger faso_activite_cart_items
  after insert or update or delete on faso_mode.cart_items
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists faso_activite_messages on faso_mode.messages;
create trigger faso_activite_messages
  after insert or update or delete on faso_mode.messages
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists faso_activite_orders on faso_mode.orders;
create trigger faso_activite_orders
  after insert or update or delete on faso_mode.orders
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists faso_activite_order_items on faso_mode.order_items;
create trigger faso_activite_order_items
  after insert or update or delete on faso_mode.order_items
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists faso_activite_profiles on faso_mode.profiles;
create trigger faso_activite_profiles
  after insert or update or delete on faso_mode.profiles
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists faso_activite_rfqs on faso_mode.rfqs;
create trigger faso_activite_rfqs
  after insert or update or delete on faso_mode.rfqs
  for each row execute function public.enregistrer_activite_boutique();

drop trigger if exists royal_activite_profiles on royal_shop.profiles;
create trigger royal_activite_profiles
  after insert or update or delete on royal_shop.profiles
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists royal_activite_orders on royal_shop.orders;
create trigger royal_activite_orders
  after insert or update or delete on royal_shop.orders
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists royal_activite_order_items on royal_shop.order_items;
create trigger royal_activite_order_items
  after insert or update or delete on royal_shop.order_items
  for each row execute function public.enregistrer_activite_boutique();
drop trigger if exists royal_activite_payment_proofs on royal_shop.payment_proofs;
create trigger royal_activite_payment_proofs
  after insert or update or delete on royal_shop.payment_proofs
  for each row execute function public.enregistrer_activite_boutique();

create or replace function public.enregistrer_connexion_client()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_libelle text;
  v_role text;
begin
  if new.last_sign_in_at is null or old.last_sign_in_at is not distinct from new.last_sign_in_at then
    return new;
  end if;

  if exists (
    select 1
    from public.platform_admins administrateur
    where lower(administrateur.email) = lower(coalesce(new.email, ''))
  ) then
    return new;
  end if;

  select coalesce(nullif(profil.full_name, ''), nullif(profil.phone, ''))
  into v_libelle
  from public.mgs_profiles profil
  where profil.id = new.id;

  select case when
    exists (
      select 1 from faso_mode.profiles profil
      where profil.id = new.id and profil.role = 'FASOMODE'
    )
    or exists (
      select 1 from royal_shop.profiles profil
      where profil.id = new.id and profil.role = 'admin'
    )
    then 'equipe' else 'client' end
  into v_role;

  insert into public.customer_activity (
    actor_id, actor_label, actor_kind, action, resource, resource_id, details
  )
  values (
    new.id,
    coalesce(nullif(v_libelle, ''), nullif(new.email, ''), 'Compte sans nom'),
    v_role,
    'connexion',
    'auth.users',
    new.id::text,
    jsonb_build_object('boutique', 'non determinee', 'perimetre', 'compte partage MGS')
  );

  return new;
end;
$$;

revoke all on function public.enregistrer_connexion_client() from public, anon, authenticated;
drop trigger if exists mgs_journaliser_connexion_client on auth.users;
create trigger mgs_journaliser_connexion_client
  after update of last_sign_in_at on auth.users
  for each row execute function public.enregistrer_connexion_client();

create or replace function public.purger_activites_clients(p_jours integer default 90)
returns table (supprimees integer, reste_a_purger boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_supprimees integer;
  v_reste boolean;
begin
  if p_jours < 30 or p_jours > 365 then
    raise exception 'La retention doit etre comprise entre 30 et 365 jours';
  end if;

  with candidates as (
    select activite.id
    from public.customer_activity activite
    where activite.created_at < now() - make_interval(days => p_jours)
    order by activite.created_at, activite.id
    limit 10000
  ),
  deleted as (
    delete from public.customer_activity activite
    using candidates
    where activite.id = candidates.id
    returning activite.id
  )
  select count(*)::integer into v_supprimees from deleted;

  select exists (
    select 1
    from public.customer_activity activite
    where activite.created_at < now() - make_interval(days => p_jours)
  ) into v_reste;

  return query select v_supprimees, v_reste;
end;
$$;

revoke all on function public.purger_activites_clients(integer) from public, anon, authenticated;
grant execute on function public.purger_activites_clients(integer) to service_role;

create or replace function public.lire_achats_clients_admin(
  p_tenant_id uuid,
  p_page integer,
  p_taille integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultat jsonb;
begin
  if p_page < 1 or p_page > 10000 or p_taille < 1 or p_taille > 100 then
    raise exception 'Pagination invalide';
  end if;

  if p_tenant_id is not null and not exists (
    select 1 from public.tenants espace
    where espace.id = p_tenant_id and espace.slug in ('faso-mode', 'royal-shop')
  ) then
    raise exception 'Boutique inconnue';
  end if;

  with commandes as (
    select
      espace.id as tenant_id,
      espace.name as boutique,
      commande.id::text as commande_id,
      coalesce(nullif(profil.full_name, ''), nullif(profil.email, ''), 'Client') as acheteur,
      nullif(profil.email, '') as contact,
      commande.status::text as statut,
      commande.total::numeric as montant,
      commande.created_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'nom', article.product_name_snapshot,
          'quantite', article.quantity
        ) order by article.id)
        from royal_shop.order_items article
        where article.order_id = commande.id
      ), '[]'::jsonb) as articles
    from royal_shop.orders commande
    join royal_shop.profiles profil on profil.id = commande.user_id
    join public.tenants espace on espace.slug = 'royal-shop'
    where p_tenant_id is null or espace.id = p_tenant_id

    union all

    select
      espace.id as tenant_id,
      espace.name as boutique,
      commande.id::text as commande_id,
      coalesce(
        nullif(commande.customer_name, ''),
        nullif(profil.name, ''),
        nullif(btrim(concat_ws(' ', profil.first_name, profil.last_name)), ''),
        'Client'
      ) as acheteur,
      coalesce(nullif(profil.phone, ''), nullif(commande.user_phone, ''), nullif(profil.email, '')) as contact,
      commande.status::text as statut,
      commande.total::numeric as montant,
      commande.created_at,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'nom', coalesce(
            article.product_snapshot ->> 'title',
            article.product_snapshot ->> 'name',
            article.product_snapshot ->> 'product_name',
            'Article'
          ),
          'quantite', article.quantity
        ) order by article.id)
        from faso_mode.order_items article
        where article.order_id = commande.id
      ), '[]'::jsonb) as articles
    from faso_mode.orders commande
    left join lateral (
      select profil.*
      from faso_mode.profiles profil
      where profil.id = commande.mgs_account_id or profil.phone = commande.user_phone
      order by (profil.id = commande.mgs_account_id) desc nulls last, profil.id
      limit 1
    ) profil on true
    join public.tenants espace on espace.slug = 'faso-mode'
    where p_tenant_id is null or espace.id = p_tenant_id
  ),
  page_commandes as (
    select *
    from commandes
    order by created_at desc, commande_id desc
    limit p_taille
    offset (p_page - 1) * p_taille
  )
  select jsonb_build_object(
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(page_commandes) order by page_commandes.created_at desc, page_commandes.commande_id desc)
      from page_commandes
    ), '[]'::jsonb),
    'total', (select count(*) from commandes)
  )
  into v_resultat;

  return v_resultat;
end;
$$;

revoke all on function public.lire_achats_clients_admin(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.lire_achats_clients_admin(uuid, integer, integer) to service_role;

commit;
