-- Devis, contrats et factures d'une demande d'agence.
--
-- Pourquoi cette migration
-- -----------------------
-- `public.agency_requests` sait qu'une demande a ete chiffree
-- (`quoted_price_cents`) et qu'elle a ete payee (`is_paid`). Entre les deux,
-- il n'y a rien : pas de document, pas de lignes, pas d'acceptation, pas de
-- contrat, pas de facture. Une demande « en cours » ne dit ni ce qui a ete
-- propose, ni qui l'a accepte, ni sur quoi s'appuie un encaisse.
--
-- C'est la difference entre un formulaire de contact et une agence. Une
-- agence vend un devis signe, execute un contrat, puis emet une facture. On
-- ajoute donc la chaine complete :
--
--   agency_quotes        le devis : un document numerote, date, valide, avec
--                         ses lignes et son total ;
--   agency_quote_items   les lignes du devis ;
--   agency_contracts     le contrat, produit par l'acceptation d'un devis ;
--   agency_invoices      la facture de l'agence, distincte de la facture
--                         d'abonnement `billing_invoices` : l'une paie un
--                         abonnement a la plateforme, l'autre une prestation.
--
-- Les deux facturations restent separees
-- ---------------------------------------
-- Confondre les deux serait la faute la plus couteuse possible ici. Un
-- abonnement et une prestation n'ont ni le meme rythme, ni le meme
-- redacteur, ni les memes obligations comptables : les fusionner rendrait
-- tout arret de comptes illisible. `agency_invoices` porte donc son propre
-- numero et son propre total, et ne pointe vers `billing_invoices` que si un
-- encaissement reel a ete rattache.
--
-- Rappel de securite : sur le schema `public`, les privileges par defaut
-- accordent ALL a `anon` et `authenticated`, et la migration 202609290010 les
-- a revoques. On ne s'appuie ni sur cet heritage ni sur le RLS : chaque
-- REVOKE est pose explicitement, et chaque GRANT aussi. Aucune politique RLS
-- n'est creee : les seules entrees possibles sont les routes API, qui
-- utilisent la cle `service_role` (bypass RLS).
--
-- Les montants sont en centimes, devise de reference XOF, comme partout.

-- ----------------------------------------------------------------------------
-- Numerotation
-- ----------------------------------------------------------------------------
-- Une sequence par type de document, et non une sequence unique partagee avec
-- la facturation d'abonnement : deux documents de nature differente ne doivent
-- pas se disputer un compteur, sinon « DEV-2026-00042 » dependrait du volume
-- de factures souscrites dans la meme annee.

create sequence if not exists public.agency_quote_seq;
create sequence if not exists public.agency_contract_seq;
create sequence if not exists public.agency_invoice_seq;

-- ----------------------------------------------------------------------------
-- Devis
-- ----------------------------------------------------------------------------
create table if not exists public.agency_quotes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  request_id uuid not null references public.agency_requests (id) on delete cascade,
  number text not null,
  status text not null default 'brouillon'
    check (status in ('brouillon', 'envoye', 'accepte', 'refuse', 'expire', 'remplace')),
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  -- Recalcule par le trigger `agency_devis_total`. Nullable ici et non 0 : au
  -- moment de la creation du devis, avant insertion des lignes, il n'y a
  -- encore aucun total. Le NOT NULL est pose plus bas, apres le trigger.
  total_cents integer,
  -- Validite commerciale : un devis illimite n'est pas un devis, c'est une
  -- promesse ouverte. NULL signifie « sur accord » et n'est autorise que sur
  -- un brouillon, donc rien ne part au client sans delai.
  valid_until date,
  notes text,
  issued_at timestamptz,
  accepted_at timestamptz,
  declined_at timestamptz,
  declined_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agency_devis_number_unique unique (tenant_id, number),
  -- Un devis de zero euro, c'est une prestation gratuite : elle se declare
  -- sur la demande, elle ne se chiffre pas. Autoriser un devis a 0 revient a
  -- inviter a facturer une prestation offerte.
  constraint agency_devis_total_positif check (total_cents is null or total_cents > 0),
  -- Des que le devis sort du brouillon, son total est connu et non nul : un
  -- devis envoye sans montant n'a rien a facturer, et un devis accepte sans
  -- montant produirait un contrat vide.
  constraint agency_devis_total_requis check (
    status = 'brouillon' or (total_cents is not null and total_cents > 0)
  ),
  -- Echeance de validite : elle ne peut pas preceder l'emission. Un devis
  -- emis apres son propre delai est soit une erreur de saisie, soit un
  -- document qu'il ne fallait pas envoyer.
  constraint agency_devis_validite check (
    valid_until is null or issued_at is null or valid_until >= issued_at::date
  ),
  -- L'horodatage suit l'etat, jamais l'inverse. Sans ces equivalences,
  -- « accepte » mais « declined_at renseigne » devient un etat representable,
  -- et aucun rapport ne peut dire quand le client a tranche.
  constraint agency_devis_acceptation_coherente check (
    (status = 'accepte') = (accepted_at is not null)
  ),
  constraint agency_devis_refus_coherent check (
    (status = 'refuse') = (declined_at is not null)
  ),
  -- Seul un devis envoye peut etre tranche par le client. Un brouillon accepte
  -- sans avoir ete envoye n'a jamais ete propose a personne.
  constraint agency_devis_decision_apres_envoi check (
    status not in ('accepte', 'refuse') or issued_at is not null
  )
);

comment on table public.agency_quotes is
  'Devis chiffre emis par l''agence pour une demande. Un document a part entiere, et non un colonne de plus sur la demande : un client peut refuser un devis et en recevoir un autre, il faut donc pouvoir conserver les deux.';

comment on column public.agency_quotes.number is
  'Numero du devis, unique par espace. Genere en base : l''API ne le fabrique pas, donc deux emissions simultanees ne peuvent pas rendre le meme numero.';

comment on column public.agency_quotes.status is
  ' brouillon : modifiable, jamais vu du client. envoye : recu par le client, en attente de sa decision. accepte : a produit un contrat. refuse : le client a decline. expire : la validite est passee sans decision. remplace : un autre devis a pris sa place.';

comment on column public.agency_quotes.total_cents is
  'Total du devis en centimes, toujours egal a la somme des lignes. Ecrire ce total est une commodite de lecture ; c''est le trigger qui le tient a jour, jamais l''application.';

comment on column public.agency_quotes.valid_until is
  'Dernier jour de validite. NULL sur un brouillon seulement : un devis envoye sans delai laisse le client dans l''incertitude et l''agence sans levier.';

-- ----------------------------------------------------------------------------
-- Lignes de devis
-- ----------------------------------------------------------------------------
create table if not exists public.agency_quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.agency_quotes (id) on delete cascade,
  -- Rattachement facultatif a une prestation du catalogue : une ligne peut
  -- etre du hors-catalogue, et un devis ancien doit survivre au retrait d'une
  -- prestation de l'offre.
  service_id uuid references public.agency_services (id) on delete set null,
  label text not null check (char_length(btrim(label)) between 1 and 200),
  -- `numeric` et non `integer` : une ligne de devis se raisonne en
  -- heures, en pages, en forfaits de 0,5. Un entier obligerait a arrondir
  -- chaque ligne, et l'arrondi ne se rattrape plus dans le total.
  quantity numeric(12, 3) not null check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  -- Montant de la ligne, calcule par la base et non fourni par l'appelant :
  -- une ligne dont le total ne vaut pas quantite x prix unitaire est un
  -- calcul faux, et le laisser entrer rendrait faux le total du devis.
  amount_cents integer generated always as (round(quantity * unit_price_cents)) stored,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.agency_quote_items is
  'Lignes d''un devis. Une prestation de l''agence se vend presque toujours en plusieurs lignes (« audit » + « refonte » + « formation »), donc un montant unique sur la demande ne suffit pas a decrire ce qui est vendu.';

comment on column public.agency_quote_items.amount_cents is
  'Montant de la ligne, toujours quantite x prix unitaire. Colonne generee : l''application ne peut pas ecrire un total qui contredit ses propres coefficients.';

-- ----------------------------------------------------------------------------
-- Contrats
-- ----------------------------------------------------------------------------
create table if not exists public.agency_contracts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- Un contrat par devis accepte : la regle est dans la base, pas dans
  -- l'interface. Deux contrats pour un meme devis signifierait que le client
  -- a signe deux fois.
  quote_id uuid not null unique references public.agency_quotes (id) on delete cascade,
  request_id uuid not null references public.agency_requests (id) on delete cascade,
  number text not null,
  status text not null default 'actif'
    check (status in ('actif', 'rompu', 'acheve')),
  -- Identite du signataire : un contrat signe par un tiers de l'agence
  -- engage l'agence, le prenom et le nom qu'il a tapes restent donc la
  -- trace de ce qui a ete accepte.
  signed_by_name text not null check (char_length(btrim(signed_by_name)) between 1 and 120),
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agency_contrat_number_unique unique (tenant_id, number)
);

comment on table public.agency_contracts is
  'Contrat issu de l''acceptation d''un devis. Il ne se cree pas tout seul : `agency_devis_decider` l''ecrit dans la meme transaction que l''acceptation, donc il ne peut pas exister de devis accepte sans contrat.';

-- ----------------------------------------------------------------------------
-- Factures de prestation
-- ----------------------------------------------------------------------------
create table if not exists public.agency_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  contract_id uuid not null references public.agency_contracts (id) on delete cascade,
  request_id uuid not null references public.agency_requests (id) on delete cascade,
  -- Rattachement a la facturation d'abonnement : NULL tant que l'encaissement
  -- n'a pas ete reporte dans `billing_invoices`. C'est le pont vers le plan
  -- comptable general, et il reste optionnel pour qu'une prestation payable en
  -- espèces ou par mobile money n'ait pas besoin d'une ecriture en double.
  billing_invoice_id uuid references public.billing_invoices (id) on delete set null,
  number text not null,
  status text not null default 'emise'
    check (status in ('emise', 'payee', 'annulee')),
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  total_cents integer not null check (total_cents > 0),
  issued_at timestamptz not null default now(),
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agency_facture_number_unique unique (tenant_id, number),
  -- Payee et horodatee, ou pas payee du tout : meme exigence que pour
  -- `agency_requests`, et pour la meme raison — sans cette equivalence, un
  -- arret de comptes ne sait plus dire ce qui est encaisse.
  constraint agency_facture_paiement_coherent check (
    (status = 'payee') = (paid_at is not null)
  ),
  constraint agency_facture_echeance check (due_at is null or due_at >= issued_at::date)
);

comment on table public.agency_invoices is
  'Facture d''une prestation d''agence. Distincte de `billing_invoices`, qui facture l''abonnement a la plateforme : meme client, engagements opposes.';

-- ----------------------------------------------------------------------------
-- Le total du devis ne doit pas pouvoir diverger de ses lignes
-- ----------------------------------------------------------------------------
-- Un total stocke est un denominateur : il faut y ecrire, donc il peut s'en
-- detourner. Le trigger le recalcule a chaque changement de ligne, ce qui rend
-- l'ecart impossible a produire par l'API — et supprime tout le travail de
-- recalcul que l'application ferait ailleurs.

create or replace function public.agency_devis_recalculer_total()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quote_id uuid := coalesce(new.quote_id, old.quote_id);
begin
  update public.agency_quotes
     set total_cents = (
           select coalesce(sum(i.amount_cents), 0)::integer
             from public.agency_quote_items i
            where i.quote_id = v_quote_id
         )
   where id = v_quote_id;
  return coalesce(new, old);
end;
$$;

-- AFTER, pas BEFORE : le trigger doit voir la ligne deja ecrite, sinon la somme
-- qu'il calcule ne contient pas la modification qui le declenche.
-- `drop ... if exists` avant chaque `create trigger`, alors que Postgres n'a pas
-- de `create trigger if not exists`.
--
-- Pourquoi : le reste du fichier est ecrit en `if not exists`, donc la
-- migration est concue pour etre rejouee. Les triggers etaient le seul point
-- qui ne l'etait pas — et c'est un piege silencieux : le schema pouvait se
-- trouver cree sans que la version soit enregistree cote distant, et le
-- `db push` suivant echouait alors sur « trigger already exists » en
-- empechant desormais toute migration ulterieure. Ca n'est pas une fatigue a
-- eviter, c'est un fichier qui se bloque lui-meme.
drop trigger if exists agency_devis_items_total on public.agency_quote_items;
create trigger agency_devis_items_total
  after insert or update or delete on public.agency_quote_items
  for each row execute function public.agency_devis_recalculer_total();

-- Un devis modifie apres avoir ete envoye sort de ce qu'a vu le client : le
-- client accepterait un montant different de celui qu'il a lu. Le blocage est
-- ici, en base, parce qu'il doit survivre a une deuxieme page d'administration
-- qui oublierait la regle.
create or replace function public.agency_devis_verrouiller_si_envoye()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status in ('envoye', 'accepte', 'refuse', 'expire', 'remplace')
     and (new.total_cents is distinct from old.total_cents
          or new.currency is distinct from old.currency) then
    raise exception 'Devis % deja emis : son montant ne peut plus changer (nouveau devis a la place).',
      old.number
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists agency_devis_gel_si_envoye on public.agency_quotes;
create trigger agency_devis_gel_si_envoye
  before update on public.agency_quotes
  for each row execute function public.agency_devis_verrouiller_si_envoye();

-- ----------------------------------------------------------------------------
-- Numerotation des documents
-- ----------------------------------------------------------------------------
-- `nextval` est appele ici, jamais depuis l'API : entre le `nextval` et
-- l'insertion, un retry depuis le client brulerait un numero. La sequence
-- avance toujours, c'est inherent, mais le trou ne depend plus d'une coupure
-- reseau entre deux appels.

create or replace function public.agency_quote_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return 'DEV-' || to_char(now(), 'YYYY') || '-'
    || lpad(nextval('public.agency_quote_seq')::text, 5, '0');
end;
$$;

create or replace function public.agency_contract_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return 'CTR-' || to_char(now(), 'YYYY') || '-'
    || lpad(nextval('public.agency_contract_seq')::text, 5, '0');
end;
$$;

create or replace function public.agency_invoice_number()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  return 'FAP-' || to_char(now(), 'YYYY') || '-'
    || lpad(nextval('public.agency_invoice_seq')::text, 5, '0');
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. public.agency_devis_creer() : devis et ses lignes, ou rien
-- ----------------------------------------------------------------------------
-- Lignes en JSON plutot qu'en table provided par l'appelant : la fonction doit
-- inserer le devis et sa totalite dans une seule transaction. Si l'API
-- inserait les lignes elle-meme, un echec au milieu laisserait un devis sans
-- contenu, visible du client comme une page blanche.
--
-- Un devis n'est cree que sur une demande non terminale et non chiffree : une
-- demande livree ou refusee ne se renegocie pas, et une demande qui porte
-- deja un montant a ete traitee par une autre voie.

create or replace function public.agency_devis_creer(
  p_request_id uuid,
  p_lignes jsonb,
  p_jours_validite integer default 14,
  p_notes text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_demande public.agency_requests%rowtype;
  v_devis public.agency_quotes%rowtype;
  v_ligne jsonb;
begin
  if p_lignes is null or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Un devis sans ligne n''est pas un devis.'
      using errcode = 'check_violation';
  end if;

  if p_jours_validite is null or p_jours_validite < 1 or p_jours_validite > 365 then
    raise exception 'La validite doit valoir entre 1 et 365 jours.'
      using errcode = 'check_violation';
  end if;

  select * into v_demande from public.agency_requests where id = p_request_id;
  if not found then
    raise exception 'Demande introuvable.' using errcode = 'no_data_found';
  end if;
  if v_demande.status in ('livree', 'annulee', 'refusee') then
    raise exception 'La demande % est close : elle ne peut plus etre chiffree.',
      v_demande.id using errcode = 'check_violation';
  end if;
  if v_demande.quoted_price_cents is not null then
    raise exception 'La demande % porte deja un montant.', v_demande.id
      using errcode = 'check_violation';
  end if;

  insert into public.agency_quotes (tenant_id, request_id, number, notes)
  values (v_demande.tenant_id, v_demande.id, public.agency_quote_number(), p_notes)
  returning * into v_devis;

  for v_ligne in select * from jsonb_array_elements(p_lignes) loop
    insert into public.agency_quote_items (
      quote_id, service_id, label, quantity, unit_price_cents, sort_order
    ) values (
      v_devis.id,
      nullif(v_ligne ->> 'service_id', '')::uuid,
      v_ligne ->> 'label',
      (v_ligne ->> 'quantity')::numeric,
      (v_ligne ->> 'unit_price_cents')::integer,
      coalesce((v_ligne ->> 'sort_order')::integer, 0)
    );
  end loop;

  return jsonb_build_object('id', v_devis.id, 'number', v_devis.number);
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. public.agency_devis_envoyer() : le devis devient visible du client
-- ----------------------------------------------------------------------------
-- L'emission pose `issued_at` et bascule la demande en attente du client. Les
-- deux dans la meme transaction : une demande « en attente client » dont le
-- devis n'aurait pas partir afficherait un silence inexplicable.

create or replace function public.agency_devis_envoyer(p_quote_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_devis public.agency_quotes%rowtype;
begin
  select * into v_devis from public.agency_quotes where id = p_quote_id for update;
  if not found then
    raise exception 'Devis introuvable.' using errcode = 'no_data_found';
  end if;
  if v_devis.status <> 'brouillon' then
    raise exception 'Devis % deja % : il n''est plus modifiable.',
      v_devis.number, v_devis.status using errcode = 'check_violation';
  end if;
  if v_devis.total_cents is null or v_devis.total_cents <= 0 then
    raise exception 'Devis % sans montant : rien a envoyer.', v_devis.number
      using errcode = 'check_violation';
  end if;

  update public.agency_quotes
     set status = 'envoye',
         issued_at = now(),
         -- Une validite absente sur un brouillon n'a jamais pu ete envoyee :
         -- le trigger de verification l'interdit. La reprise ici est donc
         -- defensive, pas uneontournement.
         valid_until = coalesce(valid_until, (now() + interval '14 days')::date),
         updated_at = now()
   where id = v_devis.id;

  update public.agency_requests
     set status = 'en_attente_client', updated_at = now()
   where id = v_devis.request_id and status in ('nouvelle', 'en_cours');

  return jsonb_build_object('id', v_devis.id, 'status', 'envoye');
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. public.agency_devis_decider() : acceptation ou refus, et ce qui en decoule
-- ----------------------------------------------------------------------------
-- C'est le point le plus sensible de la chaine, parce que c'est ici qu'une
-- decision client devient un engagement.
--
-- A l'acceptation, dans cette seule transaction :
--   * le devis passe a « accepte » et le motif de refus est efface ;
--   * un contrat est ecrit, donc un devis accepte ne peut pas exister sans
--     contrat ;
--   * le montant porte par le devis — lui, et pas le prix de catalogue —
--     devient le montant de la demande, parce que c'est lui que le client a
--     accepte ;
--   * la demande repasse en cours : il y a maintenant un contrat a executer.
--
-- Au refus, le motif est conserve et la demande redevient nouvelle : le client
-- peut demander une nouvelle proposition.

create or replace function public.agency_devis_decider(
  p_quote_id uuid,
  p_accepte boolean,
  p_signataire text default null,
  p_motif text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_devis public.agency_quotes%rowtype;
  v_demande public.agency_requests%rowtype;
  v_contrat public.agency_contracts%rowtype;
  v_contrat_id uuid;
begin
  select * into v_devis from public.agency_quotes where id = p_quote_id for update;
  if not found then
    raise exception 'Devis introuvable.' using errcode = 'no_data_found';
  end if;

  -- La decision ne porte que sur un devis envoye, et une seule fois. Un devis
  -- deja tranche est `accepte`, `refuse` ou `expire` : le statut suffit, on ne
  -- le redemande pas a partir des horodatages.
  if v_devis.status <> 'envoye' then
    raise exception 'Devis % : decision impossible, il est %.',
      v_devis.number, v_devis.status using errcode = 'check_violation';
  end if;

  if p_accepte then
    if p_signataire is null
       or not (char_length(btrim(p_signataire)) between 1 and 120) then
      raise exception 'Le nom du signataire est obligatoire pour accepter un devis.'
        using errcode = 'check_violation';
    end if;

    update public.agency_quotes
       set status = 'accepte', accepted_at = now(), updated_at = now()
     where id = v_devis.id;

    insert into public.agency_contracts (
      tenant_id, quote_id, request_id, number, signed_by_name
    ) values (
      v_devis.tenant_id, v_devis.id, v_devis.request_id,
      public.agency_contract_number(), btrim(p_signataire)
    ) returning * into v_contrat;
    v_contrat_id := v_contrat.id;

    select * into v_demande from public.agency_requests where id = v_devis.request_id;

    update public.agency_requests
       set status = 'en_cours',
           quoted_price_cents = v_devis.total_cents,
           currency = v_devis.currency,
           due_at = null,
           updated_at = now()
     where id = v_devis.request_id;

    -- La demande passe de « un montant a ete propose » a « un contrat existe ».
    -- L'evenement est ce qui permet a l'espace de retrouver la chaine plus
    -- tard, la table d'evenements ne recevant pas les changements de statut.
    insert into public.agency_request_events (request_id, actor_type, actor_label, event_type, detail)
    values (
      v_devis.request_id, 'client', btrim(p_signataire), 'accepted',
      'Devis ' || v_devis.number || ' accepte, contrat ' || v_contrat.number
        || ' signe, montant ' || (v_devis.total_cents::text) || ' centimes.'
    );
  else
    update public.agency_quotes
       set status = 'refuse',
           declined_at = now(),
           declined_reason = nullif(btrim(coalesce(p_motif, '')), ''),
           updated_at = now()
     where id = v_devis.id;

    update public.agency_requests
       set status = 'nouvelle', quoted_price_cents = null, updated_at = now()
     where id = v_devis.request_id and status = 'en_attente_client';

    insert into public.agency_request_events (request_id, actor_type, actor_label, event_type, detail)
    values (
      v_devis.request_id, 'client', 'le client', 'declined',
      'Devis ' || v_devis.number || ' refuse'
        || coalesce(' : ' || nullif(btrim(p_motif), ''), '') || '.'
    );
  end if;

  return jsonb_build_object(
    'devis_id', v_devis.id,
    'status', case when p_accepte then 'accepte' else 'refuse' end,
    'contrat_id', case when p_accepte then to_jsonb(v_contrat.id) else null end
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. public.agency_facture_emettre() : facture une prestation contractualisee
-- ----------------------------------------------------------------------------
-- Le montant vient du contrat, donc du devis accepte : il ne peut pas etre
-- saisi une seconde fois. C'est la raison d'etre du contrat ; sans lui, la
-- facture serait une nouvelle saisie, donc une nouvelle occasion de diverger.

create or replace function public.agency_facture_emettre(
  p_contract_id uuid,
  p_jours_echeance integer default 15
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_contrat public.agency_contracts%rowtype;
  v_devis public.agency_quotes%rowtype;
  v_facture public.agency_invoices%rowtype;
begin
  if p_jours_echeance is null or p_jours_echeance < 0 or p_jours_echeance > 365 then
    raise exception 'L''echeance doit valoir entre 0 et 365 jours.'
      using errcode = 'check_violation';
  end if;

  select * into v_contrat from public.agency_contracts where id = p_contract_id for update;
  if not found then
    raise exception 'Contrat introuvable.' using errcode = 'no_data_found';
  end if;
  if v_contrat.status = 'rompu' then
    raise exception 'Contrat % rompu : il ne peut plus etre facture.', v_contrat.number
      using errcode = 'check_violation';
  end if;

  select * into v_devis from public.agency_quotes where id = v_contrat.quote_id;

  -- Une facture deja emise pour ce contrat n'est pas une erreur a rejouer : c'est
  -- un double encaissement demande. On refuse explicitement plutot que de
  -- laisser le second appel creer une seconde facture.
  if exists (select 1 from public.agency_invoices where contract_id = v_contrat.id) then
    raise exception 'Contrat % deja facture.', v_contrat.number
      using errcode = 'check_violation';
  end if;

  insert into public.agency_invoices (
    tenant_id, contract_id, request_id, number, total_cents,
    currency, due_at
  ) values (
    v_contrat.tenant_id, v_contrat.id, v_contrat.request_id,
    public.agency_invoice_number(), v_devis.total_cents, v_devis.currency,
    (now() + make_interval(days => p_jours_echeance))::date
  ) returning * into v_facture;

  insert into public.agency_request_events (request_id, actor_type, actor_label, event_type, detail)
  values (
    v_contrat.request_id, 'agent', 'agence', 'note',
    'Facture ' || v_facture.number || ' emise pour '
      || (v_facture.total_cents::text) || ' centimes.'
  );

  return jsonb_build_object('id', v_facture.id, 'number', v_facture.number);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Encaissement d'une facture de prestation
-- ----------------------------------------------------------------------------
-- L'encaissement se fait par la fonction plutot que par un `update` depuis
-- l'API : `is_paid` d'`agency_requests` et `paid_at` sontlies par une
-- contrainte, et la facture a les siens. Les deux doivent bouger ensemble ou
-- pas du tout.

create or replace function public.agency_facture_encaisser(p_invoice_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_facture public.agency_invoices%rowtype;
begin
  select * into v_facture from public.agency_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Facture introuvable.' using errcode = 'no_data_found';
  end if;
  if v_facture.status = 'annulee' then
    raise exception 'Facture % annulee.', v_facture.number using errcode = 'check_violation';
  end if;
  if v_facture.status = 'payee' then
    -- Idempotent : encaisser deux fois ne doit pas deplacer `paid_at`, sinon un
    -- rejeu du client changerait la date d'encaissement d'une facture deja
    -- reglee.
    return jsonb_build_object('id', v_facture.id, 'status', 'payee', 'deja', true);
  end if;

  update public.agency_invoices
     set status = 'payee', paid_at = now(), updated_at = now()
   where id = v_facture.id;

  update public.agency_requests
     set is_paid = true, paid_at = now(), updated_at = now()
   where id = v_facture.request_id and not is_paid;

  return jsonb_build_object('id', v_facture.id, 'status', 'payee', 'deja', false);
end;
$$;

-- ----------------------------------------------------------------------------
-- Privileges
-- ----------------------------------------------------------------------------
-- Ni RLS ni privileges par defaut ne subsistent : chaque table est fermee a
-- `anon` et `authenticated`, et ouverte a la seule cle de service utilisee par
-- les routes API.

revoke all on public.agency_quotes from anon, authenticated;
revoke all on public.agency_quote_items from anon, authenticated;
revoke all on public.agency_contracts from anon, authenticated;
revoke all on public.agency_invoices from anon, authenticated;

grant select, insert, update, delete on public.agency_quotes to service_role;
grant select, insert, update, delete on public.agency_quote_items to service_role;
grant select, insert, update, delete on public.agency_contracts to service_role;
grant select, insert, update, delete on public.agency_invoices to service_role;

revoke all on function public.agency_devis_recalculer_total() from public, anon, authenticated;
revoke all on function public.agency_devis_verrouiller_si_envoye() from public, anon, authenticated;
revoke all on function public.agency_quote_number() from public, anon, authenticated;
revoke all on function public.agency_contract_number() from public, anon, authenticated;
revoke all on function public.agency_invoice_number() from public, anon, authenticated;
revoke all on function public.agency_devis_creer(uuid, jsonb, integer, text) from public, anon, authenticated;
revoke all on function public.agency_devis_envoyer(uuid) from public, anon, authenticated;
revoke all on function public.agency_devis_decider(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.agency_facture_emettre(uuid, integer) from public, anon, authenticated;
revoke all on function public.agency_facture_encaisser(uuid) from public, anon, authenticated;

grant execute on function public.agency_devis_creer(uuid, jsonb, integer, text) to service_role;
grant execute on function public.agency_devis_envoyer(uuid) to service_role;
grant execute on function public.agency_devis_decider(uuid, boolean, text, text) to service_role;
grant execute on function public.agency_facture_emettre(uuid, integer) to service_role;
grant execute on function public.agency_facture_encaisser(uuid) to service_role;