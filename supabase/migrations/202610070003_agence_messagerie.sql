-- Extension des evenements : messagerie client<->agent
--
-- Le suivi existant compte des etapes : accepted, declined, delivered... Il
-- manque les echanges ecrits. Ajouter 'message' dans la contrainte event_type
-- permet de les enregistrer sans casser l'historique existant.
create or replace function public.f_mgs_agency_events_type_ok()
returns trigger
language plpgsql
as $$
begin
  if new.event_type not in (
    'created', 'quoted', 'accepted', 'declined', 'in_progress', 'delivered',
    'cancelled', 'paid', 'note', 'message'
  ) then
    raise exception 'event_type invalide : %', new.event_type
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists t_agency_events_type on public.agency_request_events;
create trigger t_agency_events_type
before insert or update on public.agency_request_events
for each row execute function public.f_mgs_agency_events_type_ok();

comment on column public.agency_request_events.event_type is
  'Nature de l''etape, en vocabulary ferme pour que l''historique reste lisible : created, quoted, accepted, declined, in_progress, delivered, cancelled, paid, note, message (echanges texte entre client et agent).';
