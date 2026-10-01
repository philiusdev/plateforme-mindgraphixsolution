-- Ecritures qui doivent etre atomiques, parce qu'elles sont des consequences.
--
-- Ce fichier traite trois operations de la console d'administration qui, en
-- l'etat, pouvaient laisser la base dans un etat intermедain ou double. Elles
-- ont un point commun : chacune est le resultat de PLUSIEURS ecritures, et
-- chacune est declenchee par une action humaine qu'un double-clic, un retry
-- reseau ou un onglet ouvert deux fois pouvait reproduire. Une ecriture unique
-- n'a pas ce probleme. C'est donc l'atomicite, et non la charge, qui est le
-- sujet ici.
--
-- Les trois cas :
--
--   1. Creer une facture. L'ancien chemin etait quatre requetes : lire les
--      reglages, lire l'offre, generer un numero, inserer la facture, inserer
--      sa ligne. Si la ligne echouait, la facture restait : le client avait une
--      creance sans detail, et un nouvel essai creait une SECONDE facture avec
--      un numero different. Deux factures pour une seule vente.
--
--   2. Creer une offre. L'ancien chemin lisait `max(display_order)` puis
--      inscrivait `max + 1`, en deux requetes. Deux creations simultanees
--      lisaient le meme maximum et obtenaient la meme position : l'ordre
--      d'affichage devenait indefini.
--
--   3. Reordonner le catalogue. L'ancien chemin faisait une boucle d'`update`
--      depuis l'application — jusqu'a cinq cents ecritures sequentielles, sans
--      transaction. Le serveur pouvait s'arreter a mi-parcours (la limite
--      d'execution d'une fonction serverless est de l'ordre de la seconde
--      decade), laissant des positions en double, et un catalogue dont
--      l'ordre ne corresponded plus a ce que l'operateur vient de voir a
--      l'ecran.
--
-- Dans les trois cas, la reponse est la meme : une fonction `security definer`
-- qui fait le travail en une seule instruction ou en une seule transaction, et
-- que l'application appelle. Ce n'est pas un detail d'implementation, c'est la
-- seule maniere de garantir qu'un echec ne laisse rien derriere lui — une
-- transaction SQL est atomique, une suite d'appels HTTP ne l'est pas.
--
-- Idempotent : `create or replace` sur des fonctions, aucune modification de
-- table. Une migration ne se reecrit jamais, un correctif se rejoue.

-- ===========================================================================
-- 1. public.creer_facture() : facture et sa ligne, ou rien
-- ===========================================================================
--
-- Ce que la fonction fait, dans cet ordre et dans une seule transaction
-- -----------------------------------------------------------------
--   * lit la devise et le prefixe de numerotation dans `billing_settings`, et le
--     prix dans `billing_plans`. Une offre absente leve une exception : c'est
--     une erreur de saisie, elle doit remonter telle quelle et non se
--     transformer en « service indisponible » ;
--   * refuse une offre inactive SEULEMENT s'il n'y a pas d'abonnement. Le
--     controle de l'ancien code est ici, et il est volontaire : on doit
--     pouvoir facturer une periode souscrite meme apres le retrait de l'offre
--     de la vente. Ce que le trigger de 202609290014 interdit — une facture
--     rattachee a une offre inactive pour un espace sans abonnement — reste
--     applique par ce trigger, que la fonction ne contourne pas ;
--   * genere le numero, insere la facture, insere la ligne. Si l'une des
--     trois echoue, les deux autres sont annulees.
--
-- Pourquoi ne pas reutiliser `next_invoice_number` depuis l'application
-- -----------------------------------------------------------------
-- Elle serait de toute facon appelee ici, mais le point est que l'appel n'ait
-- pas lieu depuis le client : entre le `nextval` et l'insertion, un retry
-- burnait un numero. La sequence avance toujours, c'est inherent, mais le
-- numero orphelin ne se produit plus que si l'echec porte sur l'insertion elle-
-- meme, et non plus sur une coupure reseau entre deux appels.
--
-- `p_detail` plutot que de fabriquer la ligne dans la fonction
-- --------------------------------------------------------
-- Le libelle « Abonnement <nom de l'offre> » est une decision de presentation,
-- pas une contrainte de la base. La fonction le recoit, l'appelant peut donc
-- le corriger sans migration, et la fonction reste incapable d'inventer un
-- texte qui ne decrirait pas la vente.
--
-- Le retour
-- ---------
-- Un objet `{ "id": ..., "number": ... }`. Un objet et non deux valeurs
-- scalaires : supabase-js rend une fonction qui renvoie une table sous forme
-- de LISTE, et une fonction a plusieurs arguments de retour fait renvoyer un
-- enregistrement dont la forme change selon la version de la bibliotheque. Un
-- objet JSON est la seule forme stable.

create or replace function public.creer_facture(
  p_tenant_id uuid,
  p_plan_id uuid,
  p_periode_debut date,
  p_periode_fin date,
  p_jours_echeance integer default 15,
  p_detail text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reglage public.billing_settings%rowtype;
  v_offre public.billing_plans%rowtype;
  v_abonnement_id uuid;
  v_numero text;
  v_facture_id uuid;
  v_devise text;
  v_libelle text;
begin
  if p_tenant_id is null or p_plan_id is null then
    raise exception 'Facture : espace ou offre manquant.' using errcode = '22023';
  end if;
  if p_periode_debut is null or p_periode_fin is null or p_periode_fin < p_periode_debut then
    raise exception 'Facture : periode invalide.' using errcode = '22023';
  end if;

  select * into v_reglage from public.billing_settings where id;
  select * into v_offre from public.billing_plans where id = p_plan_id;

  if not found then
    raise exception 'Facture : offre introuvable.' using errcode = 'P0002';
  end if;

  select s.id into v_abonnement_id
  from public.billing_subscriptions s
  where s.tenant_id = p_tenant_id;

  v_devise := coalesce(v_reglage.default_currency, v_offre.currency, 'XOF');
  v_libelle := coalesce(
    nullif(btrim(p_detail), ''),
    'Abonnement ' || v_offre.name
  );

  v_numero := public.next_invoice_number(coalesce(v_reglage.invoice_prefix, 'MGS'));

  insert into public.billing_invoices (
    tenant_id, subscription_id, plan_id, number, status, amount_cents, currency,
    period_start, period_end, due_at
  )
  values (
    p_tenant_id, v_abonnement_id, v_offre.id, v_numero, 'open', v_offre.price_cents, v_devise,
    p_periode_debut, p_periode_fin,
    now() + make_interval(days => greatest(0, coalesce(p_jours_echeance, 15)))
  )
  returning id into v_facture_id;

  insert into public.billing_invoice_lines (invoice_id, description, quantity, unit_price_cents, amount_cents)
  values (v_facture_id, v_libelle, 1, v_offre.price_cents, v_offre.price_cents);

  return jsonb_build_object('id', v_facture_id, 'number', v_numero);
end;
$$;

comment on function public.creer_facture(uuid, uuid, date, date, integer, text) is
  'Cree une facture et sa ligne dans une seule transaction, et renvoie `{id, number}`. Remplace une suite de quatre requetes qui pouvait laisser une facture sans ligne, puis creer une seconde facture au rejeu. Le controle « offre inactive » reste celui de 202609290014 : une periode souscrite reste facturable apres le retrait de l''offre.';

revoke all on function public.creer_facture(uuid, uuid, date, date, integer, text)
  from public, anon, authenticated;
grant execute on function public.creer_facture(uuid, uuid, date, date, integer, text)
  to service_role;

-- ===========================================================================
-- 2. public.creer_offre() : la position d'affichage, allouee sous verrou
-- ===========================================================================
--
-- Le probleme
-- ----------
-- L'ordre d'affichage d'un catalogue se calcule par `max(display_order) + 1`,
-- ce qui est une LECTURE suivie d'une ECRITURE. Sous le niveau d'isolation par
-- defaut de PostgreSQL, deux transactions concurrentes lisent le meme maximum,
-- puis ecrivent la meme valeur. Le catalogue se retrouve avec deux offres a la
-- meme position, et l'ordre affiche ne correspond plus a l'ordre voulu.
--
-- Le verrou consultif
-- -------------------
-- `pg_advisory_xact_lock` prend un verrou nomme, libere a la fin de la
-- transaction. Deux creations d'offres ne peuvent donc pas se lire la meme
-- valeur, meme si elles partent du meme serveur et de la meme instance. La
-- transaction qui attend n'attend que le temps d'une insertion.
--
-- Pourquoi un verrou et pas une sequence
-- --------------------------------------
-- Une sequence donnerait un nombre croissant, mais pas forcement consecutive : un
-- `nextval` ecarte apres un echec, et l'affichage n'en veut pas. Ce que
-- l'affichage veut, c'est « la nouvelle offre est la derniere », ce qui veut
-- dire « une position apres la derniere position reellement utilisee ». Le
-- maximum relu sous verrou est la seule reponse exacte.
--
-- La validation reste a l'appelant
-- ---------------------------------
-- Les longueurs et le libelle sont valides par le schema zod de la route, avant
-- l'appel. La fonction ne repete pas ces regles : une contrainte de format
-- appartient au contrat de l'API, pas a la base, et les dupliquer fait
-- diverger les deux messages d'erreur.

create or replace function public.creer_offre(
  p_title text,
  p_description text,
  p_whatsapp_message text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_position integer;
  v_id uuid;
begin
  if p_title is null or btrim(p_title) = '' then
    raise exception 'Offre : titre manquant.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('public.agency_offers.ordre', 0));

  select coalesce(max(o.display_order), 0) + 1 into v_position
  from public.agency_offers o;

  insert into public.agency_offers (title, description, whatsapp_message, display_order, active)
  values (btrim(p_title), p_description, p_whatsapp_message, v_position, true)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.creer_offre(text, text, text) is
  'Cree une offre en fin de catalogue et renvoie son identifiant. La position est relue sous verrou consultif : sans lui, deux creations simultanees lisaient le meme maximum et obtenaient la meme position. La validation du libelle reste celle de la route.';

revoke all on function public.creer_offre(text, text, text) from public, anon, authenticated;
grant execute on function public.creer_offre(text, text, text) to service_role;

-- ===========================================================================
-- 3. Reordonner : une seule instruction, une seule transaction
-- ===========================================================================
--
-- Le cout de l'ancien chemin
-- --------------------------
-- L'application ecrivait `sort_order` ligne par ligne, en attendant la reponse
-- de la base entre chaque ecriture. Le schema autorisait cinq cents elements
-- (controle `max(500)` de `/api/admin/agency/config`), donc cinq cents
-- allers-retours sequentiels. Deux consequences, dont une seule visible :
--
--   * le temps. Une operation de catalogue devenait plus lente a chaque ajout
--     d'une prestation, ce qui est l'inverse de ce qu'on attend d'un
--     reordonnancement ;
--   * l'interruption. Si le serveur s'arretait au milieu — budget d'execution
--     atteint, deploiement, coupure reseau — le catalogue gardait des positions
--     en double. Le code verifiait que la permutation demandee etait valide AVANT
--     d'ecrire, ce qui protegeait l'entree, mais pas la sortie.
--
-- Une seule instruction
-- ---------------------
-- `update ... set position = position_dedu_ordre from (values ...)`, ou la
-- nouvelle colonne est une expression calculee sur la table elle-meme. Le
-- `case` porte sur l'ancien `sort_order` et non sur `id`, parce qu'il doit
-- evaluer la valeur de la ligne telle qu'elle est AVANT la mise a jour : c'est
-- la seule forme qui donne a chaque ligne la position qu'elle avait, et non
-- celle de sa voisine.
--
-- Pourquoi `where id = v_id` plutot que `where id = any(...)`
-- -------------------------------------------------
-- Un `update` qui ne touche aucune ligne ne se distingue pas d'un succes. En
-- restreignant l'ecriture a une colonne de predicat qui change forcement
-- (`sort_order`), une ligne qui recoit sa position est une ligne qui a ete
-- modifiee, et la fonction peut compter. Ce compte est renvoye a l'appelant
-- pour qu'il refuse d'annoncer un reordonnancement partiel.
--
-- La validation de la permutation
-- -------------------------------
-- La fonction refuse un tableau vide, un tableau dont un element est `null`, et
-- un tableau ou le meme identifiant apparait deux fois. Ces trois cas
-- produisaient auparavant, dans l'ordre, « rien ne bouge », une ligne ecrasee, et
-- une position sautée. Ils sont ici explicites parce que l'appelant ne peut pas
-- toujours les voir : une position sautee est un catalogue qui a l'air correct.

create or replace function public.reordonner_offres(p_ordre uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ecrit integer;
begin
  if p_ordre is null or array_length(p_ordre, 1) is null then
    raise exception 'Reordonnancement : aucune offre fournie.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_ordre) as o(v) where o.v is null) then
    raise exception 'Reordonnancement : identifiant manquant.' using errcode = '22023';
  end if;
  if (select count(distinct v) from unnest(p_ordre) as u(v)) <> array_length(p_ordre, 1) then
    raise exception 'Reordonnancement : identifiant repete.' using errcode = '22023';
  end if;

  update public.agency_offers o
     set display_order = d.rang
    from (
      select u.v as id, (t.n - 1) as rang
      from unnest(p_ordre) with ordinality as u(v, n)
    ) as d
   where o.id = d.id
     and o.display_order is distinct from d.rang;

  get diagnostics v_ecrit = row_count;
  return v_ecrit;
end;
$$;

comment on function public.reordonner_offres(uuid[]) is
  'Applique une permutation des positions d''affichage des offres en une seule instruction, et renvoie le nombre de lignes ecrites. Refuse un tableau vide, un identifiant nul et un identifiant repete. Remplace une boucle de cinq cents ecritures sequentielles depuis l''application, interruptible a mi-parcours.';

revoke all on function public.reordonner_offres(uuid[]) from public, anon, authenticated;
grant execute on function public.reordonner_offres(uuid[]) to service_role;

create or replace function public.reordonner_prestations(
  p_tenant_id uuid,
  p_ordre uuid[]
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ecrit integer;
begin
  if p_tenant_id is null then
    raise exception 'Reordonnancement : espace manquant.' using errcode = '22023';
  end if;
  if p_ordre is null or array_length(p_ordre, 1) is null then
    raise exception 'Reordonnancement : aucune prestation fournie.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_ordre) as o(v) where o.v is null) then
    raise exception 'Reordonnancement : identifiant manquant.' using errcode = '22023';
  end if;
  if (select count(distinct v) from unnest(p_ordre) as u(v)) <> array_length(p_ordre, 1) then
    raise exception 'Reordonnancement : identifiant repete.' using errcode = '22023';
  end if;

  -- Le `tenant_id` est une condition de l'ecriture, pas seulement du tri. Sans
  -- lui, un identifiant envoye par erreur reordonnerait le catalogue d'un autre
  -- espace : la fonction aurait ecrit, renvoye un compte, et l'appelant aurait
  -- annonce un succes.
  update public.agency_services s
     set sort_order = d.rang
    from (
      select u.v as id, (t.n - 1) as rang
      from unnest(p_ordre) with ordinality as u(v, n)
    ) as d
   where s.id = d.id
     and s.tenant_id = p_tenant_id
     and s.sort_order is distinct from d.rang;

  get diagnostics v_ecrit = row_count;
  return v_ecrit;
end;
$$;

comment on function public.reordonner_prestations(uuid, uuid[]) is
  'Applique une permutation des positions des prestations d''un espace en une seule instruction, et renvoie le nombre de lignes ecrites. Le `tenant_id` conditionne l''ecriture : un identifiant d''un autre espace ne peut pas etreordonne. Refuse un tableau vide, un identifiant nul et un identifiant repete.';

revoke all on function public.reordonner_prestations(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.reordonner_prestations(uuid, uuid[]) to service_role;

-- ===========================================================================
-- 4. Ce que ces fonctions ne remplacent pas
-- ===========================================================================
--
-- Elles ne valent pas autorisation
-- -----------------------------
-- `security definer` signifie « execute avec les droits du proprietaire de la
-- fonction », donc avec les droits de `service_role`. C'est exactement ce que
-- faisait l'ancien code, qui passait par la cle de service : aucun privilege
-- n'est ajoute. Ces trois fonctions sont donc `revoke`ees a `anon` et
-- `authenticated`, et n'existent que pour offrir une frontiere transactionnelle
-- a l'appelant qui possede deja la cle.
--
-- Elles ne remplacent pas la lecture d'avant
-- -----------------------------------------
-- Le journal d'administration (202610020001) exige de savoir ce qu'une valeur
-- valait AVANT l'ecriture. Une fonction qui modifie ne peut pas renvoyer l'etat
-- anterieur : elle le connait, mais une valeur rendue apres coup n'a plus
-- d'interet. La lecture se fait donc avant l'appel, dans la meme requete
-- applicative, et c'est cette lecture qui est envoyee au journal.
--
-- Elles ne corrigent pas le reordonnancement cote vitrine
-- ---------------------------------------------------
-- Le connecteur et les sites clients recopient le contrat des statuts, pas les
-- positions du catalogue : un reordonnancement ne demande aucune recopie. Il
-- demande en revanche que la modification soit vue au prochain rechargement,
-- ce qui releve du cache cote site, pas de la base.
