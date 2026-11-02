alter table public.admin_security_phrases
  add column if not exists credential_version smallint not null default 1;

alter table public.admin_security_phrases
  drop constraint if exists admin_security_phrases_credential_version_check;

alter table public.admin_security_phrases
  add constraint admin_security_phrases_credential_version_check
  check (credential_version in (1, 2));
