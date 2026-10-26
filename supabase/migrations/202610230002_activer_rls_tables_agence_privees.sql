-- Les six tables privees de la chaine agence n'avaient pas RLS.
--
-- `admin_login_attempts`, `agency_quotes`, `agency_quote_items`,
-- `agency_contracts`, `agency_invoices` et `agency_request_messages` sont
-- exclusivement lues et ecrites par `service_role` : les routes publiques
-- passent par `authenticateSite`, la console par `getAdminClient`, et les
-- migrations par les fonctions `security definer`. Aucune de ces tables n'a de
-- politique destinee a `anon` ou `authenticated`.
--
-- RLS est donc une seconde barriere, pas un changement d'acces : si un futur
-- `grant` ouvrait une de ces tables au client, la RLS continuerait de refuser
-- toute ligne tant qu'aucune politique explicite n'aurait ete ajoutee. Les
-- privileges sont aussi resserres dans le meme mouvement pour que l'etat de la
-- base corresponde a l'intention.
begin;

alter table public.admin_login_attempts enable row level security;
alter table public.agency_quotes enable row level security;
alter table public.agency_quote_items enable row level security;
alter table public.agency_contracts enable row level security;
alter table public.agency_invoices enable row level security;
alter table public.agency_request_messages enable row level security;

revoke all on table public.admin_login_attempts from anon, authenticated;
revoke all on table public.agency_quotes from anon, authenticated;
revoke all on table public.agency_quote_items from anon, authenticated;
revoke all on table public.agency_contracts from anon, authenticated;
revoke all on table public.agency_invoices from anon, authenticated;
revoke all on table public.agency_request_messages from anon, authenticated;

grant all on table public.admin_login_attempts to service_role;
grant select, insert, update, delete on table public.agency_quotes to service_role;
grant select, insert, update, delete on table public.agency_quote_items to service_role;
grant select, insert, update, delete on table public.agency_contracts to service_role;
grant select, insert, update, delete on table public.agency_invoices to service_role;
grant select, insert, update, delete on table public.agency_request_messages to service_role;

comment on table public.agency_request_messages is
  'Messages echanges entre l''agence et le client d''une demande. Table privee : RLS active, aucune politique client, acces reserve a service_role.';

commit;
