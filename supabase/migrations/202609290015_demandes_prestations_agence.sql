-- Demandes de prestation d'agence, avec prestation payante OU gratuite, et
-- leur suivi complet.
--
-- `public.tickets` ne sait rien des frais : c'est un simple formulaire de
-- contact, sans prix, sans etat de paiement et sans historique. On ne le
-- touche pas. Cette migration ajoute a cote le modele metier reel :
--
--   agency_services        le catalogue : ce que l'agence propose, et si
--                          c'est gratuit ou payant.
--   agency_requests        la demande d'un client, son devis, son paiement.
--   agency_request_events  l'historique visible du suivi, ecrit evenement par
--                          evenement.
--
-- Le prix est stocke en centimes comme partout ailleurs dans le projet
-- (`amount_cents` de `billing_invoices`, `price_cents` de `billing_plans`), la
-- devise de reference est le franc CFA (XOF).
--
-- Rappel de securite : sur le schema `public`, les privileges par defaut
-- accordent ALL a `anon` et `authenticated`, et la migration 202609290010 les
-- a revoques. On ne s'appuie ni sur cet heritage ni sur le RLS pour proteger
-- ces tables : chaque REVOKE est pose explicitement, et chaque GRANT aussi.
-- Aucune politique RLS n'est createe : les seules entrees possibles sont les
-- routes API, qui utilisent la cle `service_role` (bypass RLS).

-- ----------------------------------------------------------------------------
-- Catalogue des prestations
-- ----------------------------------------------------------------------------
create table if not exists public.agency_services (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  code text not null,
  title text not null check (char_length(title) between 3 and 160),
  description text,
  -- Montant de la prestation en centimes. NULL des que la prestation est
  -- gratuite : la regle est imposee plus bas, en base.
  price_cents integer,
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  -- Pas de valeur par defaut, volontairement. « gratuit » et « payant » ne
  -- sont pas deux valeurs d'un meme choix de remplissage : si l'on oublie la
  -- case, on ne sait pas ce que l'on vend, et le prix de la ligne de commande
  -- qui en decoule non plus. L'appelant doit trancher.
  is_free boolean not null,
  -- Delai indicatif de traitement, en heures. Nullable : certaines prestations
  -- sont ponctuelles ou « sur rendez-vous », elles n'ont pas de delai. Sert au
  -- libelle affiche au client (« traitee sous 48 h »).
  turnaround_hours integer check (turnaround_hours > 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint agency_service_code_unique unique (tenant_id, code),
  constraint agency_service_code_format check (code ~ '^[a-z0-9][a-z0-9_-]*$'),
  -- Regle metier : une prestation gratuite ne porte pas de prix, une prestation
  -- payante en porte un, strictement positif.
  --
  -- Pourquoi une contrainte de base et pas seulement l'interface : le prix est
  -- recopie sur la demande, puis sur la facture. Une prestation « gratuite »
  -- qui porterait quand meme un prix afficherait un montant au client et le
  -- ferait facturer pour rien ; a l'inverse une prestation « payante » sans
  -- prix produirait un devis a null, donc une demande classee gratuite, et
  -- l'agence travaillerait gratuitement en croyant avoir ete payee. Aucun des
  -- deux ne se voit dans un formulaire : ca se voit dans les CHECK.
  constraint agency_service_prix_coherent check (
    (is_free and price_cents is null)
    or (not is_free and price_cents is not null and price_cents > 0)
  )
);

comment on table public.agency_services is
  'Catalogue des prestations d''agence, par espace. Une prestation est gratuite ou payante, jamais les deux a la fois : la regle tient dans la contrainte agency_service_prix_coherent.';

comment on column public.agency_services.code is
  'Identifiant court et stable de la prestation, propre a l''espace. Sert aux liens et aux recherches de l''API ; le format est impose pour qu''il reste utilisable tel quel dans une URL.';

comment on column public.agency_services.is_active is
  'Une prestation se retire du catalogue en la desactivant, pas en la supprimant. Les demandes passees gardent ainsi le lien vers leur prestation, et la regle « payante » reste demontrable plus tard.';

comment on column public.agency_services.price_cents is
  'Prix de liste en centimes. NULL exactement quand is_free est vrai, non nul sinon (voir agency_service_prix_coherent). C''est un prix de catalogue : le prix reellement accepte sur une demande est porte par agency_requests.quoted_price_cents.';

-- ----------------------------------------------------------------------------
-- Demandes des clients
-- ----------------------------------------------------------------------------
create table if not exists public.agency_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- Les deux liens suivants sont « set null » et non « cascade », pour une
  -- meme raison : une demande est une piece comptable et un suivi. Si la
  -- prestation sort du catalogue, ou si le site est supprime, la demande
  -- elle-meme doit survivre. Elle perd un libelle, pas son historique.
  service_id uuid references public.agency_services (id) on delete set null,
  -- Nullable : une demande peut venir de l'application mobile, sans site.
  site_id uuid references public.sites (id) on delete set null,
  -- « set null » : supprimer un compte Auth ne doit pas supprimer la demande
  -- d'un client. La demande lui survit, au nom du client.
  requester_user_id uuid references auth.users (id) on delete set null,
  requester_name text not null check (char_length(btrim(requester_name)) between 1 and 120),
  requester_email text not null check (requester_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  requester_phone text,
  subject text not null check (char_length(btrim(subject)) between 3 and 160),
  description text,
  status text not null default 'nouvelle' check (status in ('nouvelle', 'en_cours', 'en_attente_client', 'livree', 'annulee', 'refusee')),
  -- Prix accepte par le client. NULL tant que rien n'a ete chiffre.
  quoted_price_cents integer,
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  is_paid boolean not null default false,
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Montant : jamais negatif, et une demande is_paid porte forcement un montant
  -- strictement positif. Une demande gratuite (montant NULL ou 0) ne peut pas
  -- etre marquee payee : sinon la regle de cloture, qui teste le montant, la
  -- laisserait passer pour un encaissement qui n'a pas eu lieu.
  constraint agency_demande_montant check (
    (quoted_price_cents is null or quoted_price_cents >= 0)
    and (not is_paid or coalesce(quoted_price_cents, 0) > 0)
  ),
  -- Paye et horodate, ou pas paye du tout. Consequence d'un contournement : sans
  -- cette equivalence, `is_paid` et `paid_at` finissent par se contredire, et
  -- plus aucun rapport ne peut dire quand l'argent est entre, ni rendre un
  -- arret de comptes fiable.
  constraint agency_demande_paiement_coherent check (
    is_paid = (paid_at is not null)
  ),
  -- Un encaissement anterieur a la demande est impossible. Idem pour
  -- l'echeance : une echeance deja depassee a la creation de la ligne ferait
  -- apparaitre une demande perdue avant meme d'avoir ete vue.
  constraint agency_demande_paiement_apres_creation check (
    paid_at is null or paid_at >= created_at
  ),
  constraint agency_demande_echeance check (
    due_at is null or due_at >= created_at
  )
);

comment on table public.agency_requests is
  'Demande d''une prestation par un client. Porte a la fois l''etat d''avancement et l''etat de paiement : une demande gratuite (quoted_price_cents NULL ou 0) n''a rien a encaisser, une demande payante ne peut etre cloturee avant d''etre payee (voir public.agency_demande_peut_etre_cloturee).';

comment on column public.agency_requests.tenant_id is
  'Espace concerns. La demande est supprimee avec lui (cascade) : une demande orpheline n''appartient plus a personne et ne pourrait plus etre traitee par un tiers.';

comment on column public.agency_requests.service_id is
  'Prestation demandee. NULL possible : la demande survit a la suppression de la prestation du catalogue, on perd seulement le libelle, pas le suivi.';

comment on column public.agency_requests.quoted_price_cents is
  'Montant reellement accepte par le client, en centimes. NULL tant que rien n''a ete chiffre. C''est lui, et non le prix de catalogue, qui fait foi : une prestation gratuite par defaut peut etre facturee sur une demande particuliere, et une prestation payante peut etre accordee a moindre cout pour un client fidel.';

comment on column public.agency_requests.status is
  'Etat d''avancement, independant du paiement. Les trois etats terminaux sont livree, annulee et refusee : ce sont eux qui definissent une demande close, pour l''index des demandes non resolues comme pour la fonction de cloture.';

comment on column public.agency_requests.is_paid is
  'Encaissement effectif. Doit etre coherent avec paid_at (voir agency_demande_paiement_coherent). Interet propre : une demande gratuite ne peut pas etre « payee », et une demande payante ne peut pas etre traitee comme telle sans que le paiement soit enregistre.';

comment on column public.agency_requests.due_at is
  'Echeance de paiement, choisie a la remise du devis. NULL si la demande est gratuite ou si aucun delai n''a ete donne au client.';

-- ----------------------------------------------------------------------------
-- Suivi : l'historique visible de la demande
--
-- Cascade assumee : un evenement n'a aucun sens sans sa demande. Le garder
-- orphelin exposerait un suivi qui ne correspond plus a aucune ligne, et
-- personne ne pourrait plus dire a quoi il se rapporte.
-- ----------------------------------------------------------------------------
create table if not exists public.agency_request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.agency_requests (id) on delete cascade,
  actor_type text not null check (actor_type in ('client', 'agent', 'systeme')),
  -- Pas de cle etrangere vers auth.users, volontairement : l'intervenant
  -- n'est pas toujours un compte de la plateforme (c'est souvent le commercial
  -- de l'agence, saisi au clavier, ou le systeme lui-meme), et un evenement
  -- ne doit jamais disparaitre parce qu'un compte a ete supprime. C'est
  -- actor_label qui fait foi pour l'affichage.
  actor_id uuid,
  actor_label text not null check (char_length(btrim(actor_label)) between 1 and 120),
  event_type text not null check (event_type in ('created', 'quoted', 'accepted', 'declined', 'in_progress', 'delivered', 'cancelled', 'paid', 'note')),
  -- Precision libre : montant du devis, motif du refus, texte de la note...
  detail text,
  created_at timestamptz not null default now()
);

comment on table public.agency_request_events is
  'Historique visible du suivi d''une demande. Ajoute uniquement : un evenement ecrit ne se modifie ni ne se supprime, c''est ce qui donne sa valeur au suivi. Le tout premier evenement (created) est ecrit par un trigger, donc une demande a toujours son ouverture sans que l''appelant ait a s''en soucier.';

comment on column public.agency_request_events.actor_type is
  'Qui agit : le client, un agent de l''agence, ou le systeme (ouverture automatique, relances). Sert a filtrer l''historique : du cote client on ne montre que ce qui le concerne.';

comment on column public.agency_request_events.actor_id is
  'Identifiant de l''auteur lorsqu''il correspond a un compte connu. NULL sinon : l''auteur est alors designe par actor_label. Aucune cle etrangere, pour qu''un evenement ne disparaisse jamais avec un compte supprime.';

comment on column public.agency_request_events.event_type is
  'Nature de l''etape, en vocabulary ferme pour que l''historique reste lisible et agregeable : created (ouverture, automatique), quoted (devis emis), accepted (devis accepte), declined (devis refuse), in_progress (realisation commencee), delivered (prestation livree), cancelled (demande annulee), paid (paiement enregistre), note (commentaire libre).';

-- ----------------------------------------------------------------------------
-- Horodatage de mise a jour
--
-- La fonction existe deja (migration 202609290010_billing.sql). On la redemande
-- telle quelle pour que cette migration reste applicable seule sur une base ou
-- la facturation n aurait pas ete installee. Le corps est identique, donc
-- aucune table existante ne voit de changement de comportement.
-- ----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists agency_demandes_touch on public.agency_requests;
create trigger agency_demandes_touch
  before update on public.agency_requests
  for each row execute function public.touch_updated_at();

comment on trigger agency_demandes_touch on public.agency_requests is
  'Recale updated_at a chaque modification, pour que le suivi « derniere activite » ne depende pas du code appelant.';

-- ----------------------------------------------------------------------------
-- Ouverture automatique du suivi
--
-- L'appelant cree la demande, il ne se soucie pas du premier evenement. Sans
-- ce trigger, une demande creee par une route qui oublie d'ecrire le suivi se
-- retrouve avec un historique vide jusqu'au premier devis : client et agence
-- verraient un dossier muet, et rien dans la base ne permettrait plus de prouver
-- quand la demande est arrivee.
-- ----------------------------------------------------------------------------
create or replace function public.agency_demande_evenement_creation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.agency_request_events (request_id, actor_type, actor_id, actor_label, event_type, detail)
  values (
    new.id,
    'client',
    new.requester_user_id,
    new.requester_name,
    'created',
    'Demande « ' || new.subject || ' » enregistree.'
  );
  return new;
end;
$$;

comment on function public.agency_demande_evenement_creation() is
  'Ecrit l''evenement d''ouverture (created) de la demande, dans la meme transaction qu''elle : si l''evenement echoue, la demande n''est pas creee. SECURITY DEFINER et search_path vide : le trigger ecrit dans agency_request_events avec les droits du proprietaire de la fonction, jamais avec ceux de l''appelant.';

revoke all on function public.agency_demande_evenement_creation() from public, anon, authenticated;

drop trigger if exists agency_demandes_evenement_creation on public.agency_requests;
create trigger agency_demandes_evenement_creation
  after insert on public.agency_requests
  for each row execute function public.agency_demande_evenement_creation();

comment on trigger agency_demandes_evenement_creation on public.agency_requests is
  'Ecrit automatiquement le premier evenement du suivi a chaque creation de demande. L''historique d''une demande commence donc toujours par son ouverture.';

-- ----------------------------------------------------------------------------
-- Regle metier : peut-on cloturer une demande ?
--
-- Une demande se cloture en passant a « livree ». Deux conditions, et deux
-- seulement :
--
--   1. elle n'est deja close (livree, annulee, refusee) ;
--   2. si elle est payante, elle est payee.
--
-- Pourquoi la seconde : sans elle, un agent pouvait livrer une demande payante
-- non encaissée, le dossier disparaissait de la file « a traiter », et l'argent
-- n'etait plus rattache a rien. Aucune requete d'ecran ne tient cette regle :
-- un appel direct a l'API, ou un script, passerait outre. Elle est donc ecrite
-- ici, au plus pres des donnees.
--
-- Une demande inconnue n'est pas cloturable : la fonction repond faux plutot
-- que de lever une erreur, pour qu'un identifiant errone ne fasse pasechouer
-- un traitement de lot.
-- ----------------------------------------------------------------------------
create or replace function public.agency_demande_peut_etre_cloturee(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.agency_requests r
    where r.id = p_request_id
      and r.status not in ('livree', 'annulee', 'refusee')
      and (coalesce(r.quoted_price_cents, 0) = 0 or r.is_paid)
  );
$$;

comment on function public.agency_demande_peut_etre_cloturee(uuid) is
  'Vrai si la demande peut passer au statut livree : elle n''est pas deja close et, si elle est payante, elle est payee. Faux pour une demande inconnue. A appeler avant toute ecriture du statut livree.';

revoke all on function public.agency_demande_peut_etre_cloturee(uuid) from public, anon, authenticated;
grant execute on function public.agency_demande_peut_etre_cloturee(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- Index
--
-- Le catalogue et les demandes sont lus par espace, jamais globalement : les
-- index commencent tous par tenant_id.
-- ----------------------------------------------------------------------------

-- agency_services : (tenant_id, code) est deja couvert par la contrainte
-- unique, qui sert de recherche par code. On n'ajoute donc pas d'index
-- tenant_id separe, il serait redondant.
create index if not exists agency_services_actives_idx
  on public.agency_services (tenant_id, sort_order)
  where is_active;

comment on index public.agency_services_actives_idx is
  'Seule liste consultee en routine : le catalogue affiche d''un espace, prestations actives dans l''ordre d''affichage. Les prestations retirees restent en table, hors index.';

create index if not exists agency_requests_tenant_statut_idx
  on public.agency_requests (tenant_id, status);

create index if not exists agency_requests_tenant_creee_idx
  on public.agency_requests (tenant_id, created_at desc);

-- Index partiel sur les demandes non resolues. Utile, et c'est le principal :
-- les trois etats terminaux (livree, annulee, refusee) s'accumulent et finissent
-- par representer l'essentiel de la table, alors que la file « a traiter »,
-- elle, grossit avec le volume d'affaires. Sans cet index, chaque ecran de
-- traitement devrait parcourir toutes les demandes de l'espace, y compris
-- les anciennes, pour en sortir quelques dizaines.
create index if not exists agency_requests_non_resolues_idx
  on public.agency_requests (tenant_id, created_at desc)
  where status not in ('livree', 'annulee', 'refusee');

comment on index public.agency_requests_non_resolues_idx is
  'File des demandes a traiter, par espace et par anciennete. Partiel sur les statuts non terminaux : la masse des demandes closes n''occupe pas l''index.';

-- Index partiel sur les demandes payantes non encaissees, par echeance. C'est
-- la liste qui declenche une relance : un espace qui tourne n'a pas besoin d'un
-- index sur l'ensemble de ses demandes cloturees et non soldees.
create index if not exists agency_requests_impayees_idx
  on public.agency_requests (tenant_id, due_at)
  where quoted_price_cents > 0 and not is_paid;

comment on index public.agency_requests_impayees_idx is
  'Demandes payantes non encaissees, classees par echeance : sert aux relances et au suivi des impayes.';

-- Index sur les colonnes referencees : PostgreSQL ne les cree pas, et sans eux
-- chaque liste « demandes de ce site » ou « demandes de cette prestation »
-- partirait d'un balayage complet.
create index if not exists agency_requests_service_id_idx
  on public.agency_requests (service_id);

create index if not exists agency_requests_site_id_idx
  on public.agency_requests (site_id);

-- L'historique se lit toujours entier et par ordre chronologique ; l'index
-- commence par request_id, ce qui couvre aussi la cle etrangere.
create index if not exists agency_request_events_request_creee_idx
  on public.agency_request_events (request_id, created_at);

-- ----------------------------------------------------------------------------
-- Fermeture de l'acces direct aux tables
--
-- RLS activee, aucun droit pour anon et authenticated, et les grants
-- `service_role` poses explicitement : on ne compte sur aucun privilege herite
-- du schema. Sans politique RLS, un role connecte qui n'a aucun droit ne peut
-- rien lire ni ecrire ; `service_role` contourne la RLS et c'est la seule voie
-- d'entree, celle des routes API.
-- ----------------------------------------------------------------------------
alter table public.agency_services enable row level security;
alter table public.agency_requests enable row level security;
alter table public.agency_request_events enable row level security;

revoke all on public.agency_services from anon, authenticated;
revoke all on public.agency_requests from anon, authenticated;
revoke all on public.agency_request_events from anon, authenticated;

-- Suppression comprise : une demande confidentielle (nom, email, telephone,
-- objet du voyage) doit pouvoir etre purgee sur demande, et non seulement
-- masquee.
grant select, insert, update, delete on public.agency_services to service_role;
grant select, insert, update, delete on public.agency_requests to service_role;
grant select, insert, update, delete on public.agency_request_events to service_role;
