alter table public.agency_request_events
  drop constraint if exists agency_request_events_event_type_check;

alter table public.agency_request_events
  add constraint agency_request_events_event_type_check
  check (event_type in (
    'created', 'quoted', 'accepted', 'declined', 'in_progress', 'delivered',
    'cancelled', 'paid', 'note', 'message'
  ));

comment on constraint agency_request_events_event_type_check
  on public.agency_request_events is
  'Vocabulaire ferme des événements de demande, incluant message pour tracer chaque échange client-agence.';
