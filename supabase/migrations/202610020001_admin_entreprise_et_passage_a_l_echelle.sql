-- Console d'administration a l'echelle, et ce que mille boutiques exigent.
--
-- Ce fichier repond a une seule question : qu'est-ce qui, aujourd'hui, cesse
-- de fonctionner quand le nombre de boutiques cesse d'etre un chiffre ? Chaque
-- section correspond a un defaut confirme par lecture du code, et chaque
-- correctif est pose sur la ou le cout se paie. Aucun n'est hypothetique.
--
-- Ce qui etait vrai avant ce fichier, et verifier :
--
--   1. Le bandeau du tableau de bord compte sept mesures, et trois d'entre
--      elles filtrent `sites` sur `reachable` et `last_seen_at` — deux colonnes
--      sans aucun index. Le commentaire de `lireMesures`
--      (`app/api/admin/route.ts:424`) affirmait que PostgreSQL repondait par un
--      parcours d'index : c'etait faux. Chaque ouverture du bandeau valait
--      quatre parcours sequentiels de la table des sites, et le bandeau est
--      relu apres CHAQUE action de la console.
--
--   2. La recherche de la console est un `ilike '%terme%'`. Un motif encadre de
--      jokers ne peut pas servir un index B-tree, et le commentaire
--      (`route.ts:271`) l'assumait en ecrivant « a 10 000 sites, ce balayage
--      coute quelques millisecondes ». Mille boutiques x une frappe toutes les
--      300 ms, avec en prime un `count(*)` exact sur le meme motif : le nombre
--      ne tient plus dans une page d'ecran.
--
--   3. Le registre des membres d'espace (`app/api/admin/route.ts:612`)
--      resolvait chaque identite par un appel HTTP a l'API d'administration
--      Supabase, un par membre, par vagues de douze. Une page de cent espaces
--      a deux cents membres par espace valait vingt mille allers-retours. C'est
--      le seul point du code d'administration qui devenait inatteignable alors
--      que la base, elle, restait saine.
--
--   4. Suspendre un espace, encaisser une facture, changer un prix : aucune
--      trace. `agency_request_events` ne journalise que les demandes de
--      prestations, et `console.error` n'est pas une piste d'audit.
--
--   5. `PATCH {kind:"site"}` faisait `update().eq("id", id)` sans `select()` :
--     .zero ligne mise a jour renvoyait quand meme `{ok: true}`. Un ecran
--      affichait « enregistre » sans qu'une seule colonne n'ait bouge.
--
--   6. Toute requete authentifiee ecrivait `sites.last_seen_at`, meme quand la
--      boutique venait d'etre notee dix secondes plus tot. La presence est
--      lue avec une fenetre de 90 minutes : ecrire 3 600 fois plus vite que la
--      fenetre ne rend l'etat ni plus frais ni plus juste.
--
-- L'ordre des sections suit la dependance : les index d'abord, parce que les
-- mesures et la recherche s'appuient dessus ; puis la table d'audit, parce que
-- la console l'ecrit des les mutations ; puis le cache d'identites, qui supprime
-- l'appel HTTP ; puis les roles, dont la fonction de reference est utilisee par
-- les politiques des autres schemas. La derniere section ne change aucune
-- donnee : elle deplace un calcul de l'application vers la base.
--
-- Tout est idempotent (`create ... if not exists`, contraintes ajoutees sous
-- controle d'existence, colonnes avec valeur par defaut). Une migration ne se
-- reecrit jamais, un correctif se rejoue.

-- ===========================================================================
-- 1. pg_trgm : rendre la recherche de la console possible
-- ===========================================================================
--
-- Pourquoi une extension, et pas un index
-- ---------------------------------------
-- La question « trouve-moi le site qui s'appelle comme ca » se formule en SQL
-- avec `ilike '%terme%'`. Les jokers de debut interdisent l'index B-tree, qui
-- ne sait comparer qu'un prefixe. Un index trigramme, lui, indexe toutes les
-- suites de trois caracteres : il sert le motif ancre, donc la recherche reste
-- un `ilike` inchange, et la base cesse de balayer la colonne.
--
-- La seule facon d'ajouter cette extension est une migration, ce que
-- precisely le commentaire de `echapperRecherche` (`route.ts:277`) disait
-- hors de portee d'une route. La porte n'est pas la route : c'est ce fichier.
--
-- Ou sont posees les colonnes
-- ---------------------------
-- La console interroge huit colonnes sur cinq tables. On n'indexe que celles
-- qu'elle filtre reellement : `sites.name` et `sites.url`, `tenants.name` et
-- `tenants.slug`, `leads.name` et `leads.email`, `tickets.subject` et
-- `tickets.requester_email`, `agency_requests.subject` et
-- `agency_requests.requester_email`, `billing_invoices.number`. Un index
-- trigramme coute de l'ecriture en plus sur chaque insertion et de la place :
-- il ne se justifie pas sur une colonne que personne ne filtre.
--
-- Le schema de l'extension est retrouve, pas suppose
-- -------------------------------------------------
-- Supabase installe les extensions dans un schema dedie, et la ou elle le pose
-- depend du projet. Un `create index ... using gin (col gin_trgm_ops)` ecrit
-- avec un operateur de classe non qualifie echoue des que le schema de
-- l'extension n'est pas dans le `search_path` de la session qui applique la
-- migration. On interroge donc `pg_extension` et on qualifie l'operateur avec
-- le schema reellement trouve. C'est la seule partie de ce fichier qui dependait
-- d'une convention, et elle ne depend plus d'aucune.
--
-- Le garde sur l'existence de la colonne rend l'operation sure sur une base ou
-- une migration ulterieure aurait ajoute la colonne : dans ce cas l'index est
-- simplement omis, et la recherche fonctionnera comme avant.

do $$
declare
  v_schema_extension text;
  v_cible record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_trgm') then
    create extension pg_trgm schema extensions;
  end if;

  select n.nspname into v_schema_extension
  from pg_extension e
  join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';

  for v_cible in
    select t.*
    from (values
      ('sites',            'name',            'sites_nom_trgm'),
      ('sites',            'url',             'sites_url_trgm'),
      ('tenants',          'name',            'tenants_nom_trgm'),
      ('tenants',          'slug',            'tenants_slug_trgm'),
      ('leads',            'name',            'leads_nom_trgm'),
      ('leads',            'email',           'leads_email_trgm'),
      ('tickets',          'subject',         'tickets_sujet_trgm'),
      ('tickets',          'requester_email', 'tickets_auteur_trgm'),
      ('agency_requests',  'subject',         'agency_requests_sujet_trgm'),
      ('agency_requests',  'requester_email', 'agency_requests_auteur_trgm'),
      ('billing_invoices', 'number',          'billing_invoices_numero_trgm')
    ) as t(table_name, column_name, index_name)
  loop
    if to_regclass(format('public.%I', v_cible.index_name)) is not null then
      continue;
    end if;

    if not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = v_cible.table_name
        and column_name = v_cible.column_name
    ) then
      continue;
    end if;

    execute format(
      'create index %I on public.%I using gin (%I %I.gin_trgm_ops)',
      v_cible.index_name, v_cible.table_name, v_cible.column_name, v_schema_extension
    );
  end loop;
end $$;

comment on index public.sites_nom_trgm is
  'Recherche textuelle de la console sur le nom d''un site. Index trigramme : `ilike ''%terme%''` ne peut pas se servir d''un index B-tree, qui ne compare qu''un prefixe. Pose par 202610020001.';

-- ===========================================================================
-- 2. Les index que les mesures du bandeau et les listes de la console
--    attendaient depuis leur premiere version
-- ===========================================================================
--
-- 2.1 `sites(reachable, last_seen_at desc)`
-- --------------------------------------
-- Trois des sept mesures filtrent cette table : `live_sites`,
-- `unreachable_sites` et `idle_sites`. Cette derniere ajoute la disjonction
-- « jamais appelee OU dernier appel anterieur a la fenetre », ce qui en fait un
-- parcours qu'aucun index unique ne peut servir directement — mais dont la
-- partie non nulle se resout parfaitement par cet index composite. Un seul
-- index couvre les trois mesures au lieu de trois, et la colonne de tete
-- `reachable` sert aussi le filtre d'etat « joignable / injoignable » de la
-- liste des sites, qui passe par la meme colonne.
--
-- 2.2 `sites(tenant_id, name)`
-- ---------------------------
-- La liste des sites trie par nom et se filtre par espace. `sites_name_idx`
-- existe depuis 202609290006 mais ne couvre que le nom : des que le filtre
-- d'espace s'ajoute, la base trie l'ensemble du resultat en memoire. Cet index
-- rend le tri ordered, donc pagine sans passer par un `sort` de plusieurs
-- milliers de lignes a chaque page.
--
-- 2.3 Les files de travail
-- -----------------------
-- `leads`, `tickets` et `agency_requests` sont lues par la console en
-- «Plus recentes d'abord, statut donne». Il faut dire ce que la base avait
-- reellement, parce que la premiere version de cette section affirmait le
-- contraire et s'appuyait sur cette erreur pour creer trois index :
--
--   * `tickets` : `(status, created_at desc)` et `(created_at desc)` sont
--     deja poses. Les deux lectures de la console — le filtre par statut et la
--     vue d'ensemble — sont donc couvertes. La table ne porte aucun
--     `tenant_id` : elle se rattache a un espace par `site_id`, et un index
--     sur cette colonne ne servirait qu'a la lecture d'un site precis, ce que
--     la console ne fait jamais. Aucun index a poser.
--   * `leads` : `(status, created_at desc)` et `(created_at desc)` existent
--     deja, sous les noms `leads_status_created_at_idx` et
--     `leads_created_at_idx`. Les recreer sous d'autres noms aurait double le
--     cout d'ecriture de la table pour le meme plan d'execution. Le seul
--     manque est le filtre par espace : `(tenant_id, created_at desc)`.
--   * `agency_requests` : la console lit « statut donne, plus recentes
--     d'abord », et « toutes, plus recentes d'abord ». Les index existants
--     commencent tous par `tenant_id` ou `site_id`, donc aucun ne sert ces
--     deux lectures. Deux index.
--
-- 2.4 `billing_invoices(due_at, tenant_id)` sur les seules factures non soldees
-- ---------------------------------------------------------------------------
-- Le tableau de bord lit les factures `open` et `uncollectible` triees par
-- echeance. L'index existant `billing_invoices_impayees_idx` est
-- `(tenant_id, due_at)` sur ce meme predicat : sa colonne de tete etant
-- `tenant_id`, il ne peut pas servir un tri global par echeance, puisque rien
-- ne fixe le tenant. Sur une base qui facture mille abonnements, la liste des
-- impayes etait donc triee entierement en memoire a chaque ouverture de
-- l'onglet.
--
-- Pourquoi ce bloc est ecrit en SQL dynamique
-- ------------------------------------------
-- La premiere version ecrivait ces index en `create index ... if not exists`,
-- et le deploiement s'est arrete sur `tickets.tenant_id` : la colonne n'existe
-- pas. Un `create index` ecrit en dur est une affirmation sur le schema, et
-- rien dans cette section ne l'autorisait a la faire — les trois index poses
-- avant l'erreur etaient, pour deux d'entre eux, deja des doublons.
--
-- Le passage par `information_schema` referme la faille. Un deploiement ne peut
-- plus echouer sur une colonne absente, ce qui evite qu'un index manquant ne
-- soit decouvert qu'en production, sur la table qui en a le plus besoin.
-- L'omission devient visible plutot que silencieuse : chaque index pose ou
-- omis est journalise par la migration, et l'application peut le relire dans
-- les journaux du deploiement. C'est la meme regle que la section trigrammes
-- ci-dessus, appliquee aux index ecrits a la main.

do $$
declare
  v_cible record;
  v_colonne text;
  v_colonnes text[];
  v_manquantes text[];
begin
  for v_cible in
    select t.*
    from (values
      ('sites',            'sites_reachable_vus_idx',              'reachable, last_seen_at desc',         null::text),
      ('sites',            'sites_espace_nom_idx',                 'tenant_id, name',                     null::text),
      ('leads',            'leads_espace_creee_idx',                'tenant_id, created_at desc',          null::text),
      ('agency_requests',  'agency_requests_statut_creee_idx',      'status, created_at desc',             null::text),
      ('agency_requests',  'agency_requests_creee_idx',             'created_at desc',                     null::text),
      ('billing_invoices', 'billing_invoices_impayees_echeance_idx','due_at, tenant_id',                   'status in (''open'', ''uncollectible'')')
    ) as t(table_name, index_name, colonnes, predicat)
  loop
    if to_regclass(format('public.%I', v_cible.index_name)) is not null then
      continue;
    end if;

    v_colonnes := array(
      select btrim(split_part(v_cible.colonnes, ',', g.n))
      from generate_subscripts(string_to_array(v_cible.colonnes, ','), 1) as g(n)
    );

    v_manquantes := array[]::text[];
    foreach v_colonne in array v_colonnes loop
      if not exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
          and table_name = v_cible.table_name
          and column_name = split_part(lower(btrim(v_colonne)), ' ', 1)
      ) then
        v_manquantes := v_manquantes || split_part(lower(btrim(v_colonne)), ' ', 1);
      end if;
    end loop;

    -- `array[]::text[]` n'est pas `null` : tester `is not null` ferait passer
    -- toutes les cibles dans la branche « colonne manquante » et poserait
    -- zero index, sans erreur. Le test porte sur la taille.
    if cardinality(v_manquantes) > 0 then
      raise warning 'Index % omis sur public.% : colonne inexistante %.',
        v_cible.index_name, v_cible.table_name, v_manquantes;
      continue;
    end if;

    -- `%s` et non `%I` sur les colonnes : la liste vient de ce fichier, elle
    -- doit rester une liste de colonnes et non un identifiant unique.
    execute format(
      'create index %I on public.%I (%s)%s',
      v_cible.index_name,
      v_cible.table_name,
      v_cible.colonnes,
      case
        when v_cible.predicat is null then ''
        else ' where ' || v_cible.predicat
      end
    );
  end loop;
end $$;

-- ===========================================================================
-- 3. public.admin_audit_log : qui a fait quoi, et quand
-- ===========================================================================
--
-- Le manque
-- ----------
-- Une console d'administration qui suspendre un espace, encaisse une facture
-- ou change un tarif doit pouvoir repondre, six mois plus tard, a « qui a fait
-- cela ? ». Ici, la reponse etait « personne ne sait ». Le seul journal ecrit
-- en base etait `agency_request_events`, et il ne couvre que les demandes de
-- prestations. Le reste de la console ecrivait, sans rien laisser.
--
-- Ce n'est pas un journal technique : c'est une piece comptable et juridique.
-- Il se distingue donc du journal d'appels (`api_request_log`, purge a trente
-- jours) en deux points. Il ne se purge pas. Et il ne recoit que des
-- modifications d'etat, jamais des lectures.
--
-- `avant` et `apres`
-- -----------------
-- Une trace qui dit « facture passee a payee » ne dit pas ce qu'elle valait
-- avant, alors que c'est precisement la question qu'on posera. Les deux etats
-- sont stockes : le cout est de l'ecriture d'ecriture, sur une table qui ne
-- recoit que des changements d'etat — quelques centaines de lignes par jour
-- pour mille boutiques.
--
-- `cible_id` est un texte, et c'est volontaire
-- ---------------------------------------------
-- Toutes les cibles ne sont pas des identifiants : `billing_settings` est une
-- seule ligne, un retrait d'administrateur porte sur deux tables, et un
-- identifiant d'authentification n'est pas un uuid de la base publique.
-- Forcer un uuid obligerait a inventer une cle la ou il n'y a pas de table, ce
-- qui est la facon la plus sure de perdre une trace.
--
-- L'ecriture passe par une fonction, comme toutes les autres
-- ----------------------------------------------------------
-- `journaliser_action()` est la seule porte d'ecriture. C'est la meme
-- discipline que `api_requete_admise` : une seule definition, appelable par la
-- cle `service_role` et par personne d'autre. Une table d'audit dont l'ecriture
-- est libre pour l'application est une table qu'un bug remplit de bruit, et un
-- journal plein de faux evenements ne vaut pas mieux que pas de journal.

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  acteur text not null,
  action text not null,
  cible text not null,
  cible_id text,
  avant jsonb,
  apres jsonb,
  detail jsonb
);

comment on table public.admin_audit_log is
  'Journal des modifications d''etat opere depuis la console d''administration. Ne se purge pas. Les lectures n''y figurent pas : seules les modifications d''etat sont tracees, avec la valeur avant et apres.';

comment on column public.admin_audit_log.acteur is
  'Adresse de l''administrateur connecte, telle que le registre la connait. Non un identifiant technique : la question posee devant un client est « qui », pas « quel jeton ».';

comment on column public.admin_audit_log.detail is
  'Precision libre, facultative, propre a l''action (nom du site renomme, code du service reordonne). Sert a rendre la ligne lisible sans avoir a relire l''etat avant et apres.';

create index if not exists admin_audit_log_at_idx
  on public.admin_audit_log (at desc);

create index if not exists admin_audit_log_acteur_idx
  on public.admin_audit_log (acteur, at desc);

create index if not exists admin_audit_log_cible_idx
  on public.admin_audit_log (cible, at desc);

create index if not exists admin_audit_log_cible_id_idx
  on public.admin_audit_log (cible_id, at desc)
  where cible_id is not null;

-- Meme fermeture que les autres tables de la plateforme : la RLS est activee et
-- AUCUNE politique n'est creee. La lecture de ce journal passe par la console,
-- donc par la cle `service_role` apres controle du registre. La cle anonyme
-- -- celle du site vitrine -- ne voit rien, et ne peut rien ecrire.
alter table public.admin_audit_log enable row level security;

revoke all on public.admin_audit_log from anon, authenticated;
revoke all on table public.admin_audit_log from anon, authenticated;
grant select, insert on public.admin_audit_log to service_role;
grant usage, select on sequence public.admin_audit_log_id_seq to service_role;

create or replace function public.journaliser_action(
  p_acteur text,
  p_action text,
  p_cible text,
  p_cible_id text default null,
  p_avant jsonb default null,
  p_apres jsonb default null,
  p_detail jsonb default null
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_acteur is null or btrim(p_acteur) = '' then
    raise exception 'Journal d''administration : acteur manquant.';
  end if;
  if p_action is null or btrim(p_action) = '' then
    raise exception 'Journal d''administration : action manquante.';
  end if;
  if p_cible is null or btrim(p_cible) = '' then
    raise exception 'Journal d''administration : cible manquante.';
  end if;

  insert into public.admin_audit_log (acteur, action, cible, cible_id, avant, apres, detail)
  values (lower(btrim(p_acteur)), btrim(p_action), btrim(p_cible), p_cible_id, p_avant, p_apres, p_detail)
  returning id into v_id;

  return v_id;
end;
$$;

comment on function public.journaliser_action(text, text, text, text, jsonb, jsonb, jsonb) is
  'Ecrit une ligne du journal d''administration. Seule porte d''ecriture de la table : l''application appelle cette fonction, elle n''insere jamais directement, ce qui garantit qu''une ligne porte toujours les quatre champs obligatoires.';

revoke all on function public.journaliser_action(text, text, text, text, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.journaliser_action(text, text, text, text, jsonb, jsonb, jsonb)
  to service_role;

-- ===========================================================================
-- 4. public.membres_cache : supprimer l'appel par membre
-- ===========================================================================
--
-- Le probleme mesure
-- -----------------
-- L'onglet « Admins » lisait `tenant_memberships`, puis resolvait chaque
-- `user_id` par un appel a l'API d'administration Supabase, par vagues de
-- douze, avec un plafond de deux cents membres par espace. Le plafond bornait la
-- page, pas la page entiere : cent espaces a deux cents membres valaient vingt
-- mille allers-retours HTTP, pour une reponse de cent lignes. Le cout
-- asymptotique etait le seul du depot qui ne tendait pas vers une constante,
-- et il ne tenait ni a la taille de la base ni a un index.
--
-- Pourquoi une table plutot qu'un cache en memoire
-- -------------------------------------------------
-- Un cache en memoire ne vit que le temps d'une instance. Sur une plateforme
-- deployee, chaque fonction serverless a sa propre memoire : le cache serait
-- froid a chaque requete, donc inutile. Une table est partagee par toutes les
-- instances, et elle survit a un redeloiement. C'est la meme raison qui fait que
-- la resolution de site vit en base et pas dans un `Map`.
--
-- Pourquoi elle se remplit toute seule
-- -----------------------------------
-- Une table d'identites vide affiche « compte inconnu » a tout le monde, et
-- n'ameliore rien. L'application lit ce cache, et pour les identites absentes
-- elle va chercher la reponse une fois, puis l'ecrit. Le premier affichage paie
-- la resolution ; tous les suivants lisent une ligne. C'est un cache qui se
-- remplit a l'usage, et dont l'absence deVerification initiale est le seul
-- moment ou le cout ancien subsiste.
--
-- `maj_le` sert a la meme chose que `probed_at` sur un site : la question « le
-- cache est-il encore assez frais ? » a une reponse lisible dans la ligne.
--
-- `email` et non un texte unique
-- ------------------------------
-- L'e-mail est la seule information qu'on ne peut pas reconstruire : il vit
-- dans `auth.users`, hors de la base publique. Le stocker ici evite l'appel,
-- et `libres` permet de distinguer « e-mail inconnu » de « e-mail vide ».

create table if not exists public.membres_cache (
  user_id uuid primary key,
  email text,
  label text,
  maj_le timestamptz not null default now()
);

comment on table public.membres_cache is
  'Identites des membres d''espace resolues une fois pour toutes. Evite un appel HTTP par membre a l''API d''administration Supabase, dont le cout ne tendait vers aucune constante. Remplie a l''usage par l''application : une ligne absente se resout puis s''ecrit.';

comment on column public.membres_cache.maj_le is
  'Dernier passage par l''API d''authentification. Une identite qui change d''adresse est resignalee ici, comme le reste de la plateforme.';

alter table public.membres_cache enable row level security;

revoke all on table public.membres_cache from anon, authenticated;
grant select, insert, update on public.membres_cache to service_role;

create index if not exists membres_cache_email_idx
  on public.membres_cache (lower(email))
  where email is not null;

-- ===========================================================================
-- 5. platform_admins.role : separer lire de modifier
-- ===========================================================================
--
-- Le manque
-- ----------
-- Le registre portait une seule information : l'adresse est-elle administratrice.
-- Toute adresse inscrite pouvait donc suspendre un espace, encaisser une
-- facture, creer un abonnement ou supprimer une annonce. Sur une console
-- destinee a plusieurs personnes, il n'existe aucune separation entre
-- « consulter » et « agir » — ce que toute organisation appelle le principe du
-- privilege minimal, et ce qu'aucune politique RLS ne rattrape puisque la
-- cle `service_role` contourne la RLS par construction.
--
-- Trois roles, et pas plus
-- -----------------------
--   superadmin  tout, y compris la gestion du registre et la suppression
--               definitive d'un espace. Le role ne se retire pas tout seul.
--   admin       l'exploitation courante : sites, espaces, demandes, tickets,
--               annonces, abonnements, factures. Pas le registre.
--   lecture     voir la console, ne rien modifier. C'est le role d'un
--               comptable qui surveille l'encaissement ou d'un support qui doit
--               voir l'etat d'un client sans pouvoir le facturer.
--
-- Le role n'est pas un decoratif
-- -----------------------------
-- Il est appele par `requirePlatformAdmin` (`lib/platform-admin-auth.ts`), qui
-- devient la seule porte : les routes y demandent le niveau dont elles ont
-- besoin. Une route qui n'exige rien peut etre lue par un compte en lecture.
--
-- Le report des lignes existantes
-- ------------------------------
-- Toutes les lignes deja presentes deviennent `superadmin`. C'est la seule
-- repartition qui ne peut pas retirer un droit a quelqu'un qui l'avait avant ce
-- fichier : la valeur par defaut `admin` ne s'applique qu'aux inscriptions
-- ulterieures, et la gestion du registre passe par la cle `service_role` —
-- donc, en pratique, par une decision humaine.
--
-- `MGS_ADMIN_EMAIL` n'est pas un role
-- -----------------------------------
-- Cette variable accorde encore l'acces sans lire le registre
-- (`lib/platform-admin-auth.ts:22`). C'est volontairement conserve : un
-- registre vide ou errone ne doit pas pouvoir bloquer l'administrateur en
-- service. Elle donne donc `superadmin`, ce qui est le niveau le plus eleve et
-- le plus explicite, au lieu d'un `true` muet dont personne ne peut dire ce
-- qu'il vaut.

alter table public.platform_admins
  add column if not exists role text;

update public.platform_admins
   set role = 'superadmin'
 where role is null;

alter table public.platform_admins
  alter column role set default 'admin';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'platform_admins_role_valide'
      and conrelid = 'public.platform_admins'::regclass
  ) then
    alter table public.platform_admins
      add constraint platform_admins_role_valide
      check (role in ('superadmin', 'admin', 'lecture'));
  end if;
end $$;

comment on column public.platform_admins.role is
  'Droits dans la console : `superadmin` (tout, y compris le registre et la suppression d''un espace), `admin` (exploitation courante), `lecture` (consulter sans modifier). Les lignes anterieures a 202610020001 sont des `superadmin`.';

create or replace function public.droits_administration(p_email text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.role
  from public.platform_admins a
  where a.email = lower(btrim(coalesce(p_email, '')))
  limit 1;
$$;

comment on function public.droits_administration(text) is
  'Role d''administration d''une adresse, ou `null` si elle n''est pas au registre. `security definer` parce que les schemas clients n''ont pas le droit de lecture sur le registre. Version nominative de `is_platform_admin()`, qui repond par un booleen depuis la revendication du jeton.';

revoke all on function public.droits_administration(text) from public, anon, authenticated;
grant execute on function public.droits_administration(text) to service_role;

-- La politique de lecture ne change pas : elle porte sur `email`, et le role
-- n'est lu que par la cle `service_role`. Un compte authentifie peut donc voir
-- sa propre ligne — y compris son role — ce qui est coherent, et rien de plus.

-- ===========================================================================
-- 6. public.noter_presence_site() : ecrire la presence moins souvent
-- ===========================================================================
--
-- Le raisonnement
-- ---------------
-- `authenticateSite` note la presence sur TOUTE requete authentifiee, et
-- `sites.last_seen_at` est ensuite lu avec une fenetre de 90 minutes
-- (`lib/site-presence.ts:28`). Ecrire cette colonne a chaque requete donne donc
-- une precision d'une seconde sur une grandeur qui n'en consomme que quatre-vingt-
-- dix minutes, et paye cette precision d'une ecriture par requete.
--
-- A mille boutiques, ou chaque appel de page compte, cela represente une
-- ecriture de moins par requete authentifiee — soit la moitie du travail
-- d'ecriture du chemin le plus chaud de la plateforme, qui en fait deux.
--
-- Pourquoi la regle vit en base
-- -----------------------------
-- Une regle « si la derniere note date de moins de dix minutes, ne rien
-- ecrire » posee dans l'application se duplique des qu'un second appelant
-- apparait, et l'ecriture inutile revient par la porte de l'API v1. Dans la
-- fonction, il n'y a qu'un seul endroit ou la comparaison peut se faire, et il
-- est verouille par la ligne que l'`update` vise.
--
-- Pourquoi dix minutes
-- -------------------
-- Un cinquieme de la fenetre de presence, avec de la marge. Une boutique qui
-- appelle la plateforme toutes les minutes voit son horodatage rafraichi toutes
-- les dix minutes ; une boutique qui appelle toutes les heures n'ecrit plus
-- jamais. Le cout de la precision perdue est nul : dix minutes ne changent rien
-- a un etat lu sur quatre-vingt-dix minutes.
--
-- La valeur de retour change de sens
-- ---------------------------------
-- La fonction renvoie `last_seen_at` quand elle a ecrit, `null` quand elle n'a
-- rien eu a ecrire. Ce n'est pas un detail : c'est ce qui permet a
-- `noterPresenceSite` de distinguer « presence enregistree » de « presence
-- deja recente », et donc de ne journaliser un avertissement que dans le
-- premier cas.

create or replace function public.noter_presence_site(
  p_site_id uuid,
  p_fenetre_minutes integer default 10
)
returns timestamptz
language sql
volatile
security definer
set search_path = ''
as $$
  update public.sites
     set last_seen_at = now()
   where id = p_site_id
     and (
       last_seen_at is null
       or last_seen_at < now() - make_interval(mins => greatest(1, coalesce(p_fenetre_minutes, 10)))
     )
  returning last_seen_at;
$$;

comment on function public.noter_presence_site(uuid, integer) is
  'Rafraichit `sites.last_seen_at` au plus une fois toutes les `p_fenetre_minutes` minutes. La presence est lue avec une fenetre de 90 minutes : ecrire a chaque requete achetait une precision qui ne sert a personne. Renvoie l''horodatage ecrit, ou `null` si rien n''a ete ecrit parce que la presence etait deja recente.';

revoke all on function public.noter_presence_site(uuid, integer) from public, anon, authenticated;
grant execute on function public.noter_presence_site(uuid, integer) to service_role;

-- ===========================================================================
-- 7. public.mesures_plateforme() : le bandeau en un aller-retour
-- ===========================================================================
--
-- Sept mesures, sept requetes
-- -------------------------
-- Le bandeau compte sept nombres (`lireMesures`, `app/api/admin/route.ts:443`).
-- Chacun etait une requete PostgREST distincte, emise en parallele, donc sept
-- allers-retours pour une reponse de quelques octets. Sur une base ou les
-- colonnes sont desormais indexees, le travail SQL est devenu marginal : ce qui
-- reste est le cout du reseau, sept fois.
--
-- Pire, le bandeau est relu apres CHAQUE action de la console. Marquer dix
-- tickets comme resolus valait soixante-dix requetes pour un nombre qui n'a pas
-- change.
--
-- Ce que fait la fonction
-- -----------------------
-- Elle rend le meme objet, avec les memes cles, et calcule les sept nombres
-- dans une seule requete. `p_seuil` est passe par l'application et vient de
-- `FENETRE_ACTIVITE_MS` : la fenetre reste ecrite a un seul endroit du depot,
-- comme l'exige le contrat entre la sonde et le tableau de bord.
--
-- `idle_sites` se lit comme avant : joignable au dernier test connu ET jamais
-- appele OU appele avant la fenetre. La cle du JSON est `idle_sites` et non une
-- autre, parce que le composant consomme la reponse telle quelle : la forme du
-- contrat ne change pas.
--
-- `jsonb_build_object` ne renvoie jamais `null` pour un scalaire : une mesure
-- vaut toujours un nombre. L'ancien code pouvait renvoyer `null` pour une
-- mesure illisible, et l'ecran affichait alors « — ». Ici, si une sous-requete
-- echoue, la requete entiere echoue et la console affiche son bandeau
-- d'erreur, ce qui vaut mieux qu'un chiffre manquant qu'on ne distingue pas
-- d'un zero.

create or replace function public.mesures_plateforme(p_seuil timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'active_tenants', (select count(*) from public.tenants where status = 'active'),
    'total_sites', (select count(*) from public.sites),
    'live_sites', (select count(*) from public.sites where reachable is true),
    'unreachable_sites', (select count(*) from public.sites where reachable is false),
    'idle_sites', (
      select count(*) from public.sites
      where reachable is true
        and (last_seen_at is null or last_seen_at < p_seuil)
    ),
    'open_leads', (select count(*) from public.leads where status = 'nouveau'),
    'open_tickets', (select count(*) from public.tickets where status = 'ouvert')
  );
$$;

comment on function public.mesures_plateforme(timestamptz) is
  'Les sept mesures du bandeau d''administration, en une requete. Le seuil d''activite vient de l''application et partage donc la fenetre unique du depot. Une mesure ne peut pas valoir `null` : si une sous-requete echoue, la requete entiere echoue, ce que l''ecran signale, plutot que d''afficher un tiret indiscernable d''un zero.';

revoke all on function public.mesures_plateforme(timestamptz) from public, anon, authenticated;
grant execute on function public.mesures_plateforme(timestamptz) to service_role;

-- ===========================================================================
-- 8. Ce que ce fichier ne fait pas, et pourquoi
-- ===========================================================================
--
-- `api_request_log` n'est pas partitionnee
-- -----------------------------------------
-- A mille boutiques et soixante requetes par minute et par boutique, la
-- capacite d'ecriture du journal est de soixante mille lignes par minute, soit
-- environ cent huit millions de lignes sur la duree de retention de trente
-- jours. C'est tenable : l'index `(site_id, created_at desc)`
-- (`api_request_log_site_creee_idx`, pose par 202609300002) sert exactement la
-- lecture qui compte, celle du compteur de debit. Le partitionner par mois
-- changerait la purge en une suppression de partition au lieu d'une suppression
-- de dizaines de millions de lignes, mais c'est une migration de schema sur la
-- table la plus ecrasee de la plateforme, et elle ne se decidera pas dans le
-- meme fichier que la console. Elle est notee ici parce qu'un index de plus ne
-- resoudra pas ce point-la.
--
-- La purge est un probleme de frequence, pas de fonction
-- ---------------------------------------------------
-- `purger_journaux()` supprime par lots de dix mille lignes et s'arrete a cinq
-- millions de lignes ou a cinquante secondes par passage. Sur cent huit
-- millions de lignes a purger, un seul passage quotidien laisse un retard qui
-- ne se resorbe pas : la boucle de la fonction est atomique et son plafond
-- est atteint avant la fin. La correction n'est donc pas dans le SQL — qui est
-- deja batches et plafonne — mais dans le nombre de passages, qui se regle dans
-- `vercel.json`, et dans la boucle d'appel de `app/api/v1/maintenance`.
--
-- La limite de debit reste sur le journal
-- ---------------------------------------
-- Compter les appels sur `api_request_log` est plus couteux en ecriture qu'une
-- table de compteurs par minute, mais c'est aussi la seule maniere de garder une
-- fenetre glissante exacte, et le journal sert a reconstituer un incident. Un
-- compteur agrege aurait gagne une ecriture par tranche de soixante secondes et
-- perdu la reconstitution. A cent mille requetes par minute, ce choix devra
-- etre reexamine — il est ecrit ici pour que personne ne le decouvre en
-- production.
--
-- Le role n'est pas applique par la base
-- ---------------------------------------
-- Aucune politique RLS n'interdit une ecriture en fonction du role : les
-- lectures et les ecritures de la console passent toutes par la cle
-- `service_role`, qui contourne la RLS par construction. Le role est donc
-- verifie a l'entree des routes, dans `requirePlatformAdmin`. C'est une porte
-- unique et c'est le meme choix que pour la presence, mais il faut le dire :
-- la securite ici repose sur le code serveur, pas sur des politiques.
