-- Fiabiliser le moteur de renouvellement : l'acces des espaces, les formules
-- gratuites, et les compteurs que le passage annonce.
--
-- Ce que le premier passage faisait, et ce qu'il produisait
-- -------------------------------------------------------
-- La tache planifiee n'a jamais tourne en production — `CRON_SECRET` n'etait
-- pas configure sur le deploiement, donc `/api/v1/billing/renouvellement`
-- repondait 401 avant d'appeler la fonction. Les defauts ci-dessous ont donc
-- ete trouves en executant la chaine de migrations sur une base de recette,
-- puis en appellant `public.renew_subscriptions()` sur sept espaces echus. Les
-- chiffres des trois premieres sections sont ceux de ce passage, pas une
-- deduction : ils disent ce que le moteur faisait, pas ce qu'il aurait fait.
--
-- 1. Chaque renouvellement coupait l'acces de l'espace qui venait de payer
--
-- Le teste de dette comptait `status in ('open', 'uncollectible')` — donc la
-- facture que le passage venait d'emetre, echue dans quinze jours. Sur sept
-- abonnements echus : six factures emises, six `past_due`, `passes_en_retard`
-- a 6, et `tenant_has_active_subscription()` faux pour les six. Autrement dit :
-- un client qui rule son abonnement se voyait couper son site le jour du
-- renouvellement, avant meme d'avoir eu l'occasion de payer la facture qu'on
-- lui venait d'envoyer. Le meme statut bloque aussi
-- `agency_demande_refuser_facturation_incluse()` : l'agent ne pouvait meme plus
-- chiffrer une prestation incluse.
--
-- C'est exactement l'inverse de ce que le fichier d'origine annoncait dans son
-- propre en-tete : « Sa periode reste valide et son acces reste ouvert jusqu'a
-- sa fin […] la seule maniere de laisser un delai de reglement apres avoir emis
-- une facture. » Aucun delai n'existait : il etait de zero seconde.
--
-- 2. Une formule gratuite emettait une facture de 0
--
-- `public.creer_facture()` prend le montant sur la formule. Une formule a
-- `price_cents = 0` produisait donc une facture `open` de 0 centime, qu'aucun
-- prestataire ne peut encaisser : elle restait ouverte pour toujours, comptait
-- comme impayee partout, et son espace se retrouvait `past_due` a chaque
-- passage. `public.demarrer_abonnement()` (202610030002) teste deja
-- `price_cents = 0` avant d'emettre quoi que ce soit : le renouvellement etait
-- la seule voie qui l'ignorait.
--
-- 3. Le passage annoncait des renouvellements qu'il n'avait pas faits
--
-- `v_renouveles` et `v_reprises` etaient incrementes avant l'appel a
-- `creer_facture()`. Une emission qui echoue est annulee par le bloc
-- d'exception — la ligne ne bouge pas, la facture n'existe pas — mais une
-- variable PL/pgSQL n'est pas annulee par ce rollback. Sur un espace dont
-- l'emission echouait : `refuses` a 1, la periode intacte, aucune facture, et
-- pourtant `renouveles` a 1. Le retour du passage, et la ligne de journal qui
-- l'accompagne, annoncaient un travail que la base n'avait pas fait.
--
-- La regle unique : qu'est-ce qu'une facture impayee
-- --------------------------------------------------
-- Deux questions, deux effets opposes, une seule reponse a chercher. Le
-- renouvellement posait `past_due` — couper l'acces — des qu'une facture
-- `open` existait ; le declencheur de reactivation rendait `active` — le
-- rendre — seulement des qu'aucune facture `open` ne restait. Entre les deux,
-- une facture ouverte echue dans quinze jours suffisait a faire les deux
-- reponses a la fois : un client qui venait de payer sa dette de la veille
-- restait sans acces, parce que la facture du mois suivant, celle-la meme que
-- le renouvellement venait de lui accorder quinze jours, empechait le
-- declencheur de le re-admettre. Deux testes, une regle, et deux verites
-- incompatibles. Ils sont donc remplaces par une porte unique.
--
-- `public.tenant_a_facture_impayee()` est la porte unique. Elle dit : une
-- facture de 0 n'est pas une creance, une facture `open` n'est en retard
-- qu'a partir de son echeance, et une facture `uncollectible` l'est toujours.
-- Une facture ouverte sans echeance ne prouve aucun retard et ne bloque donc
-- rien : c'est le choix qui rend au client le doute, plutot que de lui couper
-- son site.
--
-- `public.demarrer_abonnement()` garde volontairement son propre test, plus
-- strict : il ne demande pas « le client est-il en retard ? », il demande «
-- peut-on repartir sur un nouvel abonnement ? », et une facture ouverte, meme
-- echue dans quinze jours, ne doit pas disparaitre derriere un abonnement neuf.
-- Ce sont deux questions, pas deux versions de la meme.
--
-- Ce que cette migration ne fait pas
-- ----------------------------------
-- Elle ne touche aucune donnee existante. Une facture de 0 ou une facture
-- echue laissee ouverte par un passage anterieur reste telle quelle : la
-- regle vaut pour les ecritures a venir, et l'agent voit les cas anciens sur
-- l'ecran de facturation plutot que de voir ses montants reecrits derriere son
-- dos. Aucun passage n'a tourne en production avant cette migration, donc la
-- base commune n'en contient aucune ; le code, lui, s'en tient a la regle
-- quoi qu'il arrive.
--
-- Idempotence : uniquement des `create or replace function` et des
-- `comment on function`. Aucune colonne, aucune table, aucune donnee. Rejouer ce
-- fichier sur une base a jour ne change rien.

-- La porte unique de la dette
-- ---------------------------
-- `stable` et non `volatile` : elle lit, elle n'ecrit pas, et le planificateur
-- a le droit de l'inliner dans une requete de garde comme dans le passage.
-- `security definer` avec `search_path = ''` parce qu'elle est appelee par le
-- declencheur, qui s'execute avec les droits de l'utilisateur qui ecrit la
-- facture — et parce qu'un client ne doit pas pouvoir s'en servir pour
-- enumerer les factures d'un autre espace : elle ne prend qu'un `tenant_id` et
-- ne renvoie qu'un booleen.
create or replace function public.tenant_a_facture_impayee(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_tenant_id is not null and exists (
    select 1
      from public.billing_invoices i
     where i.tenant_id = p_tenant_id
       -- Une facture de 0 n'est pas une creance : elle ne peut pas etre
       -- reglee, donc la compter comme impayee condamnerait l'espace a jamais.
       and i.amount_cents > 0
       and (
         i.status = 'uncollectible'
         or (i.status = 'open' and i.due_at is not null and i.due_at <= now())
       )
  );
$$;

comment on function public.tenant_a_facture_impayee(uuid) is
  'Vrai si l''espace porte une creance reelle et non soldee : une facture `uncollectible`, ou une facture `open` dont l''echeance est passee et passee depuis. Une facture de 0 n''est pas une creance, et une facture `open` dont l''echeance n''est pas encore venue n''est pas un retard. Porte unique, utilisee par le renouvellement et par le declencheur de reactivation, dont les reponses doivent tomber daccord.';

revoke all on function public.tenant_a_facture_impayee(uuid) from public, anon, authenticated;
grant execute on function public.tenant_a_facture_impayee(uuid) to service_role;

-- Le moteur de renouvellement
-- ---------------------------
-- Trois corrections sur la fonction de 202610030001, sans toucher a son
-- verrou consultif, a sa selection, a son bloc d'exception ni a sa reprise des
-- factures deja emises pour la periode : ce qui rendait le passage idempotent
-- fonctionne et n'a pas ete reecrit.
create or replace function public.renew_subscriptions(p_jours_echeance integer default 15)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ligne record;
  v_copie public.billing_subscriptions%rowtype;
  v_facture jsonb;
  v_debut date;
  v_fin date;
  v_periode interval;
  v_deja_facture boolean;
  v_a_facturer boolean;
  v_eches integer := 0;
  v_renouveles integer := 0;
  v_factures integer := 0;
  v_resilies integer := 0;
  v_retard integer := 0;
  v_reprises integer := 0;
  v_conflits integer := 0;
  v_refuses integer := 0;
  v_numeros jsonb := '[]'::jsonb;
begin
  if p_jours_echeance is null or p_jours_echeance < 0 then
    raise exception 'Renouvellement : nombre de jours avant echeance invalide.' using errcode = '22023';
  end if;

  -- Un seul passage a la fois, sur toute la plateforme.
  perform pg_advisory_xact_lock(hashtextextended('public.billing_subscriptions.renouvellement', 0));

  -- La selection ne verrouille rien : chaque ligne est relue sous `for update`
  -- dans le corps de la boucle, ou elle est traitee comme un bloc. Verrouiller
  -- ici, avant le bloc, echouerait sur le rollback d'un bloc d'exception.
  for v_ligne in
    select s.id,
           s.tenant_id,
           s.plan_id,
           s.status,
           s.cancel_at_period_end,
           s.current_period_end,
           p.billing_interval,
           p.price_cents
      from public.billing_subscriptions s
      join public.billing_plans p on p.id = s.plan_id
     where s.status in ('trialing', 'active', 'past_due')
       and s.current_period_end <= now()
     order by s.current_period_end, s.id
  loop
    v_eches := v_eches + 1;

    begin
      select * into v_copie
        from public.billing_subscriptions
       where id = v_ligne.id
         for update;

      -- La ligne a disparu, ou elle a change entre la selection et le verrou :
      -- dans les deux cas, ce n'est pas cette fonction qui a decide de cet
      -- abonnement, et elle ne doit pas l'ecraser.
      if not found
         or v_copie.status is distinct from v_ligne.status
         or v_copie.current_period_end is distinct from v_ligne.current_period_end then
        v_conflits := v_conflits + 1;
        continue;
      end if;

      -- Resiliation demandee avant l'echeance : la periode en cours est payee,
      -- rien n'est a facturer au-dela. `canceled_at` garde la date du premier
      -- appel : une tache rejouee ne doit pas deplacer une date de gestion.
      if v_copie.cancel_at_period_end then
        update public.billing_subscriptions
           set status = 'canceled',
               canceled_at = coalesce(canceled_at, now())
         where id = v_copie.id;

        v_resilies := v_resilies + 1;
        continue;
      end if;

      -- `interval '1 month'` et non trente jours : un abonnement mensuel doit
      -- tomber le meme jour du mois suivant. Fevrier et les mois de trente
      -- jours sont handled par PostgreSQL, qui recale sur le dernier jour du
      -- mois quand le jour cible n'existe pas.
      v_periode := case
        when v_ligne.billing_interval = 'year' then interval '1 year'
        else interval '1 month'
      end;
      v_debut := (v_copie.current_period_end at time zone 'UTC')::date;
      v_fin := ((v_copie.current_period_end + v_periode) at time zone 'UTC')::date;

      -- La periode avance et la facture est emise dans le meme bloc. Si la
      -- facture echoue, la periode ne bouge pas : l'abonnement reste
      -- echu, donc il sera repris au passage suivant, et il compte dans
      -- `refuses` tant que la cause n'est pas corrigee.
      update public.billing_subscriptions
         set status = 'active',
             current_period_start = current_period_end,
             current_period_end = current_period_end + v_periode
       where id = v_copie.id;

      -- Une facture ne porte qu'une fois par periode. Le test porte sur la
      -- periode, pas sur le numero : c'est la periode qui identifie la vente,
      -- le numero pouvant changer a chaque avancement de la sequence.
      select exists (
        select 1
        from public.billing_invoices i
        where i.subscription_id = v_copie.id
          and i.period_start = v_debut
          and i.period_end = v_fin
          and i.status <> 'void'
      ) into v_deja_facture;

      -- Une formule gratuite ne se facture pas. La periode avance quand meme :
      -- c'est la formule qui dit la duree, pas la facture. Emettre une facture
      -- de 0 produirait une creance impossible a regler, donc une facture
      -- `open` indefiniment, qui ferait passer l'espace en `past_due` a chaque
      -- passage et bloquerait toute resouscription.
      v_a_facturer := coalesce(v_ligne.price_cents, 0) > 0;

      if v_a_facturer and not v_deja_facture then
        v_facture := public.creer_facture(
          v_copie.tenant_id,
          v_copie.plan_id,
          v_debut,
          v_fin,
          p_jours_echeance,
          null
        );

        v_factures := v_factures + 1;
        if jsonb_array_length(v_numeros) < 50 then
          v_numeros := v_numeros || jsonb_build_array(v_facture ->> 'number');
        end if;
      end if;

      -- Les compteurs sont incrementes ici, apres l'emission : une variable
      -- PL/pgSQL n'est pas annulee par le rollback du bloc d'exception qui
      -- l'entoure, alors que l'ecriture de la ligne, elle, l'est. Compter
      -- avant emission annoncait un renouvellement que la base n'a pas fait.
      v_renouveles := v_renouveles + 1;
      if v_copie.status = 'past_due' then
        v_reprises := v_reprises + 1;
      end if;

      -- Dette du moment : c'est elle qui dit si l'espace a paye, pas le
      -- statut courant. Un abonnement repris apres un retard et dont la
      -- facture precedente n'a toujours pas ete reglee redevient `past_due`,
      -- ce qui est le comportement attendu d'une relance.
      if public.tenant_a_facture_impayee(v_copie.tenant_id) then
        update public.billing_subscriptions
           set status = 'past_due'
         where id = v_copie.id
           and status = 'active';

        if found then
          v_retard := v_retard + 1;
        end if;
      end if;
    exception
      when others then
        -- Un abonnement isole, pas un passage interrompu. Un seul dossier
        -- refuse — une offre sortie du catalogue, un montant incoherent — ne
        -- doit pas empecher les autres espaces d'etre factures et renouveles.
        -- Le detail va au journal serveur, avec le SQLSTATE : c'est lui qui
        -- distingue une donnee inexploitable d'une faute de programmation.
        v_refuses := v_refuses + 1;
        raise warning 'Renouvellement : abonnement % non renouvele (% : %). Il reste echu et sera repris au passage suivant.',
          v_ligne.id, sqlstate, sqlerrm;
    end;
  end loop;

  -- Trace par abonnement. Une tache qui ne trouve rien a faire est
  -- exactement la meme reponse qu'une tache cassee : sans cette ligne, un
  -- robot qui surveille les journaux ne voit aucun passage sevrere, donc
  -- aucun qui echoue.
  raise notice 'Renouvellement : % abonnement(s) echu(s), % renouvele(s), % facture(s) emise(s), % resiliation(s), % passage(s) en retard, % conflit(s), % refuse(s).',
    v_eches, v_renouveles, v_factures, v_resilies, v_retard, v_conflits, v_refuses;

  return jsonb_build_object(
    'abonnements_echus', v_eches,
    'renouveles', v_renouveles,
    'factures_emises', v_factures,
    'resilies', v_resilies,
    'passes_en_retard', v_retard,
    'reprises_de_retard', v_reprises,
    'conflits', v_conflits,
    'refuses', v_refuses,
    'factures', v_numeros
  );
end;
$$;

comment on function public.renew_subscriptions(integer) is
  'Fait tourner le moteur de facturation recurrente : bascule `current_period_end` d''un cran pour chaque abonnement echue, emet la facture de la nouvelle periode par `public.creer_facture()`, sauf formule gratuite, qui n''a rien a facturer, passe en `past_due` les espaces dont une facture n''a pas ete soldee a son echeance, et clot en `canceled` ceux qui avaient demande a partir a la fin de la periode. Idempotent : bascule et emission sont dans un meme bloc d''exception, la ligne est relue sous verrou avant ecriture, et une facture deja presente pour la periode est reutilisee au lieu d''en creer une seconde. Ne fait aucun encaissement : une facture emise se regle chez le prestataire de la facture, ou a la main.';

revoke all on function public.renew_subscriptions(integer) from public, anon, authenticated;
grant execute on function public.renew_subscriptions(integer) to service_role;

-- Le declencheur de reactivation apres reglement
-- --------------------------------------------
-- Meme porte, pour que « payer redonne l'acces » reste vrai. Le test
-- precedent — aucune facture ouverte du tout — gardait un client en `past_due`
-- tant que la facture du mois suivant n'etait pas encaissee, alors que le
-- renouvellement venait de lui conceder quinze jours pour la regler : il
-- payment sa dette et n'etait toujours pas re-admis. La facture qu'il vient de
-- payer disparait du test, la suivante n'est pas encore echue, l'espace n'a donc
-- plus de creance impayee et redevient `active`.
create or replace function public.activer_abonnement_apres_reglement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is distinct from 'paid' and new.status = 'paid'
     and new.subscription_id is not null
     and new.plan_id is not null
     and new.period_start is not null
     and new.period_end is not null then
    update public.billing_subscriptions s
       set status = 'active',
           updated_at = now()
     where s.id = new.subscription_id
       and s.tenant_id = new.tenant_id
       and s.plan_id = new.plan_id
       and (
         (
           s.status = 'incomplete'
           and (s.current_period_start at time zone 'UTC')::date = new.period_start
           and (s.current_period_end at time zone 'UTC')::date = new.period_end
         )
         or s.status = 'past_due'
       )
       and not public.tenant_a_facture_impayee(s.tenant_id);
  end if;
  return new;
end;
$$;

comment on function public.activer_abonnement_apres_reglement() is
  'Active la souscription incomplete uniquement si tenant, forfait et periode correspondent a la facture reglee; reprend une souscription en retard apres le reglement d''une de ses factures liees, des que l''espace n''a plus de facture echue impayee. La meme porte que le renouvellement — `public.tenant_a_facture_impayee()` — et non le compte brut des factures ouvertes : une facture du mois suivant, echue dans quinze jours, ne doit pas empecher de rendre l''acces a un client qui vient de payer.';

revoke all on function public.activer_abonnement_apres_reglement()
  from public, anon, authenticated;
grant execute on function public.activer_abonnement_apres_reglement()
  to service_role;
drop trigger if exists billing_activer_abonnement_apres_reglement on public.billing_invoices;
create trigger billing_activer_abonnement_apres_reglement
  after update of status on public.billing_invoices
  for each row
  when (old.status is distinct from 'paid' and new.status = 'paid')
  execute function public.activer_abonnement_apres_reglement();
