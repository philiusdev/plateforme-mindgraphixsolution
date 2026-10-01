-- Renouvellement des abonnements : ce que la base faisait depuis le debut sans
-- que personne ne le fasse.
--
-- Le manque
-- ---------
-- `billing_subscriptions.current_period_end` n'etait ecrit que par la console
-- d'administration, au moment ou un operateur inscrivait un espace. Personne ne
-- le basculait ensuite : un abonnement cree le 3 mars etait encore `active` un
-- an plus tard, avec une periode terminee depuis douze mois. Aucune facture
-- n'etait emise pour la periode suivante, donc :
--
--   * la plateforme ne rapportait rien de ce qu'elle avait vendu ;
--   * le client n'etait jamais prevenu qu'il avait une periode a regler ;
--   * `tenant_has_active_subscription()` (202609290010) teste
--     `current_period_end > now()`, donc l'espace restait « abonne » pour
--     toujours, et l'interrupteur « bloquer l'acces sans abonnement actif »
--     n'avait jamais rien a bloquer.
--
-- Ce n'est pas un bug d'affichage : c'est l'absence du moteur de facturation
-- recurrente, sans lequel la table des abonnements ne décrit qu'un instant, et
-- pas une relation commerciale.
--
-- Ce que fait `public.renew_subscriptions()`
-- --------------------------------------
-- Un seul passage, appele par une tache planifiee
-- (`/api/v1/billing/renouvellement`, declaree dans `vercel.json`). Pour chaque
-- abonnement dont la periode est echue :
--
--   * si `cancel_at_period_end` est vrai, l'abonnement passe `canceled` a la
--     fin de la periode. Aucune facture n'est emise : on a paye pour une
--     periode qui se termine, pas pour la suivante ;
--   * sinon, la periode bascule d'un cran (mois ou annee, selon l'offre) et la
--     facture de la nouvelle periode est emise par `public.creer_facture()`,
--     qui fait facture et ligne dans une seule transaction ;
--   * apres facturation, un espace qui porte une facture impayee passe
--     `past_due`. Sa periode reste valide et son acces reste ouvert jusqu'a sa
--     fin : c'est ce que dit deja le commentaire de 202609290010, et c'est la
--     seule maniere de laisser un delai de reglement apres avoir emis une
--     facture. `past_due` n'est donc pose qu'APRES la bascule, jamais avant.
--
-- Un abonnement = une unite atomique
-- ----------------------------------
-- Bascule de periode, emission de facture et changement de statut sont dans un
-- meme bloc d'exception : soit les trois reussissent, soit l'abonnement n'a pas
-- bouge du tout. C'est ce qui rend le passage idempotent. Dans l'ordre inverse
-- — avancer la periode, puis emettre — un arret entre les deux laissait la
-- periode avancee sans facture, et le passage suivant en emettait une seconde,
-- pour la meme periode, au client : de l'argent redemande deux fois. Ici, un
-- rejeu ne peut pas doubler une facture, et une emission qui echoue laisse un
-- abonnement intact, donc rejouable.
--
-- Le `raise warning` du bloc est donc la contrepartie obligatoire du bloc : un
-- abonnement qui n'avance pas doit se voir quelque part, sinon le passage
-- renvoie des compteurs et l'echec disparait dans le succes. La fonction leve
-- `raise notice` a chaque abonnement echu pour la meme raison : une tache qui
-- ne travaille que sur ce qui n'est pas encore echu se comporte exactement comme
-- une tache qui ne fonctionne pas.
--
-- Le verrou consultif
-- -------------------
-- `pg_advisory_xact_lock` sur une cle fixe : deux passages ne peuvent pas se
-- parcourir en meme temps, meme si le cron est rejoue ou si la fonction est
-- appelee a la main pendant qu'elle tourne. Chaque ligne est relue sous
-- `for update`, et comparee a l'instantane de la selection : si elle a bouge
-- entre les deux, c'est qu'une autre ecriture a tranche, et cette fonction ne
-- l'ecrase pas. Elle compte alors un `conflit` au lieu d'emettre une facture.
--
-- Une facture par periode, pas une contrainte unique
-- -------------------------------------------------
-- L'index unique `(subscription_id, period_start, period_end)` serait la
-- garantie la plus forte, mais le poser suppose d'avoir audite les factures
-- deja emises : sur une base ou deux factures couvrent la meme periode, il
-- echouerait, et une migration qui echoue n'est pas une migration qu'on
-- rattrape en production. Le test d'existence fait ici est donc la garantie
-- applicable immediatement ; l'index reste une decision a instruire, avec un
-- audit de l'existant.

-- Index partiel sur la seule lecture de la tache : les abonnements dont la
-- periode est echue. Sans lui, chaque passage balayait la table, qui porte une
-- ligne par espace et grossit donc avec le nombre de clients.
create index if not exists billing_subscriptions_periode_echeue_idx
  on public.billing_subscriptions (current_period_end)
  where status in ('trialing', 'active', 'past_due');

comment on index public.billing_subscriptions_periode_echeue_idx is
  'Couvre le renouvellement : abonnements dont la periode est echue et qui peuvent encore tourner. Partiel sur les trois statuts concernes, donc un abonnement resilie n''entre jamais dans le parcours.';

-- Plafond des numeros de facture renvoyes dans la reponse. Les COMPTEURS
-- disent la verite ; la liste est un echo de controle, et elle ne doit pas
-- transformer la reponse d'une tache periodique en piece jointe.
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
           p.billing_interval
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

      v_renouveles := v_renouveles + 1;
      if v_copie.status = 'past_due' then
        v_reprises := v_reprises + 1;
      end if;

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

      if not v_deja_facture then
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

      -- Dette du moment : c'est elle qui dit si l'espace a paye, pas le
      -- statut courant. Un abonnement repris apres un retard et dont la
      -- facture precedente n'a toujours pas ete reglee redevient `past_due`
      -- immediatement, ce qui est le comportement attendu d'une relance.
      if exists (
        select 1
        from public.billing_invoices i
        where i.tenant_id = v_copie.tenant_id
          and i.status in ('open', 'uncollectible')
      ) then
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
  'Fait tourner le moteur de facturation recurrente : bascule `current_period_end` d''un cran pour chaque abonnement echue, emet la facture de la nouvelle periode par `public.creer_facture()`, passe en `past_due` les espaces qui portent une facture impayee, et clot en `canceled` ceux qui avaient demande a partir a la fin de la periode. Idempotent : bascule et emission sont dans un meme bloc d''exception, la ligne est relue sous verrou avant ecriture, et une facture deja presente pour la periode est reutilisee au lieu d''en creer une seconde. Ne fait aucun encaissement : une facture emise se regle chez le prestataire de la facture, ou a la main.';

revoke all on function public.renew_subscriptions(integer) from public, anon, authenticated;
grant execute on function public.renew_subscriptions(integer) to service_role;

-- Ce que ce passage n'ecrit pas, et pourquoi
-- ------------------------------------------
-- `admin_audit_log` enregistre les actions de la console d'administration. Une
-- facture emise par un moteur n'est pas une action d'operateur : elle n'a pas
-- d'auteur, et un journal ou tout est attribue a quelqu'un finit par attribuer
-- au dernier connecte un mouvement qu'il n'a pas fait. Le registre de la
-- console reste donc la trace des decisions humaines ; le passage est trace
-- par sa propre sortie (`raise notice`, `console`, journal de tache), qui porte
-- les compteurs et les numeros de facture — c'est le meme choix que pour
-- `purger_journaux`.