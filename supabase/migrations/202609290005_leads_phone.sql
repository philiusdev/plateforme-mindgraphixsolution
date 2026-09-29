-- Numéro de téléphone des demandes du formulaire « Parlons de votre projet ».
--
-- Colonne facultative : les demandes déjà enregistrées restent valides.
-- Le format est validé côté API (indicatif optionnel, 6 chiffres minimum),
-- cette contrainte ne bloque que les valeurs manifestement incorrectes.

alter table public.leads
  add column if not exists phone text;

comment on column public.leads.phone is
  'Numéro de téléphone facultatif saisi dans le formulaire de contact du site vitrine.';

alter table public.leads
  drop constraint if exists leads_phone_format;

alter table public.leads
  add constraint leads_phone_format
  check (
    phone is null
    or (
      length(phone) between 6 and 24
      and phone ~ '^\+?[0-9 .-]+$'
      and length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 6
    )
  );
