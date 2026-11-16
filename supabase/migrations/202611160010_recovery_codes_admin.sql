-- Codes de recuperation du second facteur administrateur.
--
-- 202611160010_recovery_codes_admin.sql
--
-- Le second facteur TOTP des administrateurs depend d'une cle serveur
-- (`MGS_COMPTES_FOURNISSEURS_CLE`) et d'un appareil (l'application
-- d'authentification). Si la cle change entre l'enrolement et la connexion,
-- ou si l'appareil est perdu, aucun code ne peut plus etre produit : la
-- porte se ferme sans recours, et le seul moyen d'en sortir serait une
-- intervention directe en base. Cette migration cree le recours legitime :
-- dix codes a usage unique, generes a l'enrolement, utilisables comme
-- SUBSTITUT du second facteur uniquement (le code personnel reste exige).
--
-- Invariants tenus par la base, pas par l'application :
--   - seul le SHA-256 hexadecimal du code est stocke (`code_hash`) ; le
--     code en clair n'existe que le temps de sa generation et de son
--     affichage unique a la personne qui s'enrole ;
--   - `utilise_le` passe de NULL a une date une seule fois, par un
--     `update ... where admin_email = ? and code_hash = ? and utilise_le is null`
--     atomique : deux presentations simultanees du meme code ne passent
--     jamais toutes les deux ;
--   - regenerer les codes revoque les anciens dans la MEME transaction, via
--     `regenerer_codes_recuperation_admin()` (delete + insert) : un lot ne
--     peut jamais coexister avec le precedent ;
--   - la table et la fonction sont reservees a la cle de service : RLS
--     activee, aucun droit pour anon/authenticated.
--
-- Le compteur de dix vient de la route qui les genere ; la base impose
-- uniquement la forme des empreintes et l'unicite du code_hash.
--
-- RETOUR ARRIERE (a jouer manuellement si necessaire ; jamais automatiquement) :
--   begin;
--     drop function if exists public.regenerer_codes_recuperation_admin(text, text[]);
--     drop table if exists public.admin_recovery_codes;
--   commit;
-- Puis remettre `DERNIERE_MIGRATION_ATTENDUE` a la derniere migration
-- effectivement livree dans `app/api/health/route.ts`. Le retour arriere
-- invalide les codes de secours deja distribues (ils sont de toute facon
-- inutilisables sans la fonction) et ne touche a aucun compte, aucun
-- authentificateur et aucune appartenance.
--
-- Idempotente : `create table if not exists`, `create index if not exists`,
-- `create or replace function`, `revoke` et `grant` rejouables.

begin;

create table if not exists public.admin_recovery_codes (
  admin_email text not null
    references public.platform_admins(email) on delete cascade,
  code_hash text not null unique
    check (code_hash ~ '^[a-f0-9]{64}$'),
  utilise_le timestamptz,
  cree_le timestamptz not null default now()
);

create index if not exists admin_recovery_codes_email_idx
  on public.admin_recovery_codes (admin_email)
  where utilise_le is null;

alter table public.admin_recovery_codes enable row level security;

revoke all on table public.admin_recovery_codes from public, anon, authenticated;

grant select, insert, update, delete on table public.admin_recovery_codes to service_role;

-- Rotation atomique : revoque les codes du lot precedent pour l'adresse,
-- puis insere les dix nouvelles empreintes. Tout ou rien ; l'appelant ne
-- voit jamais de demi-lot.
create or replace function public.regenerer_codes_recuperation_admin(
  p_email text,
  p_empreintes text[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  empreinte text;
begin
  if p_email is null or p_email <> lower(p_email) or char_length(p_email) < 3 or char_length(p_email) > 254 then
    raise exception 'Adresse invalide.';
  end if;
  if p_empreintes is null or array_length(p_empreintes, 1) is null or array_length(p_empreintes, 1) <> 10 then
    raise exception 'Dix empreintes attendues.';
  end if;
  foreach empreinte in array p_empreintes loop
    if empreinte is null or empreinte !~ '^[a-f0-9]{64}$' then
      raise exception 'Empreinte mal formee.';
    end if;
  end loop;

  delete from public.admin_recovery_codes where admin_email = p_email;

  foreach empreinte in array p_empreintes loop
    insert into public.admin_recovery_codes (admin_email, code_hash)
    values (p_email, empreinte);
  end loop;

  return array_length(p_empreintes, 1);
end
$$;

revoke all on function public.regenerer_codes_recuperation_admin(text, text[]) from public, anon, authenticated;

grant execute on function public.regenerer_codes_recuperation_admin(text, text[]) to service_role;

comment on table public.admin_recovery_codes is
  'Codes de recuperation du second facteur TOTP des administrateurs. Seul le SHA-256 du code est stocke (code_hash). Aucune lecture hors service_role.';

comment on function public.regenerer_codes_recuperation_admin(text, text[]) is
  'Rotation atomique des codes de recuperation d''un administrateur : supprime le lot precedent puis insere les nouvelles empreintes, dans la meme transaction.';

commit;
