-- Invitations a rejoindre un espace client, a usage unique.
--
-- 202611160005_invitations_clients.sql
--
-- Le parcours « Inviter sur cet espace » de la console : l'operateur choisit
-- une adresse et un droit d'ESPACE ; la personne invitee recoit un e-mail
-- portant un lien `https://plateforme-mindgraphixsolution.vercel.app/auth/invitation/<jeton>` ;
-- le lien ne fonctionne qu'une fois et expire apres sept jours.
--
-- Invariants tenus par la base, pas par l'application :
--   - seul le SHA-256 hexadecimal du jeton est stocke (`token_hash`), jamais
--     le jeton : une fuite de la table ne rejoue aucun lien ;
--   - `utilise_le` passe de NULL a une date une seule fois, par un
--     `update ... where token_hash = ? and utilise_le is null` atomique,
--     donc deux clics simultanes sur le meme lien ne passent jamais tous
--     les deux ;
--   - le droit s'ecrit dans `public.tenant_memberships` uniquement ;
--     `public.platform_admins` n'est ni lu ni ecrit par ce parcours, et la
--     contrainte `check` ne connait que les roles d'espace invitables ;
--   - les invitations non consommees deviennent orphelines sans supprimer la
--     memoire : `utilise_le` est pose, la ligne reste et la personne voit
--     « lien deja utilise » plutot qu'une erreur technique.
--
-- RETOUR ARRIERE (a jouer manuellement si necessaire ; jamais automatiquement) :
--   begin;
--     drop index if exists public.client_invitations_tenant_created_idx;
--     drop table if exists public.client_invitations;
--   commit;
-- Puis remettre `DERNIERE_MIGRATION_ATTENDUE` a `202611160004` dans
-- `app/api/health/route.ts`. Le retour arriere ne touche a aucun compte,
-- aucun role et aucune appartenance deja poses par des invitations acceptees :
-- seuls les liens en cours deviennent invalides.
--
-- Idempotente : `create table if not exists`, `create index if not exists`.

begin;

create table if not exists public.client_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text not null
    check (email = lower(email) and char_length(email) between 3 and 254),
  role text not null check (role in ('admin', 'customer')),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  expire_le timestamptz not null,
  utilise_le timestamptz,
  cree_par text not null,
  created_at timestamptz not null default now()
);

create index if not exists client_invitations_tenant_created_idx
  on public.client_invitations (tenant_id, created_at desc);

alter table public.client_invitations enable row level security;
revoke all on public.client_invitations from anon, authenticated;
grant select, insert, update, delete on public.client_invitations to service_role;

comment on table public.client_invitations is
  'Invitations a rejoindre un espace client, a usage unique. Le jeton n''y figure que sous forme d''empreinte SHA-256 (token_hash). Aucune lecture hors service_role.';

commit;
