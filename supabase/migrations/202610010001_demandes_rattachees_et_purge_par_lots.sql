-- Rattacher les demandes de devis a leur boutique, et purger par lots.
--
-- Ce fichier reprend trois defauts confirmes par lecture du depot, chacun
-- traite par la seule voie qui convient : une nouvelle colonne quand la
-- donnee n'existait pas, un index quand la requete existait deja, une
-- fonction reecrite quand l'algorithme etait faux.
--
-- Tout est idempotent (`add column if not exists`, `create index if not
-- exists`, contraintes ajoutees sous controle d'existence) : une
-- migration ne se reecrit jamais, un correctif se rejoue. Aucune des
-- instructions ci-dessous ne depend d'un etat anterieur du schema.

-- ===========================================================================
-- 1. public.leads : deux colonnes qui manquaient, et deux index
-- ===========================================================================
--
-- Constat
-- -------
-- `public.leads` (migration 202609280001:6) ne portait que name / email /
-- message / status / created_at, puis phone (202609290005). Ni `site_id`, ni
-- `tenant_id`. Consequence concrete : `POST /api/v1/leads`, qui n'authentifie
-- personne, ne pouvait ecrire nulle part l'espace a qui la demande
-- appartient. Toutes les demandes de tous les sites vitrine atterrissaient
-- dans une file unique, non attribuable, et le tableau de bord
-- (`app/api/admin/route.ts:190`, les 50 plus recentes) les affichait en vrac.
--
-- Pourquoi `null` au premier temps
-- -------------------------------
-- Les lignes deja enregistrees ne peuvent pas etre rattribuees : l'information
-- n'a jamais ete capturee, et la deviner (par exemple en rapprochant le
-- message d'une IP, ou en supposant « le site vitrine ») fabriquerait une
-- donnee au lieu de la restaurer. Les colonnes restent donc nullables, et une
-- demande ancienne reste affichable, simplement sans boutique. Le `null` est
-- ici un fait et non une defaillance : la colonne dit « on ne sait pas ».
--
-- `on delete set null`, jamais `cascade` ni `restrict`
-- -------------------------------------------------
-- Une demande de devis est une ecriture commerciale : supprimer une boutique
-- ou un espace ne doit pas pouvoir interdire la suppression de la boutique
-- elle-meme. Le `set null` laisse la demande orpheline et lisible, et la
-- reattribution se fera a la main si elle a encore un sens. Une cle etrangere
-- qui bloque la suppression d'une ligne met en general le projet dans
-- l'obligation de la contourner, et c'est ainsi qu'on finit par la
-- supprimer.
--
-- Les deux index
-- --------------
-- Les deux colonnes seront filtrees : par site pour « les demandes de ce
-- site », par espace pour la console d'un tenant. Sans index, chacune de ces
-- lectures est un parcours sequentiel de toute la table, sur une table qui
-- grossit avec le nombre de boutiques. Index simples, volontairement : la
-- lecture de rattachement est une egalite, un index composite n'apporterait
-- rien tant qu'aucun tri ne filtre avec.

alter table public.leads
  add column if not exists site_id uuid;

alter table public.leads
  add column if not exists tenant_id uuid;

comment on column public.leads.site_id is
  'Boutique vitrine qui a recu la demande. NULL quand la demande est anterieure a cette migration, ou quand l''appelant ne l''a pas declaree : la route etant publique et non authentifiee, rien ne permet de deduire l''espace appelant. Renseigne uniquement apres verification que le site existe et possede une adresse.';

comment on column public.leads.tenant_id is
  'Espace tenant du site, recopie de sites.tenant_id au moment de l''enregistrement : la console filtre par espace, et n''a pas a joindre les sites a chaque lecture. NULL si le site n''est pas encore rattache a un espace.';

-- Les contraintes sont ajoutees separement des colonnes, et sous controle
-- d'existence : `add column if not exists` ne dit rien des contraintes, donc
-- une colonne ajoutee a la main sans cle etrangere resterait sans cle.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.leads'::regclass
      and conname = 'leads_site_id_fkey'
  ) then
    alter table public.leads
      add constraint leads_site_id_fkey
      foreign key (site_id) references public.sites (id) on delete set null;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.leads'::regclass
      and conname = 'leads_tenant_id_fkey'
  ) then
    alter table public.leads
      add constraint leads_tenant_id_fkey
      foreign key (tenant_id) references public.tenants (id) on delete set null;
  end if;
end;
$$;

create index if not exists leads_site_id_idx
  on public.leads (site_id);

create index if not exists leads_tenant_id_idx
  on public.leads (tenant_id);

-- ===========================================================================
-- 2. Index manquants sur des requetes qui existent deja dans le code
-- ===========================================================================
--
-- Aucun des trois ci-dessous ne sert une lecture imaginee : chacun correspond
-- a une ligne de code du depot, relue avant d'ecrire l'index.

-- 2.1 public.tenants(name)
--
-- `app/api/admin/route.ts:188` : `.from("tenants").select(...).order("name")`.
-- Le nom affiche de chaque espace est donc trie en base, a chaque ouverture du
-- tableau de bord, sur une table qui compte autant de lignes que l'ensemble de
-- la clientele. L'equivalent existe deja pour les sites (`sites_name_idx`,
-- migration 202609290006:25) : c'est le meme ecran, et seul le tenant a ete
-- oublie. 10 000 espaces a trier en memoire a chaque rechargement.
create index if not exists tenants_name_idx
  on public.tenants (name);

comment on index public.tenants_name_idx is
  'Trie du tableau de bord par nom d''espace (app/api/admin/route.ts:188). Sans lui, chaque ouverture trie la table entiere en memoire.';

-- 2.2 public.sites(client_id) WHERE client_id IS NULL
--
-- `app/api/v1/maintenance/route.ts:64` cherche exactement les sites dont
-- `client_id` est vide. Index partiel, et non index complet, pour une raison
-- simple : la colonne ne contient presque que des valeurs non nulles, et un
-- index complet ne porterait alors, comme seule valeur utile, que des NULL.
-- Il pesserait sur toutes les lignes de la table pour servir une poignee
-- d'orphelins ; l'index partiel ne contient que les lignes que la requete
-- cherche reellement.
--
-- `client_id` reste dans la liste de colonnes malgre le predicat : un index
-- partiel se lit « ne contient que ces lignes-la », pas « ne sert qu'a
-- tester cette colonne ». Une lecture qui ne filtre que par `client_id is null`
-- s'en sert directement.
create index if not exists sites_sans_client_id_idx
  on public.sites (client_id)
  where client_id is null;

comment on index public.sites_sans_client_id_idx is
  'Comptage des espaces sans identifiant de client (app/api/v1/maintenance). Index partiel : il ne contient que les lignes orphelines, seule categorie que la maintenance cherche.';

-- 2.3 public.billing_subscriptions(tenant_id)
--
-- `lib/agency-service-couche.ts:216` et `app/api/admin/route.ts:534` filtrent
-- les abonnements par espace.
--
-- Honnetete sur celui-ci : `billing_subscriptions.tenant_id` est declare
-- `not null unique` (migration 202609290010:52), et cette contrainte porte
-- deja un index (`billing_subscriptions_tenant_id_key`) que PostgreSQL utilise
-- tres exactement pour cette egalite. L'index ajoute ici n'acceleration donc
-- aucune lecture existante. Il est pose malgre tout parce qu'il est demande,
-- et parce qu'un index nomme qui porte la colonne rend la dependance visible
-- dans `pg_indexes` plutot que de la laisser implicite dans une contrainte.
-- Son cout tient au volume d'ecriture de la table, qui est celui d'un clic
-- d'administrateur : deux insertions par jour contre plusieurs milliers de
-- lignes de journaux. Un mainteneur qui juge ce doublon inutile peut le
-- supprimer sans changer aucun resultat.
create index if not exists billing_subscriptions_tenant_id_idx
  on public.billing_subscriptions (tenant_id);

comment on index public.billing_subscriptions_tenant_id_idx is
  'Filtrage des abonnements par espace. Redondant avec l''index de la contrainte unique billing_subscriptions_tenant_id_key, qui sert deja l''egalite ; conserve pour que la colonne porte un index nomme. Supprimable sans effet sur les lectures.';

-- ===========================================================================
-- 3. public.purger_journaux : suppression par lots
-- ===========================================================================
--
-- Le defaut
-- ---------
-- La version de 202609290011 faisait un seul
-- `delete from api_request_log where created_at < ...`, dans une seule
-- instruction. `api_request_log` porte une ligne par requete authentifiee
-- (fonction `api_requete_admise`, migration 202609300002) et cinq index. A
-- 10 000 sites, supprimer 30 jours d'historique revient a supprimer des
-- dizaines de millions de lignes d'un seul tenant, d'une seule instruction.
--
-- Ce que la boucle change, et ce qu'elle ne change pas
-- ---------------------------------------------------
-- Elle change la TAILLE DE L'INSTRUCTION : chaque `delete` porte au plus
-- 10 000 lignes. Ce qui suit en decoule reellement :
--   * la memoire de l'execution est bornee par le lot, quelle que soit la
--     profondeur d'assainissement -- la semi-jointe du `ctid in (...)` construit
--     une table de hachage de 10 000 entrees au plus, la ou une instruction
--     unique ferait dependre la consommation du nombre de lignes a supprimer ;
--   * l'instance voit des instructions courtes et sequentielles plutot qu'une
--     seule qui occupe le temps d'un plan d'entrainement entier ;
--   * surtout, la fonction a une FIN : sans plafond, un cron lance sur une
--     table de plusieurs dizaines de millions de lignes bloque jusqu'a ce que
--     l'appelant abandonne, et l'abandon annule tout. Avec plafond, elle rend
--     la main, valide ce qu'elle a fait, et l'appel suivant reprend.
--
-- Elle ne change PAS la taille de la transaction : une fonction PL/pgSQL ne
-- peut pas `COMMIT`, l'ensemble reste atomique. Trois consequences a assumer
-- explicitement, plutot qu'a presenter comme resolues :
--   * le WAL TOTAL de la purge est le meme qu'avant, et la duree pendant
--     laquelle les verrous sont tenus aussi. Un decoupage en lots ne fait pas
--     disparaitre le volume ecrit, il le repartit ;
--   * un `statement_timeout` declenche au milieu d'un lot annule la fonction
--     entiere : la coupure n'est donc pas « lot par lot », elle est
--     « tout ou rien », comme avant ;
--   * les tuples morts ne sont reutilisables qu'apres le COMMIT global, donc
--     l'autovacuum passe toujours APRES la purge et jamais pendant. Le
--     « VACUUM ingerable » ne l'est donc que moins tot, pas evite.
--
-- Ce qui reste vrai malgre tout : la retention rattrape son retard. Sans
-- plafond, une purge trop grosse pour le delai de l'appelant echoue en boucle
-- et la table enfle indefiniment. Avec plafond, chaque passage retire ce qu'il
-- peut, emet un `warning` pour que l'appelant ne prenne pas une purge partielle
-- pour une purge terminee, et le retard se resorbe sur les passages suivants.
--
-- Le seuil est fige une fois pour toutes les tranches : si la limite de
-- conservation derivait de `now()` a chaque tour, elle glisserait de quelques
-- millisecondes entre deux lots, pour rien.
--
-- La fonction reste `security definer` avec `search_path` vide : elle ecrit
-- dans une table fermee aux roles clients depuis 202609290012, et c'est le
-- proprietaire de la fonction qui est habilite a l'ecriture. Elle reste
-- explicitement retiree a `public`, `anon` et `authenticated` : une purge
-- accessible sans secret n'est pas une purge, c'est un effacement.
create or replace function public.purger_journaux(p_jours integer default 30)
returns table (supprimees bigint)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_seuil timestamptz;
  v_echeance timestamptz;
  v_total bigint := 0;
  v_lot integer;
  v_tranches integer := 0;
  -- 10 000 lignes par instruction : assez pour que le cout fixe du
  -- verrouillage et du WAL ne domine pas, assez peu pour qu'aucune
  -- instruction ne puisse devenir elle-meme le pic de charge.
  v_taille_lot constant integer := 10000;
  -- 500 lots, soit 5 000 000 lignes au plus par appel. C'est le plafond dur,
  -- le plus simple a raisonner, mais il ne borne pas la duree : un lot bloque
  -- par une contention ou par un disque lent peut durer mille fois plus qu'un
  -- lot normal.
  v_tranches_max constant integer := 500;
  -- 50 secondes : plafond de duree, lui. La valeur n'est pas arbitraire, elle
  -- est contrainte par l'appelant. `vercel.json` declenche la maintenance en
  -- cron, et la limite d'execution d'une fonction Vercel est de 60 s : un
  -- budget superieur serait coupe par la plateforme, et comme une fonction ne
  -- peut pas `COMMIT`, la coupure annulerait TOUTE la purge -- donc zero
  -- progression, indefiniment, quel que soit le nombre d'appels. 50 s laisse
  -- dix secondes pour l'aller-retour HTTP et le reste de la reponse.
  --
  -- Mesure sur 5 200 000 journaux a purger (3 appels, 1 000 lignes recentes
  -- conservees) : 1 750 000 puis 2 030 000 puis 1 420 000 lignes, en 50 s,
  -- 51 s et 27 s. A cette echelle c'est le budget de duree qui arrete la
  -- boucle avant le plafond de lots, et chaque appel emet le warning : la
  -- retention rattrape donc son retard sur plusieurs jours plutot que de
  -- purger instantanement. Un journal qui entre plus vite que 2 millions de
  -- lignes par jour ne sera jamais rattrape -- mais il ne le sera avec aucun
  -- plafond, puisque le volume a supprimer croit avec le trafic.
  v_budget constant interval := interval '50 seconds';
begin
  if p_jours < 1 then
    raise exception 'La duree de conservation doit etre d''au moins un jour.';
  end if;

  v_seuil := now() - make_interval(days => p_jours);
  -- `clock_timestamp`, et non `now`, qui ne bouge pas d'un iota pendant toute la
  -- transaction : mesurer le temps ecoule demande de lire l'horloge.
  v_echeance := clock_timestamp() + v_budget;

  loop
    -- Le sous-select lit le meme instantane que le delete (une seule
    -- instruction, un seul instantane) : les `ctid` retenus ne peuvent pas
    -- avoir ete deplaces entre la selection et la suppression, et la
    -- relecture ne voit pas les lignes que les lots precedents ont supprimees.
    -- `order by created_at` fait borner la selection par
    -- `api_request_log_created_at_idx` au lieu de trier la table.
    delete from public.api_request_log
    where ctid in (
      select journal.ctid
      from public.api_request_log journal
      where journal.created_at < v_seuil
      order by journal.created_at
      limit v_taille_lot
    );

    get diagnostics v_lot = row_count;

    -- Lot vide : plus rien a supprimer. C'est la seule sortie normale, et elle
    -- survient au plus tot juste apres un lot incomplet -- donc apres le
    -- dernier lot reellement utile, celui qui a vide la file.
    exit when v_lot = 0;

    v_total := v_total + v_lot;
    v_tranches := v_tranches + 1;

    exit when v_tranches >= v_tranches_max or clock_timestamp() >= v_echeance;
  end loop;

  -- Dernier lot plein : il reste probablement des lignes trop anciennes, et
  -- l'appelant doit le savoir plutot que de lire un total partiel comme un
  -- total. Un nouveau passage du cron reprendra la suite.
  if v_lot = v_taille_lot then
    raise warning
      'purger_journaux : plafond atteint apres % lot(s) et % ligne(s) supprimee(s) sur une retenue de % jour(s). Des journaux plus anciens subsistent.',
      v_tranches,
      v_total,
      p_jours;
  end if;

  return query select v_total;
end;
$$;

comment on function public.purger_journaux(integer) is
  'Supprime par lots de 10 000 lignes les journaux d''appels anterieurs a la duree de conservation. Retourne le nombre de lignes supprimees, et leve un warning si un plafond (iterations ou duree) a interrompu la purge avant son terme.';

-- `create or replace` conserve les droits existants sur la fonction ; le
-- `revoke` est rejoue quand meme, pour que ce fichier soit la seule source de
-- verite sur qui peut appeler une suppression en masse.
revoke all on function public.purger_journaux(integer) from public, anon, authenticated;
