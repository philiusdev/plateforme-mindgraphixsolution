-- Catalogue agence coherent : les services payants peuvent etre tarifes ou
-- proposes sur devis. Le prix absent ne signifie jamais que le service est
-- gratuit ; seule la colonne is_free porte cette information.

alter table public.agency_services
  drop constraint if exists agency_service_prix_coherent;

alter table public.agency_services
  add constraint agency_service_prix_coherent check (
    (is_free and price_cents is null)
    or (not is_free and (price_cents is null or price_cents > 0))
  );

comment on constraint agency_service_prix_coherent on public.agency_services is
  'Une prestation gratuite n''a pas de prix ; une prestation payante porte un prix strictement positif ou NULL pour indiquer un tarif sur devis.';

alter table public.agency_services
  drop constraint if exists agency_service_training_type_coherent;

alter table public.agency_services
  add constraint agency_service_training_type_coherent check (
    not (is_site_creation and is_training)
    and (
      not is_site_creation
      or (not is_free and price_cents is not null and price_cents > 0)
    )
    and (not is_training or (not is_free and billing_plan_id is null))
  );

comment on constraint agency_service_training_type_coherent on public.agency_services is
  'La creation de site doit porter un prix fixe ; la formation est payante ou sur devis, hors abonnement, et ne peut pas etre la creation du site.';

comment on column public.agency_services.price_cents is
  'Prix de liste en centimes. NULL signifie gratuit si is_free est vrai, ou sur devis sinon. Le prix reellement accepte sur une demande est porte par agency_requests.quoted_price_cents.';

-- Catalogue formel consomme par les demandes clients. Les lignes communes
-- apparaissent automatiquement dans tous les espaces, et restent gerables
-- depuis le centre de controle.
insert into public.agency_services (
  tenant_id, code, title, description, price_cents, currency, is_free,
  is_site_creation, is_training, is_active, sort_order
)
values
  (
    null, 'formation-gestion-site', 'Formation à la gestion de votre site',
    'Nous vous expliquons comment ajouter vos produits, vos photos et vos commandes.',
    null, 'XOF', false, false, true, true, 1
  ),
  (
    null, 'flyers-affiches-boutique', 'Flyers et affiches pour votre boutique',
    'Des images professionnelles pour annoncer vos ventes et vos promotions.',
    null, 'XOF', false, false, false, true, 2
  ),
  (
    null, 'application-mobile-boutique', 'Application mobile pour votre boutique',
    'Une application sur téléphone pour vendre même quand vous n''êtes pas à l''ordinateur.',
    null, 'XOF', false, false, false, true, 3
  )
on conflict (code) where tenant_id is null
do update set
  title = excluded.title,
  description = excluded.description,
  price_cents = null,
  currency = excluded.currency,
  is_free = false,
  billing_plan_id = null,
  is_site_creation = excluded.is_site_creation,
  is_training = excluded.is_training,
  is_active = true,
  sort_order = excluded.sort_order;

-- Meme contenu dans « Nos autres services », le catalogue marketing deja
-- affiche sur les sites clients. Le mode formation gere le droit initial par
-- abonnement et son renouvellement sur devis ; les autres demandes sont sur
-- devis. Les montants restent NULL : aucun tarif arbitraire n'est invente.
with services (title, description, whatsapp_message, display_order, billing_mode) as (
  values
    (
      'Formation à la gestion de votre site',
      'Nous vous expliquons comment ajouter vos produits, vos photos et vos commandes.',
      'Bonjour MindGraphixSolution, je souhaite une formation pour mieux gérer mon site.',
      1,
      'initial_included_then_paid'
    ),
    (
      'Flyers et affiches pour votre boutique',
      'Des images professionnelles pour annoncer vos ventes et vos promotions.',
      'Bonjour MindGraphixSolution, je souhaite des flyers et affiches pour ma boutique.',
      2,
      'quote'
    ),
    (
      'Application mobile pour votre boutique',
      'Une application sur téléphone pour vendre même quand vous n''êtes pas à l''ordinateur.',
      'Bonjour MindGraphixSolution, je souhaite des informations sur une application mobile pour ma boutique.',
      3,
      'quote'
    )
)
update public.agency_offers as offer
   set description = services.description,
       whatsapp_message = services.whatsapp_message,
       price_cents = null,
       billing_mode = services.billing_mode,
       active = true,
       display_order = services.display_order
  from services
 where offer.title = services.title;

with services (title, description, whatsapp_message, display_order, billing_mode) as (
  values
    (
      'Formation à la gestion de votre site',
      'Nous vous expliquons comment ajouter vos produits, vos photos et vos commandes.',
      'Bonjour MindGraphixSolution, je souhaite une formation pour mieux gérer mon site.',
      1,
      'initial_included_then_paid'
    ),
    (
      'Flyers et affiches pour votre boutique',
      'Des images professionnelles pour annoncer vos ventes et vos promotions.',
      'Bonjour MindGraphixSolution, je souhaite des flyers et affiches pour ma boutique.',
      2,
      'quote'
    ),
    (
      'Application mobile pour votre boutique',
      'Une application sur téléphone pour vendre même quand vous n''êtes pas à l''ordinateur.',
      'Bonjour MindGraphixSolution, je souhaite des informations sur une application mobile pour ma boutique.',
      3,
      'quote'
    )
)
insert into public.agency_offers (
  title, description, whatsapp_message, display_order, billing_mode, price_cents, active
)
select
  services.title, services.description, services.whatsapp_message,
  services.display_order, services.billing_mode, null, true
from services
where not exists (
  select 1
    from public.agency_offers as existing
   where existing.title = services.title
);
