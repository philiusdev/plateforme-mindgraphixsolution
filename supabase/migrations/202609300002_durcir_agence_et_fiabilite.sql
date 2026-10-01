-- Durcissement de la facturation des demandes, fiabilite des lectures, et
-- limitation de debit atomique.
--
-- Pourquoi ce fichier existe
-- -------------------------
-- Trois problemes distincts, tous anterieurs a cette migration.
--
-- 1. Une prestation couverte par la formule souscrite pouvait etre chiffree.
--
--    `agency_services.billing_plan_id` (migration 202609290017) rattache une
--    prestation a la formule qui la couvre. Une demande creee sur une telle
--    prestation part avec `quoted_price_cents = 0`, et le client lit « Inclus
--    dans votre abonnement ». Rien n'empechait ensuite un agent de la chiffrer :
--    l'ecran ne montrait aucun blocage, et la demande se retrouvait facturee
--    alors qu'on venait d'annoncer qu'elle ne l'etait pas. C'est une promesse
--    non tenue, et elle est invisible cote client jusqu'a la facture.
--
--    `lib/agency-requests.ts` refuse maintenant l'action `chiffrer` dans ce cas,
--    avant toute ecriture. Ce trigger referme le meme trou du bon cote : il
--    protege la base contre un appel direct, un script de reprise, ou une
--    future route qui oublierait la regle applicative. Les deux niveaux sont
--    volontairement redondants : une regle de facturation qui n'existe qu'au
--    bon endroit n'en est pas une.
--
-- 2. Deux lectures usaient un index qui ne corresponded pas a leur filtre.
--
--    La lecture d'espace (`lib/agency-service-couche.ts`) filtre sur
--    `agency_requests.site_id` puis trie sur `created_at`. L'index
--    `agency_requests_site_id_idx` ne porte que `site_id`, donc PostgreSQL
--    devait trier le resultat par `created_at` a chaque appel, pour les 50
--    demandes les plus recentes -- c'est-a-dire a chaque rechargement de
--    l'espace agence.
--
--    Le controle de debit filtrait sur `api_request_log.site_id`. L'index
--    existant, `api_request_log_rate_idx`, commence par `endpoint` puis
--    `request_ip_hash`, colonnes que cette requete ne mentionne pas : il ne
--    pouvait donc pas la servir, et le controle de debit -- execute sur CHAQUE
--    requete authentifiee -- parcourait le journal sequentially. La journal a
--    30 jours de retention (`public.purger_journaux`), donc la table grossit
--    sans borne et le parcours grossit avec elle.
--
-- 3. La limite de 60 requetes par minute n'en etait pas une.
--
--    `lib/site-auth.ts` comptait les appels des 60 dernieres secondes, puis
--    inscrivait le sien -- deux requetes distinctes, donc deux transactions
--    distinctes. Dix requetes simultanees d'une meme boutique lisaient toutes
--    les dix le meme compte et passaient toutes les trois pendant que le
--    compteur en affichait zero. Une limite qu'on franchit en parallele n'est
--    pas une limite, et celle-ci etait justement la seule protection contre une
--    boutique qui boucle sur l'API.
--
-- Ordre d'application : garde-fou de facturation, puis index, puis debit, puis
-- sonde. La sonde vient en dernier parce qu'elle observe l'etat produit par les
-- trois autres.

-- ----------------------------------------------------------------------------
-- 1. Ne pas facturer une prestation que la formule souscrite couvre deja
-- ----------------------------------------------------------------------------
-- Regle unique et stricte, identique a `public.estPrestationCouverte` en
-- TypeScript et a `tenant_has_active_subscription` : la formule souscrite doit
-- etre celle qui porte la prestation.
--
-- Une couverture accordee a n'importe quel abonnement actif perdrait deux fois :
-- un abonne a la formule bas de gamme verrait « inclus » sur une prestation
-- premium qu'il ne paie pas, et la couverture deviendrait unverifiable, donc
-- contestable. C'est pourquoi le test porte sur `plan_id`, et pas seulement sur
-- le fait qu'un abonnement existe.
--
-- Aucune donnee existante n'est corrigee ici. Cette base peut contenir des
-- demandes chiffrees avant que la regle existe ; les remettre a zero
-- automatiquement serait pire que les laisser : cela effacerait un montant sur
-- une facture peut-etre deja emise, sans trace, et le rapport de recette ne
-- pourrait plus dire pourquoi la somme a disparu. La regle vaut pour les
-- ecritures a venir, et le controle applicatif signale les cas anciens a l'agent
-- au lieu de les modifier derriere son dos.
create or replace function public.agency_demande_refuser_facturation_incluse()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_formule  uuid;
  v_couverte boolean;
begin
  -- Rien a verifier si le montant ne change pas, ou s'il ne devient pas payable.
  if new.quoted_price_cents is null or new.quoted_price_cents <= 0 then
    return new;
  end if;
  -- `tg_op` decide, et non `old.quoted_price_cents`.
  --
  -- `OLD` n'a pas de valeur lors d'un INSERT. PostgreSQL le laisse non assigne, et
  -- lire un de ses champs y echoue sur une erreur de type interne plutot que sur
  -- la regle qu'on cherche a appliquer. Le trigger couvre INSERT et UPDATE, donc
  -- la question « le montant a-t-il change ? » n'a de sens que sur un UPDATE.
  if tg_op = 'UPDATE' and new.quoted_price_cents is not distinct from old.quoted_price_cents then
    return new;
  end if;

  if new.service_id is null then
    return new;
  end if;

  select s.billing_plan_id into v_formule
  from public.agency_services s
  where s.id = new.service_id;

  -- Prestation sans formule de rattachement : elle se facture seule, par
  -- definition. Rien a bloquer.
  if v_formule is null then
    return new;
  end if;

  select exists (
    select 1
    from public.billing_subscriptions b
    where b.tenant_id = new.tenant_id
      and b.plan_id = v_formule
      and b.status in ('trialing', 'active')
      and b.current_period_end > now()
  ) into v_couverte;

  if v_couverte then
    raise exception using
      errcode = 'check_violation',
      message = format(
        'Demande %s : la prestation est incluse dans la formule souscrite par cet espace, elle ne peut pas etre chiffree a %s centimes.',
        new.id,
        new.quoted_price_cents
      ),
      hint = 'Verifiez l''abonnement de l''espace avant de facturer cette prestation.';
  end if;

  return new;
end;
$$;

comment on function public.agency_demande_refuser_facturation_incluse() is
  'Bloque la mise a un montant payable d''une demande dont la prestation est couverte par la formule reellement souscrite. Doublure deliberee du controle de lib/agency-requests.ts : la regle protege la base meme si un appel direct, un script de reprise ou une future route contourne l''application. Les lignes deja chiffrees avant cette migration ne sont pas corrigees : un montant paye ne se reecrit pas dans le dos de l''agent.';

revoke all on function public.agency_demande_refuser_facturation_incluse() from public, anon, authenticated;

drop trigger if exists agency_demandes_facturation_incluse on public.agency_requests;
create trigger agency_demandes_facturation_incluse
  before insert or update of quoted_price_cents on public.agency_requests
  for each row execute function public.agency_demande_refuser_facturation_incluse();

comment on trigger agency_demandes_facturation_incluse on public.agency_requests is
  'Refuse qu''une demande incluse dans l''abonnement de son espace revoie un prix. Couvre l''INSERT comme l''UPDATE : une insertion directe dans agency_requests, avec un service_id choisi a la main, passerait sinon par la porte de devant.';

-- ----------------------------------------------------------------------------
-- 2. Index alignes sur les lectures reellement filtrees
-- ----------------------------------------------------------------------------
-- `agency_requests_site_id_idx` (migration 202609290015) ne porte que `site_id`.
-- Il reste utile : il repond au seul filtre d'egalite. Il ne repond pas a la
-- lecture d'espace, qui trie. On ajoute donc le couple, sans retirer l'ancien.
create index if not exists agency_requests_site_creee_idx
  on public.agency_requests (site_id, created_at desc);

comment on index public.agency_requests_site_creee_idx is
  'Couvre la lecture d''espace agence : filtre sur site_id, tri sur created_at decroissant, limite aux plus recentes. Sans lui, chaque rechargement de l''espace triait le resultat en memoire.';

-- `api_request_log_rate_idx` (migration 202609280001) commence par `endpoint`
-- puis `request_ip_hash` : deux colonnes que le controle de debit ne mentionne
-- pas. Il reste pertinent pour une lecture par endpoint et par IP, qui n'existe
-- pas aujourd'hui mais que le journal permet ; on ne le retire donc pas.
-- L'index du controle de debit est ajoute a cote.
create index if not exists api_request_log_site_creee_idx
  on public.api_request_log (site_id, created_at desc);

comment on index public.api_request_log_site_creee_idx is
  'Couvre le controle de debit par boutique : filtre sur site_id, borne sur created_at. Execute sur chaque requete authentifiee, il ne peut pas reposer sur api_request_log_rate_idx, qui commence par des colonnes absentes de cette lecture.';

-- ----------------------------------------------------------------------------
-- 3. Limitation de debit atomique
-- ----------------------------------------------------------------------------
-- Le comptage et l'insertion se font maintenant dans une seule fonction, dans une
-- seule transaction, sous un verrou consultatif.
--
-- `pg_advisory_xact_lock` est un verrou de transaction : il est pris au premier
-- appel et rendu automatiquement a la fin de la transaction, y compris en cas
-- d'echec. Aucune fonction ne peut donc l'oublier, contrairement a un
-- `pg_advisory_lock` explicite qu'il faudrait liberer dans tous les chemins.
--
-- La cle derive de `site_id` par `hashtextextended` : chaque boutique a son
-- verrou, donc le debit d'une boutique nattend pas celui d'une autre. Les
-- requetes d'une meme boutique se serialisent, ce qui est exactement ce qu'il
-- faut -- c'est le compteur de cette boutique qui doit etre coherent.
--
-- Repli a la lecture du compteur si la ligne n'a pas pu etre ecrite : c'est le
-- seul cas ou l'on accepte d'etre approximatif, parce que l'echec est deja
-- signale par `raise warning` et que la limite reste appliquee au strict sens ou
-- elle l'etait. Refuser ici donnerait un 429 a une boutique parfaitement
-- normale pour une panne de disque.
create or replace function public.api_requete_admise(p_site_id uuid, p_endpoint text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_limite constant integer := 60;
  v_fenetre constant integer := 60;
  v_compte integer;
begin
  if p_site_id is null or p_endpoint is null then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_site_id::text, 0));

  select count(*) into v_compte
  from public.api_request_log r
  where r.site_id = p_site_id
    and r.created_at > now() - make_interval(secs => v_fenetre);

  if v_compte >= v_limite then
    return false;
  end if;

  begin
    insert into public.api_request_log (site_id, endpoint, status)
    values (p_site_id, p_endpoint, 202);
  exception
    when others then
      -- Le compte de substituants et le nombre d'arguments doivent se
      -- correspondre exactement : deux `%` pour un seul argument font echouer la
      -- COMPILATION de la fonction entiere, donc le debut du debit, pas seulement
      -- ce `begin`. `RAISE` n'a pas de notation nommee -- son `USING` n'accepte
      -- qu'un jeu d'options fermees (`MESSAGE`, `HINT`, `ERRCODE`...) -- d'ou les
      -- deux arguments positionnels. Le code SQL est joint a la cause parce que
      -- lui seul distingue un disque plein d'une colonne manquante.
      raise warning 'Journal d''appels non ecrit (SQLSTATE % : %), la limite reste appliquee au compte seul.', sqlstate, sqlerrm;
  end;

  return true;
end;
$$;

comment on function public.api_requete_admise(uuid, text) is
  'Vrai si la requete est admise sous la limite de 60 appels par boutique et par minute, et l''inscrit au journal. Comptage et insertion se font dans une seule transaction sous verrou consultatif : avant, deux requetes simultanees lisaient le meme compte et passaient toutes les deux, et la limite n''en etait pas une. Renvoyer false n''inscrit rien, pour ne pas gonfler le journal d''appels refuses.';

revoke all on function public.api_requete_admise(uuid, text) from public, anon, authenticated;
grant execute on function public.api_requete_admise(uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 4. Sonde des privileges dangereux
-- ----------------------------------------------------------------------------
-- La migration 202609290016 a pose, pour `supabase_admin` :
--   alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated;
-- Cette instruction exige d'etre membre du role. Execute avec les droits de
-- migration habituels (`postgres`, qui n'est pas membre de `supabase_admin`),
-- elle echoue -- et le `do $$ … exception when insufficient_privilege then
-- raise warning` l'avale pour ne pas bloquer le deploiement.
--
-- Consequence : la migration peut avoir reussi alors que les droits par defaut
-- n'ont pas ete revoques. Toute table creee ensuite par `supabase_admin`
-- recupere alors `anon=arwdDxtm, authenticated=arwdDxtm`, c'est-a-dire TRUNCATE
-- compris. Et TRUNCATE n'est pas soumis a la RLS : l'absence de politique ne la
-- bloque pas. L'audit de la migration 202609290016 portait sur les tables
-- existantes, et rien ne surveillait les suivantes.
--
-- Cette fonction rend l'etat observable : elle est lue par la sonde
-- `app/api/health/route.ts`, qui la traite comme bloquante. Elle ne corrige
-- rien -- corriger demanderait d'etre membre de `supabase_admin`, donc un role
-- superuser, ce que cette migration n'est pas. Elle rend le defaut visible la
-- ou personne ne le cherchait.
create or replace function public.mgs_privileges_dangereux()
returns table (relation text, role_name text, privileges text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.relname::text,
    rg.rolname::text,
    coalesce(array_to_string(c.relacl, ', '), '(droits par défaut)')::text
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join pg_roles rg
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and rg.rolname in ('anon', 'authenticated')
    -- `has_table_privilege` et non une lecture de `relacl`.
    --
    -- Un ACL s'ecrit `anon=arwdDxtm/postgres`, ou chaque lettre est un
    -- privilege : `a` INSERT, `r` SELECT, `w` UPDATE, `d` DELETE, `D` TRUNCATE,
    -- `x` REFERENCES, `t` TRIGGER, `m` MAINTAIN. Le paquet `arwdDxtm` EST donc
    -- l'ensemble des privileges, TRUNCATE compris, et c'est exactement ce que
    -- Supabase accorde par defaut.
    --
    -- Decoder ces lettres soi-meme est une source d'erreur sans fin : il faut
    -- connaitre la table des abregeviations, savoir qu'une entree peut nommer
    -- un role et un concessionnaire (`rolename=privileges/grantor`), et gerer
    -- l'absence d'entree, qui ne veut pas dire « aucun privilege » mais « les
    -- droits par defaut du role ». Une regex sur ces chaines se trompe en
    -- silence, et se tromper en silence ici veut dire une boutique qui peut
    -- vider une table.
    --
    -- Un seul test suffit : TRUNCATE est le privilege qui echappe a la RLS, et
    -- ALL le contient. Tester TRUNCATE couvre donc les deux cas a la fois, et
    -- `has_table_privilege` interroge l'etat EFFECTIF du role -- heritage
    -- compris, donc aussi les droits venus d'un role dont il est membre.
    -- Les arguments sont des OID, pas des noms : la forme a nom est ambiguë
    -- pour PostgreSQL, qui pourrait prendre `pg_class.relname` pour le role.
    and has_table_privilege(rg.oid, c.oid, 'TRUNCATE')
  order by c.relname, rg.rolname;
$$;

comment on function public.mgs_privileges_dangereux() is
  'Liste les tables du schema public sur lesquelles anon ou authenticated detient reellement TRUNCATE, donc aussi ALL qui le contient. Ces deux privileges echappent a la RLS : une politique absente ou complete ne les bloque pas. Une ligne ici signifie qu''une boutique peut vider une table depuis son JavaScript public. Colonnes : nom de la table, nom du role, et l''ACL brut s''il existe -- « (droits par defaut) » signifie que le role n''a aucune entree propre et tient ses droits de son role parent, ce que l''ACL ne montre pas. Lue par la sonde de sante comme bloquante, parce que la migration 202609290016 n''a pas pu garantir les droits par defaut de supabase_admin sans etre membre de ce role.';

revoke all on function public.mgs_privileges_dangereux() from public, anon, authenticated;
grant execute on function public.mgs_privileges_dangereux() to service_role;
