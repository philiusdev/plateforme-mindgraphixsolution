-- Une offre desactivee ne peut plus etre souscrite ni facturee.
--
-- Le controle manquait jusqu'ici : la console d'administration ne proposait que
-- les offres actives, mais l'API ne le verifiait pas. Une offre sortie du
-- catalogue pouvait donc etre souscrite, et meme facturee, en passant par un
-- appel direct. C'est un regle metier, pas une contrainte d'interface : elle
-- est appliquee ici, au plus pres des donnees, donc elle tient quel que soit
-- le code appelant.
--
-- Rappel de securite : les tables de facturation sont fermees a `anon` et
-- `authenticated` (migration 202609290010). La fonction de controle est donc
-- declaree `security definer` avec `search_path` vide, et son execution est
-- retiree au public comme aux roles connectes : seule la propriete de la
-- table, c'est-a-dire le role de migration et le `service_role` utilise par
-- l'API, peut declencher le controle.

-- La facture garde l'offre qui l'a produite. C'est ce qui permet de controler
-- une facture emise pour un espace sans abonnement rattache.
alter table public.billing_invoices
  add column if not exists plan_id uuid references public.billing_plans (id) on delete set null;

comment on column public.billing_invoices.plan_id is
  'Offre factanee, recopiee a l''emission. Nullable : une facture peut etre '
  'modifiee a la main, sans offre de reference.';

-- ----------------------------------------------------------------------------
-- Controle : l'offre designee doit etre active
--
-- Le controle n'a PAS la meme portee sur les deux tables, et les traiter de
-- facon identique serait une erreur metier :
--
--   Abonnement  on refuse une offre sortie du catalogue. C'est une
--               souscription nouvelle, elle doit porter sur une offre en vente.
--
--   Facture      on ne refuse que la facture isolee qui cite une offre inactive
--               SANS abonnement derriere. Celle-la n'a aucun Client legitime.
--
--               En revanche, un client reste redevable de la periode qu'il a
--               souscrite meme si l'offre a ete retiree depuis. Le retirer des
--               ventes ne detruit pas ses droits acquis : bloquer cette facture
--               empecherait de cloturer un abonnement existant, et le
--               proprietaire n'aurait plus aucun moyen de l'encaisser ni de le
--               solder. Une offre retiree se remplace par une nouvelle pour les
--               nouveaux clients, pas en rayant les anciens comptes.
-- ----------------------------------------------------------------------------
create or replace function public.billing_offre_doit_etre_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan_id uuid;
  v_active boolean;
begin
  -- On ne controle que ce qui change : un abonnement qu'on reactive ou qu'on
  -- resilie reste sur la meme offre, il n'a pas a repasser le controle.
  if tg_op = 'UPDATE' then
    if tg_table_name = 'billing_subscriptions' then
      if new.plan_id is not distinct from old.plan_id then
        return new;
      end if;
    else
      if new.plan_id is not distinct from old.plan_id
         and new.subscription_id is not distinct from old.subscription_id then
        return new;
      end if;
    end if;
  end if;

  if tg_table_name = 'billing_subscriptions' then
    v_plan_id := new.plan_id;
  else
    -- Une facture adossee a un abonnement se legitime par cet abonnement : c'est
    -- lui qui etablit que la periode a ete souscrite.
    v_plan_id := case
      when new.subscription_id is not null then
        (select s.plan_id from public.billing_subscriptions s where s.id = new.subscription_id)
      else new.plan_id
    end;
  end if;

  if v_plan_id is null then
    return new;
  end if;

  select p.is_active into v_active from public.billing_plans p where p.id = v_plan_id;

  if v_active is false then
    raise exception 'Offre inactive : impossible de % une offre sortie du catalogue.',
      case when tg_table_name = 'billing_subscriptions' then 'souscrire' else 'facturer sans abonnement' end
      using errcode = 'MGS01',
            hint = 'Reactivez l''offre dans le catalogue, ou choisissez une offre active.';
  end if;

  return new;
end;
$$;

revoke all on function public.billing_offre_doit_etre_active() from public, anon, authenticated;

drop trigger if exists billing_abonnement_offre_active on public.billing_subscriptions;
create trigger billing_abonnement_offre_active
  before insert or update of plan_id on public.billing_subscriptions
  for each row execute function public.billing_offre_doit_etre_active();

drop trigger if exists billing_facture_offre_active on public.billing_invoices;
create trigger billing_facture_offre_active
  before insert or update of plan_id, subscription_id on public.billing_invoices
  for each row execute function public.billing_offre_doit_etre_active();

comment on trigger billing_abonnement_offre_active on public.billing_subscriptions is
  'Refuse un abonnement portant sur une offre desactivee. Erreur SQLSTATE MGS01.';

comment on trigger billing_facture_offre_active on public.billing_invoices is
  'Refuse une facture citant une offre desactivee lorsqu''aucun abonnement ne la justifie. Une facture adossee a un abonnement reste recevable meme si l''offre a ete retiree de la vente. Erreur SQLSTATE MGS01.';
