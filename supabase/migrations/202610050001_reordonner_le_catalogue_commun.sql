-- Reordonner le catalogue des prestations, y compris quand il est commun.
--
-- Le trou que ce fichier comble
-- ----------------------------
-- `public.reordonner_prestations` (migration 202610020002) ecrivait avec
--
--     and s.tenant_id = p_tenant_id
--
-- et refusait des outset `p_tenant_id is null`. La colonne est nullable depuis
-- 202609290017, et `NULL` y signifie « prestation proposee a tous les espaces ».
-- C'est le CAS GENERAL : l'agence est une seule, son catalogue est commun, et
-- `NULL` est la valeur que la migration d'origine donne a toute prestation
-- creee sans espace reserve.
--
-- Deux consequences, et aucune n'etait un choix :
--
--   1. `NULL = NULL` vaut `NULL`, pas vrai. Meme en passant outre le refus
--      d'entree, la ligne commune n'aurait jamais ete ecrite. La condition
--      d'ecriture etait donc structurellement incapable de toucher la cible
--      principale du catalogue.
--   2. Un catalogue qui melange prestations communes et reservations n'etait
--      pas reordonnable du tout, alors que les boutons « Monter » et
--      « Descendre » restaient affiches sur chaque fiche.
--
-- Consequence cote console : les boutons de reordonnancement repondaient 409
-- sur le catalogue par defaut de toute agence neuve. L'ordre d'affichage du
-- catalogue — celui que les quatre sites clients montrent — n'etait donc pas
-- administrable sans ecrire du SQL.
--
-- Ce que la fonction devient
-- -------------------------
-- `p_tenant_id` designe un PERIMETRE, pas une ligne :
--
--   - `NULL`                 le perimetre « commun a tous les espaces » ;
--   - un `tenant_id`          le perimetre de cet espace-la.
--
-- L'appartenance au perimetre est comparee avec `is not distinct from`, qui
-- traite `NULL` comme une valeur egale a elle-meme, et elle est verifiee AVANT
-- l'ecriture sur chaque identifiant fourni. C'est la regle que la version
-- precedente ne pouvait pas appliquer : sa condition d'ecriture filtrait les
-- lignes ecrites, donc une permutation contenant un identifiant d'un autre
-- espace etait silencieusement acceptee, renvoyait un compte partiel, et
-- l'appelant annoncait un succes. Ici la verification porte sur l'ENTREE,
-- donc elle refuse au lieu d'ecrire moins que demande. Elle remplace
-- favorablement le garde-fou perdu : le perimetre nul n'est plus le cas ou
-- rien n'est ecrit.
--
-- Pourquoi les positions sont desormais un argument
-- --------------------------------------------------
-- `sort_order` est une position GLOBALE : le catalogue est trie par
-- `sort_order, code`, et deux prestations d'espaces differents se suivent dans
-- le meme ordre. La fonction ne pouvait donc pas deduire la position du rang de
-- l'identifiant dans `p_ordre` : decouper une permutation par perimetre et
-- renumeroter chaque part donnerait a la deuxieme prestation d'une reservation
-- la place 1 au lieu de sa place reelle, et le catalogue sortirait de nouveau
-- desordonne.
--
-- `p_positions` porte donc la position d'affichage telle qu'elle existe dans le
-- catalogue ENTIER, en base zero. Les deux tableaux sont de meme longueur et
-- d'index correspondant, ce que la fonction verifie : c'est le seul endroit ou
-- la correspondance peut etre rompue, et un `zip` errone ecrirait n'importe
-- quelle position sur n'importe quelle prestation.
--
-- Le contrat est donc : un appel par perimetre, chaque appel atomique, et les
-- positions toujours globales. `app/api/admin/agency/config` decoupe la
-- permutation, verifie le compte de lignes ecrites contre le nombre de lignes
-- dont la position changeait reellement, et nomme le perimetre lorsqu'un
-- appel echoue apres qu'un autre a reussi.
--
-- Idempotence
-- -----------
-- `drop function if exists` porte sur l'ancienne signature a deux arguments
-- pour qu'il ne reste pas deux fonctions de meme nom : une surcharge
-- empecherait PostgREST de choisir, et legerait d'une porte qui n'ecrit plus
-- rien. `create index if not exists` pour l'index. Reappliquer le fichier
-- refait les deux, sans dupliquer ni fonction ni index.

create index if not exists agency_services_tenant_id_idx
  on public.agency_services (tenant_id);

comment on index public.agency_services_tenant_id_idx is
  'Retrouve les prestations d''un espace, et borne le perimetre ecrit par public.reordonner_prestations. La valeur la plus frequente de `tenant_id` reste NULL, car l''agence est commune : l''index sert donc aussi le tri du catalogue et le controle du perimetre, pas seulement les reservations.';

drop function if exists public.reordonner_prestations(uuid, uuid[]);

create or replace function public.reordonner_prestations(
  p_tenant_id uuid,
  p_ordre uuid[],
  p_positions integer[]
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
  -- Le perimetre est desormais un argument du contrat, pas une ligne de la
  -- table : `NULL` est une valeur attendue, et ne se confond plus avec un
  -- appel sans argument.
  if p_ordre is null or array_length(p_ordre, 1) is null then
    raise exception 'Reordonnancement : aucune prestation fournie.' using errcode = '22023';
  end if;
  if p_positions is null or array_length(p_positions, 1) is distinct from array_length(p_ordre, 1) then
    raise exception 'Reordonnancement : positions incoherentes avec les prestations fournies.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_ordre) as o(v) where o.v is null) then
    raise exception 'Reordonnancement : identifiant manquant.' using errcode = '22023';
  end if;
  if (select count(distinct v) from unnest(p_ordre) as u(v)) <> array_length(p_ordre, 1) then
    raise exception 'Reordonnancement : identifiant repete.' using errcode = '22023';
  end if;
  -- Deux prestations a la meme place ne sont pas une permutation : le tri
  -- `sort_order, code` les departage alors par code, donc l'ordre voulu par
  -- l'ecran ne serait pas celui de la base, et personne ne verrait pourquoi.
  if (select count(distinct p) from unnest(p_positions) as u(p)) <> array_length(p_positions, 1) then
    raise exception 'Reordonnancement : position repetee.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_positions) as u(p) where u.p is null or u.p < 0) then
    raise exception 'Reordonnancement : position invalide.' using errcode = '22023';
  end if;

  -- Chaque identifiant doit appartenir au perimetre demande. La version
  -- precedente testait cette condition au moment de l'ecriture : un identifiant
  -- etranger etait ignore, donc la fonction renvoyait un compte partiel et
  -- l'appelant croyait avoir enregistre l'ordre. Ici l'ecriture n'a pas lieu
  -- du tout, et le refus nomme la cause.
  if exists (
    select 1
    from unnest(p_ordre) as o(v)
    where not exists (
      select 1
      from public.agency_services s
      where s.id = o.v
        and s.tenant_id is not distinct from p_tenant_id
    )
  ) then
    raise exception 'Reordonnancement : prestation absente du catalogue de cet espace.' using errcode = '22023';
  end if;

  -- `with ordinality` sur les DEUX tableaux : c'est lui qui garantit
  -- l'index correspondant entre un identifiant et sa position. Deux tableaux
  -- zippes a la main le feraient aussi, mais ici la correspondance ne peut pas
  -- dependre de l'ordre de deux lectures independantes.
  update public.agency_services s
     set sort_order = d.position
    from (
      select u.v as id, u.p as position
      from unnest(p_ordre, p_positions) with ordinality as u(v, p, n)
    ) as d
   where s.id = d.id
     and s.tenant_id is not distinct from p_tenant_id
     and s.sort_order is distinct from d.position;

  get diagnostics v_ecrit = row_count;
  return v_ecrit;
end;
$$;

comment on function public.reordonner_prestations(uuid, uuid[], integer[]) is
  'Applique une permutation des positions d''affichage des prestations d''UN perimetre en une seule instruction, et renvoie le nombre de lignes ecrites. Le perimetre est `tenant_id IS NULL` pour le catalogue commun a tous les espaces — le cas general — et l''espace nomme sinon. `p_positions` porte la position GLOBALE de chaque prestation dans le catalogue entier, en base zero : `sort_order` est partage par tous les perimetres, donc la position ne peut pas se deduire du rang dans le tableau. Un identifiant qui n''appartient pas au perimetre est refuse, alors qu''il etait jusqu''ici silencieusement ignore.';

revoke all on function public.reordonner_prestations(uuid, uuid[], integer[])
  from public, anon, authenticated;
grant execute on function public.reordonner_prestations(uuid, uuid[], integer[])
  to service_role;
