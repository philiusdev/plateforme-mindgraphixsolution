-- Durcissement du schema `faso_mode` : privileges, points d'entree RPC et
-- `search_path` des fonctions.
--
-- Pourquoi ce fichier existe
-- -------------------------
-- 202609280005 a pose le schema `faso_mode` tel qu'il etait sur la boutique
-- FaseMode, RLS comprise. Sur les privileges, il n'a pas ete aligne sur le
-- modele de reference du depot (202609280003 pour `royal_shop`, complete par
-- 202609280004 qui n'accorde que `service_role`). Concretement :
--
--   1. `grant all privileges on all tables in schema faso_mode to anon,
--      authenticated, service_role` (202609280005:556).
--      `GRANT ALL` sur une table, c'est `SELECT, INSERT, UPDATE, DELETE,
--      TRUNCATE, REFERENCES, TRIGGER`. Or la RLS ne filtre QUE les quatre
--      premiers : `TRUNCATE`, `REFERENCES` et `TRIGGER` ne passent pas par
--      elle, et aucune politique ne peut les arreter. La cle `anon` est
--      livree dans le JavaScript de la boutique mobile : une seule requete
--      `TRUNCATE faso_mode.products CASCADE` vide le catalogue, les
--      demandes de devis, le stock et les mouvements de stock ; un
--      `TRUNCATE faso_mode.ledger_entries` efface le journal comptable ; un
--      `TRUNCATE faso_mode.messages` efface toutes les conversations.
--      Verifie sur une base de recette construite a partir de ces migrations
--      (PostgreSQL 17, image Supabase) : les quatre TRUNCATE passent en
--      role `anon`.
--
--   2. `alter default privileges for role postgres in schema faso_mode grant
--      all privileges on tables to anon, ...` (202609280005:559-561). Le trou
--      se referme donc tout seul en mal : toute table ajoutee demain a
--      `faso_mode` herite de `ALL` pour `anon` sans qu'aucune migration ne
--      soit ecrite. C'est ce qui explique que `faso_mode.mgs_profile_for_phone`
--      (202609290003) et `faso_mode.set_order_mgs_account` (202609290003 puis
--      202609290004) soient apparus avec un droit `EXECUTE` herite que le
--      premier a fallu revoquer a la main et que le second n'a jamais recu.
--
--   3. `faso_mode.append_fasomode_notice` (202609280005:341-354) est
--      `SECURITY DEFINER` et sa garde s'appuie sur une logique a trois
--      valeurs. Pour un appelant `anon` : `auth.uid()` est NULL, donc
--      `current_profile_phone()` renvoie NULL, donc
--      `is_fasomode() OR (NULL = p_conversation_phone)` vaut `false OR NULL`,
--      soit NULL -- et `IF NOT NULL THEN` ne s'execute pas. La fonction se
--      poursuit, et comme elle est `SECURITY DEFINER` elle ecrit dans
--      `messages` en contournant `messages_insert_participant`, sous
--      l'identite `+22654020293`, avec `content` et `metadata` libres, dans
--      n'importe quelle conversation. Le seul `EXPLAIN` qui le prouve :
--      `select false or (null = 'x')` renvoie NULL, et le `if not` correspondant
--      ne part pas.
--
--   4. `faso_mode.increment_product_sold` (202609280005:450-460) est
--      `SECURITY DEFINER`, sans aucun test de role, avec `EXECUTE` accorde a
--      `anon` : un appelant anonyme passe `{p_product_ids: [...],
--      p_deltas: [999999999]}` et falsifie les compteurs de vente.
--
--   5. Six fonctions ont `SET search_path TO 'faso_mode'` (202609280005:338,
--      415, 424, 433, 454, 466) la ou les 34 fonctions de `public.*` ont
--      `set search_path = ''`. Ce n'est pas exploitable aujourd'hui --
--      202609280005:8 fait `revoke all on schema faso_mode from public`, donc
--      `anon` ne peut pas creer d'objet dans le premier schema du chemin --
--      mais un jour un simple `grant create` suffirait.
--
-- Ce que ce fichier ne fait pas, deliberement
-- -------------------------------------------
--   * Aucune politique RLS n'est creee, modifiee ni supprimee. Les 33
--     politiques existantes sont la premiere barriere et restent intactes ; ce
--     fichier ne pose que la seconde.
--   * Aucun droit n'est retire a `service_role`, qui est le role du backend et
--     contourne la RLS par construction.
--   * Aucun privilege n'est retire a une table que le code applicatif lit
--     reellement. La liste complete des lectures et des ecritures du client
--     mobile est reprise et justifiee ci-dessous, privilege par privilege ;
--     toute table dont l'usage n'a pas pu etre retrouve est laissee fermee
--     a `service_role` et signalee.
--   * Aucun schema autre que `faso_mode` n'est touche : ni `public`, ni
--     `royal_shop`, ni `storage`.
--
-- Ordre d'application : RLS d'abord, privileges ensuite. Une RLS sans privilege
-- ne filtre rien (PostgREST renvoie simplement « permission denied »), un
-- privilege sans RLS laisse passer. Il faut les deux -- c'est aussi pour cela
-- que les privileges sont reposes explicitement plutot que laisses a
-- l'heritage.
--
-- Idempotence : toutes les instructions sont rejouables. `create or replace
-- function`, `revoke` et `grant` n'ont pas d'effet de bord cumule ; le seul
-- bloc qui puisse echouer est celui des droits par defaut du role
-- `supabase_admin`, qui exige d'en etre membre, et il est encapsule comme
-- dans 202609290016.

begin;

-- =============================================================================
-- 0. FONCTIONS RECREEES
-- =============================================================================
-- Recrees, et non modifiees sur place : une migration deja appliquee n'a pas
-- d'effet sur les bases existantes. `create or replace` conserve le proprietaire
-- (donc le caractere `SECURITY DEFINER`) et la signature, ce qui suffit : aucun
-- dependant n'est recree.
--
-- Toutes les references de leur corps sont deja qualifiees
-- (`faso_mode.profiles`, `public.is_platform_admin()`, `faso_mode.messages`...).
-- Passer `search_path` de `'faso_mode'` a `''` ne change donc rien a la
-- resolution, et supprime la possibilite qu'un objet cree plus tard dans
-- `faso_mode` ou dans `public` détourne un appel. `pg_catalog` reste
-- toujours recherche implicitement, donc `now()`, `coalesce()`, `unnest()`,
-- `greatest()`, `left()` et `to_jsonb()` continuent de se resoudre.

-- ----------------------------------------------------------------------------
-- 0.1. faso_mode.is_fasomode()
-- ----------------------------------------------------------------------------
-- ATTENTION : le corps ci-dessous est celui de 202609290008_site_admins.sql,
-- PAS celui de 202609280005. Entre les deux, 202609290007 puis 202609290008
-- ont elargi la reconnaissance a `public.is_platform_admin()` (le registre des
-- administrateurs plateforme) et a `public.is_tenant_admin('faso-mode')` (les
-- administrateurs nommes de l'espace). Reprendre le corps de 005 -- le
-- premier instinct -- supprimerait ces deux origines d'administration et
-- verrouillerait l'administrateur de la plateforme hors de la boutique
-- FasoMode. Le seul changement porte ici sur `search_path`.
create or replace function faso_mode.is_fasomode()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.is_platform_admin()
    or public.is_tenant_admin('faso-mode')
    or exists (
      select 1 from faso_mode.profiles
      where id = auth.uid() and role = 'FASOMODE'
    );
$$;

-- ----------------------------------------------------------------------------
-- 0.2. faso_mode.current_profile_phone()
-- ----------------------------------------------------------------------------
-- Appelee par la quasi-totalite des politiques RLS de `faso_mode`, donc
-- evaluée en role `anon` sur les lectures publiques du catalogue. Son
-- `EXECUTE` pour `anon` est donc requis -- c'est exactement ce que
-- 20260915000000_public_catalog_reads.sql a retabli cote boutique apres que
-- sa revocation eut fait disparaitre le catalogue (`permission denied for
-- function is_fasomode`) ; ce privilege est preserve plus bas, explicitement.
create or replace function faso_mode.current_profile_phone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select phone from faso_mode.profiles where id = auth.uid()
$$;

-- ----------------------------------------------------------------------------
-- 0.3. faso_mode.current_user_role()
-- ----------------------------------------------------------------------------
-- Aucune occurrence dans le code applicatif (ni `app/`, ni `lib/`, ni
-- `scripts/` de la plateforme ; ni `src/`, ni `supabase/functions/` de la
-- boutique mobile) et aucune politique qui l'appelle. Elle reste en place --
-- la supprimer n'est pas l'objet de ce fichier -- mais elle cesse d'etre un
-- point d'entree.
create or replace function faso_mode.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from faso_mode.profiles where id = auth.uid()
$$;

-- ----------------------------------------------------------------------------
-- 0.4. faso_mode.handle_new_user()
-- ----------------------------------------------------------------------------
-- Fonction orpheline : 202609290001_tenant_scoped_signup.sql:54 a supprime le
-- declencheur `faso_mode_on_auth_user_created` sur `auth.users` et l'a
-- remplace par un aiguilleur unique, `public.handle_new_user()`, qui route
-- l'inscription vers `faso_mode.profiles` ou `royal_shop.profiles` selon le
-- tenant declare. Le corps est donc reecrit a l'identique, au `search_path`
-- pres. Aucun privilege `EXECUTE` ne lui est accorde pour `anon` ni
-- `authenticated`.
create or replace function faso_mode.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
BEGIN
  INSERT INTO faso_mode.profiles (id, phone, email, role, name, is_verified)
  VALUES (
    NEW.id,
    NULLIF(COALESCE(NEW.phone, NEW.raw_user_meta_data->>'phone', ''), ''),
    NEW.email,
    'CLIENT',
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', 'Client'),
    false
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 0.5. faso_mode.append_fasomode_notice()  --  CORRECTIF A TROIS VALEURS
-- ----------------------------------------------------------------------------
-- Ancien garde :
--     v_authorized := faso_mode.is_fasomode() or (v_caller_phone = p_conversation_phone);
--     if not v_authorized then
--       return null;
--     end if;
--
-- Nouveau garde (seule la premiere instruction change) :
--     v_authorized := coalesce(
--       faso_mode.is_fasomode() or (v_caller_phone = p_conversation_phone),
--       false
--     );
--     if not v_authorized then
--       return null;
--     end if;
--
-- Pourquoi : `false OR NULL` vaut NULL, pas false, et `IF NOT NULL THEN` ne
-- s'execute pas -- la logique aval se deroule normalement. `coalesce(..., false)`
-- ramene l'absence de verdict a un refus. Effet sur les quatre appelants
-- reels, tous verifies dans le code mobile :
--
--   * client authentifie sur SA conversation (`(store)/checkout.tsx:1110`,
--     `(store)/orders.tsx:120` et `:145`, `order/upload-proof/[orderId].tsx:84`
--     passent tous `user.phone`) -> `v_caller_phone = p_conversation_phone`
--     vaut true -> inchange ;
--   * administrateur FASOMODE vers la commande d'un client
--     (`fasomode/orders.tsx:664` et `:689`) -> `is_fasomode()` vaut true ->
--     inchange ;
--   * client authentifie sur la conversation d'un tiers -> la comparaison
--     vaut false, la garde s'execute, `null` est renvoye : c'est le
--     comportement voulu depuis 20260923010000, il etait deja correct ;
--   * appelant `anon` -> la garde s'execute desormais et renvoie `null`.
--
-- `EXECUTE` pour `anon` est en outre retire plus bas : le point d'entree
-- public disparait, la logique trois-valeurs etant un second rempart.
create or replace function faso_mode.append_fasomode_notice(p_conversation_phone text, p_title text, p_lines jsonb, p_metadata jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_caller_phone text := faso_mode.current_profile_phone();
  v_authorized boolean;
  v_line jsonb;
  v_pair jsonb;
  v_label text;
  v_value text;
  v_parts text[] := '{}';
  v_content text;
  v_row jsonb;
begin
  -- `coalesce(..., false)` : sans lui, un appelant sans session
  -- (`auth.uid()` NULL -> `current_profile_phone()` NULL) produisait
  -- `false OR NULL` = NULL, et `IF NOT NULL THEN` ne s'execute pas.
  v_authorized := coalesce(
    faso_mode.is_fasomode() or (v_caller_phone = p_conversation_phone),
    false
  );
  if not v_authorized then
    return null;
  end if;

  if p_conversation_phone is null or p_title is null or p_lines is null then
    return null;
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_pair := v_line - 0;
    v_label := coalesce(v_pair->>0, '');
    v_value := coalesce(v_pair->>1, '');
    if v_label = '' and v_value = '' then
      continue;
    end if;
    if v_value = '' then
      v_parts := array_append(v_parts, v_label);
    else
      v_parts := array_append(v_parts, v_label || ' : ' || v_value);
    end if;
  end loop;

  v_content := coalesce(p_title, '');
  if array_length(v_parts, 1) > 0 then
    v_content := v_content || E'\n' || array_to_string(v_parts, E'\n');
  end if;
  v_content := btrim(v_content);
  if char_length(v_content) = 0 then
    return null;
  end if;
  v_content := left(v_content, 3900);

  with inserted as (
    insert into faso_mode.messages (
      conversation_id,
      sender_phone,
      content,
      type,
      metadata,
      created_at
    )
    values (
      p_conversation_phone,
      '+22654020293',
      v_content,
      'text',
      p_metadata,
      now()
    )
    returning *
  )
  select to_jsonb(inserted)
  into v_row
  from inserted;

  return v_row;
end;
$function$;

-- ----------------------------------------------------------------------------
-- 0.6. faso_mode.increment_product_sold()  --  GARDE D'APPEL
-- ----------------------------------------------------------------------------
-- Elle EST utilisee, mais pas par le code mobile : `orders-upsert`
-- (`supabase/functions/orders-upsert/index.ts:420`) l'appelle avec
-- `getServiceClient()`, donc en role `service_role`, pour alimenter
-- `sold_count` au passage d'une commande en statut vendu. Le client mobile
-- ne l'appelle jamais (aucune occurrence de `.rpc('increment_product_sold')`
-- dans `src/`), et c'est ce qui rend la revocation pour `anon` et
-- `authenticated` sans effet de bord : le seul appelant est le backend.
--
-- `language sql` devient `language plpgsql` : il faut une instruction pour
-- la garde. Le corps de la mise a jour est repris a l'identique, a deux
-- details pres, tous deux signales ici.
--
-- Detail 1 -- controle de longueur. En SQL, `unnest(a, b)` complete le plus
-- court tableau par des NULL au lieu de lever une erreur : le defaut de 005
-- faisait donc disparaitre silencieusement un produit du lot plutot que de
-- signaler l'appel fautif. `cardinality(...) <> cardinality(...)` rend
-- l'erreur explicite et permet a `orders-upsert` de comprendre son bug.
--
-- Detail 2 -- `session_user is distinct from current_user` ne constitue pas
-- une fuite : dans un wrapper `SECURITY DEFINER`, `session_user` reste le role
-- appelant (`anon`) et `current_user` le proprietaire, la condition reste donc
-- vraie et l'exception part. Elle sert a ne pas bloquer une session de
-- maintenance (`psql` en `postgres`) ou la garde n'apporterait rien.
--
-- La garde lit `auth.role()`, qui est le role porte par le JWT, donc
-- exactement « qui appelle en HTTP ». Les trois cas autorises sont
-- volontairement explicites :
--   * `service_role` -- la fonction edge `orders-upsert`, seul appelant reel ;
--   * un administrateur FASOMODE -- `is_fasomode()` ;
--   * une session directe du proprietaire (`session_user = current_user`),
--     c'est-a-dire un `psql` ou un script de maintenance execute en tant que
--     `postgres` : la session y est deja proprietaire, la garde n'y ajoute
--     aucune restriction.
--
-- La branche FASOMODE est volontairement inatteignable en HTTP tant que la
-- section 3 ne accorde `EXECUTE` qu'a `service_role` : c'est une defense en
-- profondeur, pas un droit ouvert. Le controle effectif est le privilege.
create or replace function faso_mode.increment_product_sold(p_product_ids text[], p_deltas bigint[])
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if coalesce(auth.role(), session_user) <> 'service_role'
     and not faso_mode.is_fasomode()
     and session_user is distinct from current_user
  then
    raise exception
      'faso_mode.increment_product_sold : appel reserve au service (service_role) ou a un administrateur FasoMode.'
      using errcode = '42501';
  end if;

  if p_product_ids is null
     or p_deltas is null
     or cardinality(p_product_ids) <> cardinality(p_deltas)
  then
    raise exception
      'faso_mode.increment_product_sold : p_product_ids et p_deltas doivent avoir la meme longueur.'
      using errcode = '22023';
  end if;

  update faso_mode.products p
     set sold_count = greatest(0, p.sold_count + t.delta)
    from unnest(p_product_ids, p_deltas) as t(id, delta)
   where p.id = t.id;
end;
$function$;

-- ----------------------------------------------------------------------------
-- 0.7. faso_mode.update_rfqs_updated_at()
-- ----------------------------------------------------------------------------
-- La seule fonction de `faso_mode` qui n'avait aucun `SET search_path` : elle
-- heritait du chemin de l'appelant. `SECURITY INVOKER`, donc pas d'escalade
-- possible, mais c'est la seule entree du schema qui ne Fixait pas son
-- chemin. Le corps n'utilise que `pg_catalog`.
create or replace function faso_mode.update_rfqs_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =============================================================================
-- 1. TABLES
-- =============================================================================
-- On retire tout a `anon` et `authenticated`, sans heritage, puis on repose
-- exactement ce que le code lit et ecrit. Chaque privilege ci-dessous est
-- cite avec le fichier du client mobile qui le demande.
--
-- Rappel du risque ferme par ce `revoke` : `TRUNCATE` (vider une table, et en
-- cascade tout ce qui la reference), `REFERENCES` (creer une cle etrangere en
-- son nom propre) et `TRIGGER` (attacher un declencheur a la table). Aucun de
-- ces trois droits n'est filtre par la RLS. Les droits DML sont, eux,
-- hors de portee d'une politique -- mais une politique ajoutee par erreur, une
-- seule, suffirait a ouvrir la table. C'est le meme raisonnement que
-- 202609290016 sur `public.tickets`.
revoke all on all tables in schema faso_mode from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1.1. Ce que `anon` lit reellement
-- ----------------------------------------------------------------------------
-- La cle de la boutique mobile EST la cle `anon` (`src/lib/supabase.ts:329`,
-- `getSupabaseAnonKey()`), et `EXPO_PUBLIC_SUPABASE_SCHEMA=faso_mode` : le
-- client lit et ecrit `faso_mode` en direct, sans passer par la plateforme.
-- Trois lectures s'executent reellement SANS session, parce que leurs
-- fournisseurs sont montes a la racine de l'application (`src/app/_layout.tsx`
-- : `CatalogProvider`, `StockProvider`, `SettingsProvider`) :
--
--   * products       -- `src/lib/api/catalog.ts:77`, declenche par
--                       `src/context/catalog-context.tsx:269` ; c'est la
--                       lecture du catalogue de la vitrine, par tout
--                       visiteur, avant toute connexion. La politique
--                       `products_select_active` (202609280005:533) ne laisse
--                       passer que `is_active`, la RLS fait le reste.
--   * site_settings  -- `src/lib/api/settings.ts:94` et `:138`, declenche par
--                       `src/context/settings-context.tsx:112`. La politique
--                       `site_settings_select` (202609280005:547) est
--                       `using (true)` : ce sont les coordonnees, les
--                       conditions de retrait et la charte de la boutique,
--                       publiques par construction.
--   * stock_movements-- `src/lib/api/stock.ts:24`, declenche par
--                       `src/context/stock-context.tsx:146`, SANS controle de
--                       session. La politique `stock_movements_fasomode_all`
--                       (202609280005:554) filtre sur `is_fasomode()`, donc
--                       `anon` ne lit rien -- mais le chemin s'execute et
--                       l'ecart de comportement serait visible : la fonction
--                       ecrase le cache local avec le resultat de la requete.
--                       Le droit est donc conserve, la RLS ferme.
--
-- Aucune ecriture en `anon` n'est reoctroyee. Les upserts de `site_settings`
-- (`src/lib/api/settings.ts:115`), de `notifications` et de
-- `notification_state` (`src/lib/api/notifications.ts:74` et `:105`) sont
-- lances sans controle de session, mais leurs politiques sont `to
-- authenticated` (202609280005:516-525) : ils echouent deja aujourd'hui, et
-- les deux branches du code (`if (error) console.warn(...)` puis retour
-- `false`/`null`) convergent vers le meme resultat qu'un « permission denied ».
grant select on faso_mode.products to anon;
grant select on faso_mode.site_settings to anon;
grant select on faso_mode.stock_movements to anon;

-- ----------------------------------------------------------------------------
-- 1.2. Ce que le client mobile authentifie (`authenticated`) lit et ecrit
-- ----------------------------------------------------------------------------
-- Toutes ces lectures et ecritures passent par `getSupabase()` avec la MEME
-- cle anonyme, simplement accompagnee du jeton de l'utilisateur : le role
-- PostgreSQL est alors `authenticated`. Les operations citees sont celles
-- reellement presentes dans `src/lib/api/`, pas celles que les politiques
-- tolereraient.
--
--   * select + upsert -- products       `src/lib/api/catalog.ts:77` et `:108`
--   * select + upsert -- site_settings  `src/lib/api/settings.ts:94` et `:115`
--   * select + upsert -- stock_items    `src/lib/api/catalog.ts:150` et `:170`
--   * select + upsert -- stock_movements `src/lib/api/stock.ts:24` et `:51`
--   * select + upsert -- ledger_entries `src/lib/api/ledger.ts:29`, `:62` et
--                                     suppression `:96`
--   * select + upsert -- messages       `src/lib/api/messages.ts:88` et `:121`,
--                                     marquage lu `:177`
--   * select + upsert -- cart_items     `src/lib/api/cart.ts:124`, `:182` et
--                                     `:212` (la suppression est logique :
--                                     `deleted_at`, pas de `DELETE`)
--   * select + insert + update -- profiles
--                                     `src/lib/api/auth.ts:488`, `:512`, `:526`,
--                                     `:554` et `:563`, plus
--                                     `src/lib/api/messages.ts:144` et
--                                     `src/lib/supabase.ts:45`
--   * select + insert + update -- rfqs  `src/lib/api/rfqs.ts:76`, `:136`, `:170`,
--                                     `:204`, `:232`, `:260` et `:277`
--   * select + upsert -- notifications  `src/lib/api/notifications.ts:52` et `:74`
--   * select + upsert -- notification_state
--                                     `src/lib/api/notifications.ts:88` et `:105`
--
-- `upsert` PostgREST vaut `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` :
-- il faut `SELECT`, `INSERT` et `UPDATE` sur la meme table. C'est pourquoi
-- chaque ligne ci-dessous porte les trois.
grant select, insert, update on
  faso_mode.products,
  faso_mode.site_settings,
  faso_mode.stock_items,
  faso_mode.stock_movements,
  faso_mode.ledger_entries,
  faso_mode.messages,
  faso_mode.cart_items,
  faso_mode.profiles,
  faso_mode.rfqs,
  faso_mode.notifications,
  faso_mode.notification_state
  to authenticated;

-- Deux tables ou le code demande explicitement la suppression.
--   * addresses   -- `src/lib/api/addresses.ts:60` : le remplacement complet de
--                   la liste d'adresses d'un client se fait par
--                   `delete` puis `insert` (`:66`). La politique
--                   `addresses_delete_participant` (202609280005:504)
--                   l'autorise pour le proprietaire du numero et pour
--                   FASOMODE. Aucun `UPDATE` : le code n'en fait jamais.
--   * order_items -- `src/lib/api/orders.ts:157` : meme raison, la commande
--                   est reecrite en supprimant ses lignes puis en les
--                   inserant (`:163`). La suppression est couverte par
--                   `order_items_fasomode_all` (202609280005:526).
grant select, insert, update, delete on
  faso_mode.addresses,
  faso_mode.order_items
  to authenticated;

-- ----------------------------------------------------------------------------
-- 1.3. faso_mode.orders : select / insert / update, pas delete
-- ----------------------------------------------------------------------------
-- Le client mobile fait `select` et `upsert` (`src/lib/api/orders.ts:64` et
-- `:152`), mais la commande passe prioritairement par la fonction edge
-- `orders-upsert` (`src/lib/api/orders.ts:119`), qui reecrit tout en
-- `service_role`. Le `DELETE` n'existe que dans la fonction edge
-- (`supabase/functions/orders-upsert/index.ts`), donc en `service_role` : il
-- n'est pas reoctroye. SELECT / INSERT / UPDATE le sont, sans quoi le repli
-- direct de `placeOrder` -- le chemin pris quand l'appel edge echoue --
-- aurait cesse de fonctionner.
grant select, insert, update on faso_mode.orders to authenticated;

-- ----------------------------------------------------------------------------
-- 1.4. Tables laissees fermees a `anon` ET a `authenticated`
-- ----------------------------------------------------------------------------
-- Aucune de ces tables n'est lue ni ecrite en direct par la boutique mobile,
-- et aucune ne recoit donc le moindre droit :
--
--   * faso_mode.admin_gate_attempts -- AUCUNE politique RLS (constat de
--     l'audit, confirme ici : 16 tables, 33 politiques, cette table-la n'en a
--     aucune). L'acces direct etait donc deja refuse, defaut-deny, et rien
--     n'est reoctroye. Ce que le `revoke` ajoute, et c'est le point : avec
--     `TRUNCATE`, un anonyme pouvait purger la table et remettre a zero tous
--     les `locked_until` -- donc reinitialiser le verrouillage anti-force
--     brute de l'administration FaseMode apres cinq essais (5 tentatives,
--     15 minutes, `supabase/functions/admin-gate/index.ts:33-47`). Les deux
--     findings se cumulaient : l'absence de politique ne protegeait de rien,
--     puisque `TRUNCATE` ne passe pas par la RLS. Le seul acces legitime est
--     la fonction edge `admin-gate`, en `service_role`, et il est preserve.
--
--   * faso_mode.whatsapp_otp_challenges -- comme la precedente, aucune
--     politique RLS. Table de defi OTP : `code_hash`, `attempts`,
--     `expires_at`, `consumed_at`. Ecriture et lecture par les seules
--     fonctions edge `auth-whatsapp-start`, `auth-whatsapp-status`,
--     `auth-whatsapp-verify`, `auth-whatsapp-dev-simulate` et
--     `whatsapp-webhook`, toutes en `service_role`. Le `revoke` ferme la purge
--     des tentatives, qui permettait de remettre a zero le compteur et de
--     rejouer un OTP deja consomme. `src/utils/whatsapp-status-poll.ts:4` note
--     d'ailleurs que le realtime y est volontairement inutilise, la RLS
--     bloquant `anon` : le code ne s'en sert pas.
--
-- Aucune politique n'est ajoutee a ces deux tables : les rendre lisibles
-- demanderait de decider qui a le droit de lire un compteur de tentatives, ce
-- qui n'est pas l'objet de ce fichier. Elles restent reservees a
-- `service_role`, comme avant.
--
-- Rappel : `anon` n'a pas non plus de `SELECT` sur `profiles`, `messages`,
-- `orders`, `order_items`, `addresses`, `rfqs`, `cart_items`,
-- `ledger_entries`, `stock_items`, `notifications` ni `notification_state`.
-- Leurs politiques sont soit `to authenticated`, soit `to public` mais filtrees
-- par `current_profile_phone()` / `auth.uid()` -- qui valent NULL pour un
-- appelant sans session et ne laissent donc passer aucune ligne. Le droit
-- manquant ne change rien au resultat : ces lectures renvoyaient deja zero
-- ligne.
--
-- ----------------------------------------------------------------------------
-- 1.5. `service_role`
-- ----------------------------------------------------------------------------
-- Le role du backend. Il contourne la RLS par construction, donc la question
-- ne se pose pas ; on lui rend explicitement le droit complet plutot que de
-- le laisser a l'heritage, comme 202609280004 le fait pour `royal_shop`.
grant usage on schema faso_mode to service_role;
grant all privileges on all tables in schema faso_mode to service_role;

-- =============================================================================
-- 2. SEQUENCES
-- =============================================================================
-- Aucune sequence n'est utilisee aujourd'hui dans `faso_mode` : toutes les
-- cles sont soit `text` fournies par l'application, soit `uuid default
-- gen_random_uuid()` (`cart_items.id`, `rfqs.id`,
-- `whatsapp_otp_challenges.id`). Aucun droit n'est donc reoctroye, et la
-- section 4 ferme le cas des tables futures.
revoke all on all sequences in schema faso_mode from anon, authenticated;
grant all privileges on all sequences in schema faso_mode to service_role;

-- =============================================================================
-- 3. FONCTIONS
-- =============================================================================
-- Deux points que le `revoke` sur les tables ne couvre pas.
--
-- Premier point : une fonction herite `EXECUTE` de `PUBLIC` a sa creation. Un
-- `revoke ... from anon` seul ne suffirait donc pas -- `anon` continuerait
-- d'executer la fonction par le droit du groupe `PUBLIC`. C'est pour cela que
-- `public` figure explicitement dans la liste, comme dans 202609290002,
-- 202609290003, 202609290008 et 202609290010.
--
-- Second point : `revoke all on all functions` retire aussi ce que
-- 202609290003 et 202609290004 avaient accorde dans ce schema apres
-- 202609280005. Ces trois fonctions sont donc reoctroyees a l'identique,
-- sinon le tableau de bord « Mes boutiques » (`public.my_mgs_orders()` et
-- `public.my_mgs_stores()`, qui appellent `faso_mode.my_mgs_orders()`) perdrait
-- ses donnees.
revoke all on all functions in schema faso_mode from public, anon, authenticated;

-- Les deux fonctions de lecture d'identite, executees par les politiques RLS
-- elles-memes : sans elles, la RLS ne peut pas s'evaluer. C'est le
-- `permission denied for function is_fasomode` que
-- 20260915000000_public_catalog_reads.sql a deja du corriger une fois cote
-- boutique ; ne pas le rejouer.
grant execute on function faso_mode.is_fasomode() to anon, authenticated, service_role;
grant execute on function faso_mode.current_profile_phone() to anon, authenticated, service_role;

-- Reserve aux administrateurs FASOMODE et aux sessions authentifiees :
-- `src/lib/api/messages.ts:25` l'appelle avec `getSupabase()`, et la session
-- est verifiee deux lignes plus haut (`:21`). `anon` n'a donc aucune raison
-- de l'appeler, et c'est l'anonyme que le `coalesce` de la section 0.5
-- neutralise.
grant execute on function faso_mode.append_fasomode_notice(text, text, jsonb, jsonb)
  to authenticated, service_role;

-- Reserve au backend : seul `orders-upsert` l'appelle
-- (`supabase/functions/orders-upsert/index.ts:420`), en `service_role`.
grant execute on function faso_mode.increment_product_sold(text[], bigint[])
  to service_role;

-- Aucune politique ni aucun code ne l'appelle (section 0.3).
grant execute on function faso_mode.current_user_role() to service_role;

-- Fonctions declencheur. PostgreSQL ne verifie pas `EXECUTE` au
-- declenchement, seulement a la creation du declencheur ; le droit est
--neanmoins pose pour les roles reellement a l'origine de l'ecriture
-- (`service_role` pour la creation de compte, `authenticated` pour un `UPDATE`
-- sur `faso_mode.rfqs`), afin qu'aucun droit implicite ne soit laisse sur la
-- table. `faso_mode.handle_new_user` est de toute facon orpheline depuis
-- 202609290001.
grant execute on function faso_mode.handle_new_user() to authenticated, service_role;
grant execute on function faso_mode.update_rfqs_updated_at() to authenticated, service_role;

-- Reprises de 202609290003_mgs_account_stores.sql, inchangees :
--   * `my_mgs_orders` -- lue par `public.my_mgs_orders()` et
--     `public.my_mgs_stores()`, exposes a `authenticated` (`:206-207`) ;
--   * `mgs_profile_for_phone` -- appelee uniquement par le declencheur
--     `set_order_mgs_account`, donc reservee a `service_role` (`:141-142`).
--     202609290003 avait revoque `public` et `anon` sans retirer
--     `authenticated`, qui avait herite du droit par defaut pose par
--     202609280005:561 ; ce heritage-la n'a aucun appelant, il est retire.
grant execute on function faso_mode.my_mgs_orders() to authenticated, service_role;
grant execute on function faso_mode.mgs_profile_for_phone(text) to service_role;

-- Declencheur `orders_set_mgs_account` sur `faso_mode.orders`
-- (202609290004). Il n'avait jamais ete revoque : il heritait de `EXECUTE`
-- pour `public`, `anon` et `authenticated` via 202609280005:561. Une fonction
-- declencheur ne peut pas etre appelee directement -- PostgreSQL refuse
-- (`trigger functions can only be called as triggers`) -- donc ce droit
-- etait sans usage, et le `revoke` de la section 3 le supprime sans effet.
grant execute on function faso_mode.set_order_mgs_account() to service_role;

grant execute on all functions in schema faso_mode to service_role;

-- =============================================================================
-- 4. DROITS PAR DEFAUT : refermer la porte aux tables et fonctions futures
-- =============================================================================
-- 202609280005:559-561 faisait exactement l'inverse : toute table, toute
-- sequence et toute fonction creee ensuite dans `faso_mode` heritait de
-- `ALL` pour `anon` et `authenticated`. Le trou se reproduisait donc tout
-- seul, sans qu'aucune migration ne soit ecrite -- ce quedemontrent les
-- trois fonctions de 202609290003 et 202609290004.
--
-- `postgres` est le role qui execute les migrations : c'est lui qu'il faut
-- corriger. Meme procedure que 202609290016 pour le deuxieme proprietaire de
-- droits par defaut, `supabase_admin` : l'instruction exige d'en etre membre
-- et echouerait sinon, ce qui bloquerait toute la migration. Le bloc est
-- donc encapsule ; en cas de refus, il se contente d'avertir.
do $$
begin
  execute 'alter default privileges for role supabase_admin in schema faso_mode revoke all on tables from anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema faso_mode revoke all on sequences from anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema faso_mode revoke all on functions from anon, authenticated';
exception
  when insufficient_privilege then
    raise warning 'faso_mode : droits par defaut de supabase_admin non revoques, role non membre. A relancer avec un role superuser.';
  when undefined_object then
    raise warning 'faso_mode : role supabase_admin absent de cette instance, rien a revoquer de ce cote.';
end;
$$;

alter default privileges for role postgres in schema faso_mode
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema faso_mode
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema faso_mode
  revoke all on functions from public, anon, authenticated;

-- `service_role` garde le droit par defaut, comme le pose 202609280004 pour
-- `royal_shop` : c'est le role du backend.
alter default privileges for role postgres in schema faso_mode
  grant all privileges on tables to service_role;
alter default privileges for role postgres in schema faso_mode
  grant all privileges on sequences to service_role;
alter default privileges for role postgres in schema faso_mode
  grant execute on functions to service_role;

-- =============================================================================
-- 5. COMMENTAIRES
-- =============================================================================
comment on function faso_mode.append_fasomode_notice(text, text, jsonb, jsonb) is
  'Receptacle de recitatif ecrit sous l''identite FasoMode (+22654020293). SECURITY DEFINER, donc elle contourne messages_insert_participant : c''est elle, et non la RLS, qui porte la regle d''autorisation. Deux barriers. (1) Le verdict est ramene a false par coalesce() -- sans lui, un appelant sans session obtenait false OR NULL = NULL, et IF NOT NULL ne s''execute pas : la fonction écrivait dans n''importe quelle conversation. (2) EXECUTE n''est pas accorde a anon. Appelants reels : le client authentifie sur SA conversation, et l''administrateur FASOMODE vers la commande d''un client.';

comment on function faso_mode.increment_product_sold(text[], bigint[]) is
  'Alimente products.sold_count par delta atomique au passage d''une commande en statut vendu. SECURITY DEFINER sans test de role : un droit EXECUTE accorde a anon permettrait de falsifier n''importe quel compteur de vente. Garde en tete (service_role, administrateur FASOMODE, ou session directe du proprietaire) et EXECUTE retire a anon et authenticated. Seul appelant : la fonction edge orders-upsert, en service_role.';

comment on function faso_mode.is_fasomode() is
  'Vrai si la personne connectee est administrateur de la plateforme (public.is_platform_admin), administrateur nomme de l''espace faso-mode (public.is_tenant_admin), ou porte le role FASOMODE dans faso_mode.profiles. Appelee par les politiques RLS de faso_mode, donc evaluee en role anon : son droit EXECUTE pour anon est requis. Corps repris de 202609290008_site_admins.sql, seul le search_path change (de ''faso_mode'' a vide).';

comment on function faso_mode.current_profile_phone() is
  'Numero de la personne connectee, lu dans faso_mode.profiles. Appelee par les politiques RLS de faso_mode et par leurs fonctions soeurs : evaluée en role anon sur les lectures publiques, son droit EXECUTE pour anon est requis. SECURITY DEFINER avec search_path vide.';

comment on function faso_mode.set_order_mgs_account() is
  'Declencheur BEFORE INSERT sur faso_mode.orders (202609290004) : rattache la commande a un compte MGS. SECURITY DEFINER avec search_path vide. Fonction declencheur, non appelable directement ; le droit EXECUTE herite de public/anon/authenticated via 202609280005:561 est retire, ce qui ne change rien au comportement.';

comment on function faso_mode.handle_new_user() is
  'Orpheline : 202609290001 a supprime le declencheur faso_mode_on_auth_user_created sur auth.users et l''a remplace par public.handle_new_user(), qui route l''inscription selon le tenant declare. Corps conserve a l''identique, search_path passe a vide, aucun droit EXECUTE pour anon.';

comment on table faso_mode.admin_gate_attempts is
  'Compteur de tentatives et verrouillage (locked_until) de l''administration FasoMode : 5 essais, 15 minutes, lus et ecrits par la seule fonction edge admin-gate en service_role. Aucune politique RLS, donc acces direct deja refuse par defaut-deny -- mais TRUNCATE ne passe pas par la RLS : avant 202609300001, un anonyme pouvait purger la table et remettre a zero tous les verrous. Aucun droit n''est reoctroye a anon ni a authenticated.';

comment on table faso_mode.whatsapp_otp_challenges is
  'Defis OTP WhatsApp (code_hash, attempts, expires_at, consumed_at). Aucune politique RLS : acces direct refuse par defaut-deny, et les fonctions edge auth-whatsapp-* / whatsapp-webhook y accedent en service_role. TRUNCATE ne passant pas par la RLS, un anonyme pouvait purger la table et rejouer un OTP deja consomme. Aucun droit n''est reoctroye a anon ni a authenticated.';

commit;

-- =============================================================================
-- 6. VERIFICATION
-- =============================================================================
-- A executer apres application, dans le SQL Editor de Supabase (ou en `psql`).
-- Toute la section est commentee : elle ne fait rien.
--
-- ----------------------------------------------------------------------------
-- 6.1. Aucune table ne doit rester accessible a `anon` au-dela du `SELECT`
-- ----------------------------------------------------------------------------
-- Attendu : `truncate`, `references` et `trigger` a `f` partout ; `select` a
-- `v` pour products, site_settings et stock_movements, `f` pour les 13 autres ;
-- `insert` et `delete` a `f` partout.
--
-- select c.relname,
--        has_table_privilege('anon', c.oid, 'select')     as anon_select,
--        has_table_privilege('anon', c.oid, 'insert')     as anon_insert,
--        has_table_privilege('anon', c.oid, 'update')     as anon_update,
--        has_table_privilege('anon', c.oid, 'delete')     as anon_delete,
--        has_table_privilege('anon', c.oid, 'truncate')   as anon_truncate,
--        has_table_privilege('anon', c.oid, 'references') as anon_references,
--        has_table_privilege('anon', c.oid, 'trigger')    as anon_trigger
--   from pg_class c
--   join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'faso_mode' and c.relkind = 'r'
--  order by c.relname;
--
-- ----------------------------------------------------------------------------
-- 6.2. Meme tableau pour `authenticated`
-- ----------------------------------------------------------------------------
-- Attendu : `truncate`, `references`, `trigger` a `f` partout.
--
-- select c.relname,
--        has_table_privilege('authenticated', c.oid, 'select')   as sel,
--        has_table_privilege('authenticated', c.oid, 'insert')   as ins,
--        has_table_privilege('authenticated', c.oid, 'update')   as upd,
--        has_table_privilege('authenticated', c.oid, 'delete')   as del,
--        has_table_privilege('authenticated', c.oid, 'truncate') as trunc
--   from pg_class c
--   join pg_namespace n on n.oid = c.relnamespace
--  where n.nspname = 'faso_mode' and c.relkind = 'r'
--  order by c.relname;
--
-- ----------------------------------------------------------------------------
-- 6.3. Le point d'entree RPC a disparu pour l'anonyme
-- ----------------------------------------------------------------------------
-- Attendu : `append_fasomode_notice` a `f` pour anon, `v` pour authenticated
-- et service_role ; `increment_product_sold` a `f` pour anon ET pour
-- authenticated, `v` pour service_role ; `is_fasomode` et
-- `current_profile_phone` a `v` partout ; `set_order_mgs_account` a `f` pour
-- anon et pour authenticated.
--
-- select p.proname,
--        pg_get_function_identity_arguments(p.oid)          as arguments,
--        p.prosecdef                                        as security_definer,
--        p.proconfig                                        as search_path,
--        has_function_privilege('anon', p.oid, 'execute')         as anon_execute,
--        has_function_privilege('authenticated', p.oid, 'execute') as auth_execute,
--        has_function_privilege('service_role', p.oid, 'execute') as service_execute
--   from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'faso_mode'
--  order by p.proname;
--
-- ----------------------------------------------------------------------------
-- 6.4. Plus aucune fonction de `faso_mode` avec un `search_path` non vide
-- ----------------------------------------------------------------------------
-- Attendu : zero ligne.
--
-- select p.proname, p.proconfig
--   from pg_proc p
--   join pg_namespace n on n.oid = p.pronamespace
--  where n.nspname = 'faso_mode'
--    and coalesce(array_to_string(p.proconfig, ' '), '') not like '%search_path=""%'
--    and coalesce(array_to_string(p.proconfig, ' '), '') <> '';
--
-- ----------------------------------------------------------------------------
-- 6.5. La RLS n'a pas ete touchee : 16 tables, 33 politiques
-- ----------------------------------------------------------------------------
-- select count(*) as tables
--   from pg_tables where schemaname = 'faso_mode';
-- select count(*) as politiques
--   from pg_policies where schemaname = 'faso_mode';
--
-- ----------------------------------------------------------------------------
-- 6.6. Test d'exploitation, a repeter APRES application
-- ----------------------------------------------------------------------------
-- Les quatre commandes ci-dessous doivent echouer avec
-- « permission denied for table products » et compagnes. Avant
-- 202609300001, les quatre reussissaient et vidaient le schema.
--
-- set role anon;
-- select set_config('request.jwt.claim.role', 'anon', false);
-- truncate faso_mode.products cascade;   -- doit echouer
-- truncate faso_mode.admin_gate_attempts;-- doit echouer
-- truncate faso_mode.ledger_entries;      -- doit echouer
-- truncate faso_mode.messages;            -- doit echouer
-- reset role;
--
-- Le garde de `append_fasomode_notice` doit maintenant renvoyer `null` (et non
-- plus ecrire). A executer sur une base de recette : la fonction ecrit sinon
-- dans `faso_mode.messages`.
--
-- set role anon;
-- select set_config('request.jwt.claim.role', 'anon', false);
-- select faso_mode.append_fasomode_notice(
--   '+22600000000', 'URGENT', '[["Phishing","cliquez ici"]]'::jsonb, '{}'::jsonb
-- );  -- doit renvoyer NULL ou « permission denied for function »
-- reset role;
--
-- Et le backend doit continuer a fonctionner :
--
-- select set_config('request.jwt.claim.role', 'service_role', false);
-- select faso_mode.increment_product_sold(array['<id-produit-existant>'], array[1]::bigint[]);
